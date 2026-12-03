import { db } from "../../../app.js";
import writeLog from "../logging/write-log.js";
import { exportError, exportHash, validateExportIdentity } from "../export/contract.js";
import { createExportAdapter } from "../export/providers/index.js";
import { resolveFolderIdentifier } from "../finalization/storage-file.js";

const providers = new Set(["googledrive", "dropbox", "osf"]);

function downloadError(status, code, message) {
  return exportError(message, { status, code });
}

function missingReference() {
  return downloadError(404, "CSV_REFERENCE_MISSING", "The original CSV location could not be determined.");
}

function unverifiedCsv() {
  return downloadError(409, "CSV_UNVERIFIED", "The stored CSV could not be verified. Refresh Results before retrying.");
}

function resolveDownloadDestination(session, owner, name) {
  const stored = session.exportDestination ?? session.configuration?.exportDestination;
  // Older sessions can carry a provider and its folder fields directly.
  const provider = stored?.provider ?? session.storageProvider;
  if (!providers.has(provider) || (stored?.owner && stored.owner !== owner)) throw missingReference();

  let folder = stored?.folder ?? resolveFolderIdentifier(provider, session);
  if (provider === "osf" && typeof folder === "string" && /^[A-Za-z0-9]+$/.test(folder)) {
    folder = resolveFolderIdentifier(provider, { osfComponentId: folder });
  }
  if (typeof folder !== "string" || !folder) throw missingReference();

  return { provider, owner, folder, name: stored?.name || name };
}

async function readStoredCsv(destination, resource) {
  let result;
  try {
    const adapter = await createExportAdapter(destination);
    result = resource ? await adapter.read(resource) : await adapter.inspect();
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      throw downloadError(424, "STORAGE_RECONNECT_REQUIRED", "Reconnect the original storage account in Settings, then retry.");
    }
    if (error.status === 404) {
      throw downloadError(404, "CSV_NOT_FOUND", "The CSV is missing from the original storage provider.");
    }
    if (error.attention || error.status === 409 || error.status === 412) throw unverifiedCsv();
    throw downloadError(503, "STORAGE_UNAVAILABLE", "The storage provider could not serve the CSV. Try again shortly.");
  }
  if (!result.exists) throw downloadError(404, "CSV_NOT_FOUND", "The CSV is missing from the original storage provider.");
  return result.csv;
}

export async function handleDownloadSession(res, experimentID, sessionId, uid) {
  try {
    validateExportIdentity({ experimentID, sessionId });
    const experimentRef = db.collection("experiments").doc(experimentID);
    const experiment = (await experimentRef.get()).data();
    if (!experiment) throw downloadError(404, "EXPERIMENT_NOT_FOUND", "Experiment not found.");
    if (!uid || experiment.owner !== uid) {
      throw downloadError(403, "EXPERIMENT_ACCESS_DENIED", "Only the experiment owner can download its results.");
    }
    await writeLog(experimentID, "downloadSession");

    const session = (await experimentRef.collection("sessions").doc(sessionId).get()).data();
    if (!session || (session.experimentID && session.experimentID !== experimentID)
        || (session.sessionId && session.sessionId !== sessionId)) throw missingReference();

    const receipt = session.exportReceipt;
    if ((session.exportProtocolVersion === 1 || session.sessionProtocolVersion >= 2 || receipt)
        && (!receipt || session.exportRequestedRevision > receipt.revision
          || (session.exportStatus && !["confirmed", "empty"].includes(session.exportStatus)))) {
      throw downloadError(409, "CSV_PENDING", "The CSV export is pending. Refresh Results and try again.");
    }
    if (receipt?.eventCount === 0) throw downloadError(404, "CSV_NOT_FOUND", "This session has no CSV data.");

    const filename = `${experimentID}_${sessionId}.csv`.replace(/[^A-Za-z0-9._-]/g, "_");
    const destination = resolveDownloadDestination(session, experiment.owner, filename);
    if (receipt && (!receipt.csvHash || receipt.resource?.provider !== destination.provider)) throw unverifiedCsv();
    const csv = await readStoredCsv(destination, receipt?.resource);
    if (typeof csv !== "string" || (receipt && exportHash(csv) !== receipt.csvHash)) throw unverifiedCsv();

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(csv);
  } catch (error) {
    if (!error.status) {
      console.error("Could not download session CSV:", error.code || error.name);
    }
    res.status(error.status || 500).json({
      success: false,
      code: error.code || (error.status === 400 ? "INVALID_SESSION_ID" : "CSV_DOWNLOAD_FAILED"),
      message: error.status ? error.message : "Could not download the CSV. Try again shortly.",
    });
  }
}
