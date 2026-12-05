import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { withDbLock, withDbMutation, withDbRead } from "../../modules/session-persistence/dbQueue.js";
import { dbDir, userDataRoot } from "../../utils/db.js";
import { resolveFirebaseFunctionsUrl } from "../../utils/firebaseUrl.js";
import { experimentsHtmlDir, trialsPreviewsHtmlDir } from "./paths.js";

const router = Router();
const deletionUnavailable = "The published experiment deletion could not be confirmed. Try again.";
const publicationChanged = "The publication changed during deletion. Verify it before trying again.";

function failure(res, status, code, message) {
  return res.status(status).json({ success: false, code, message });
}

function hasPublication(experiment) {
  return Boolean(experiment.pagesUrl || experiment.repoUrl
    || ["pending", "published"].includes(experiment.publicationStatus));
}

function findExperiment(data, experimentID) {
  return data.experiments.find(experiment => experiment.experimentID === experimentID);
}

function verifyPublicationBackend(experiment, functionsUrl) {
  if (experiment.publicationBackend && experiment.publicationBackend !== functionsUrl) {
    throw Object.assign(new Error(publicationChanged), { status: 409 });
  }
}

function receiptBelongsToExperiment(receipt, experimentID) {
  if (receipt.experimentId != null) return String(receipt.experimentId) === experimentID;
  try {
    return String(JSON.parse(receipt.payload || "{}").experimentId) === experimentID;
  } catch {
    return false;
  }
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative.length > 0 && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

function removeUploads(experiment, experiments) {
  const directory = path.resolve(path.join(userDataRoot, experiment.name || experiment.experimentID));
  if (!isInside(userDataRoot, directory) || !fs.existsSync(directory)) return;
  const realDirectory = fs.realpathSync(directory);
  if (!isInside(fs.realpathSync(userDataRoot), realDirectory) || !fs.lstatSync(directory).isDirectory()) return;
  const protectedPaths = [
    dbDir, experimentsHtmlDir, trialsPreviewsHtmlDir,
    ...["_tmp_uploads", "plugins", "uploads"].map(name => path.join(userDataRoot, name)),
  ];
  if (protectedPaths.some(target => {
    const protectedPath = fs.existsSync(target) ? fs.realpathSync(target) : path.resolve(target);
    return protectedPath === realDirectory || isInside(realDirectory, protectedPath) || isInside(protectedPath, realDirectory);
  })) return;
  if (experiments.some(other => other !== experiment && path.resolve(path.join(userDataRoot, other.name || other.experimentID)) === directory)) return;
  fs.rmSync(directory, { recursive: true, force: true });
}

async function deleteLocalExperiment(experimentID, functionsUrl, remoteConfirmed = false) {
  await withDbMutation(data => {
    const experiment = findExperiment(data, experimentID);
    if (!experiment) return;
    verifyPublicationBackend(experiment, functionsUrl);
    if (!remoteConfirmed && hasPublication(experiment)) {
      throw Object.assign(new Error("Verify the publication before deleting the local copy."), { status: 409 });
    }

    for (const directory of [experimentsHtmlDir, trialsPreviewsHtmlDir]) {
      fs.rmSync(path.join(directory, `${experimentID}.html`), { force: true });
    }
    removeUploads(experiment, data.experiments);

    data.experiments = data.experiments.filter(entry => entry.experimentID !== experimentID);
    data.trials = data.trials.filter(entry => entry.experimentID !== experimentID);
    data.configs = data.configs.filter(entry => entry.experimentID !== experimentID);
    data.sessionResults = data.sessionResults.filter(entry => entry.experimentID !== experimentID);
    data.participantFiles = data.participantFiles.filter(entry => entry.experimentID !== experimentID);
    data.mutationReceipts = data.mutationReceipts.filter(receipt => !receiptBelongsToExperiment(receipt, experimentID));
    delete data.sessionCounters[experimentID];
  });
}

async function deleteFromFirebase(endpoint, experimentID, authorization) {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      // Older backends require a top-level experimentID and can delete provider folders.
      body: JSON.stringify({ publishedExperiment: { experimentID }, intent: "deletePublishedExperiment" }),
      redirect: "error",
      signal: AbortSignal.timeout(310_000),
    });
    return { status: response.status, body: await response.json() };
  } catch {
    return { status: 503, body: { code: "DELETION_UNCONFIRMED", message: deletionUnavailable } };
  }
}

router.delete("/api/delete-experiment/:experimentID", async (req, res) => {
  const { experimentID } = req.params;
  if (!/^[\w-]{1,128}$/.test(experimentID)) {
    return failure(res, 400, "INVALID_EXPERIMENT_ID", "Invalid experiment identity.");
  }

  const authorization = req.get("authorization")?.trim();
  const signedIn = /^Bearer\s+\S+$/i.test(authorization || "");
  const functionsUrl = resolveFirebaseFunctionsUrl();
  let checkingPublication = false;
  try {
    const decision = await withDbLock(async () => {
      const experiment = await withDbRead(data => findExperiment(data, experimentID));
      if (!experiment) return { localDone: true };
      const published = hasPublication(experiment);
      const legacy = !experiment.publicationStatus;
      const remoteRequired = published || experiment.deletionPending || (legacy && Boolean(experiment.storage));
      if (!remoteRequired && !(legacy && signedIn && functionsUrl)) {
        await deleteLocalExperiment(experimentID);
        return { localDone: true };
      }
      return { published, publicationBackend: experiment.publicationBackend };
    });
    if (decision.localDone) return res.json({ success: true });
    if (!signedIn) return failure(res, 401, "SIGN_IN_REQUIRED", "Sign in to delete this published experiment.");
    if (!functionsUrl || (decision.publicationBackend && decision.publicationBackend !== functionsUrl)) {
      return failure(res, 503, "BACKEND_UNAVAILABLE", "Connect to the Firebase backend that published this experiment and try again.");
    }

    checkingPublication = true;
    const endpoint = `${functionsUrl}/apiDeleteExperiment`;
    const { status, body } = await deleteFromFirebase(endpoint, experimentID, authorization);
    const confirmed = status === 200 && body?.success === true && body.experimentID === experimentID
      && body.repoDeleted === true && body.rtdbCleared === true && body.folderDeleted === false;
    const pending = status === 202 && body?.pending === true && body.experimentID === experimentID;
    const absent = status === 404 && body?.code === "EXPERIMENT_NOT_FOUND";
    if (absent && !decision.published) {
      await deleteLocalExperiment(experimentID, functionsUrl);
      return res.json({ success: true });
    }

    const recognized = confirmed || pending || status === 409 || status === 424;
    if (recognized || status >= 500 || status === 200 || status === 202) {
      await withDbMutation(data => {
        const experiment = findExperiment(data, experimentID);
        if (!experiment) return;
        verifyPublicationBackend(experiment, functionsUrl);
        experiment.deletionPending = true;
        experiment.publicationBackend ||= functionsUrl;
        if (recognized && !hasPublication(experiment)) experiment.publicationStatus = "pending";
      });
    }

    if (confirmed) {
      await deleteLocalExperiment(experimentID, functionsUrl, true);
      return res.json({ success: true });
    }
    if (pending) {
      return res.status(202).json({
        success: false, pending: true, code: body.code,
        message: body.message || "Deletion is pending. Retry to check progress.",
      });
    }
    if (absent) {
      return failure(res, 404, "PUBLICATION_NOT_VERIFIED", "The published experiment could not be found in this backend. Verify the publication before retrying.");
    }
    if (status === 400 && (body?.code === "INVALID_EXPERIMENT_ID" || !body?.code)) {
      return failure(res, 503, "DELETION_CONTRACT_UNAVAILABLE", "Update the Firebase backend to delete this publication while preserving stored results, then try again.");
    }
    if ([400, 401, 403, 409, 424, 503].includes(status) && typeof body?.message === "string") {
      return failure(res, status, body.code, body.message);
    }
    return failure(res, 503, "DELETION_UNCONFIRMED", deletionUnavailable);
  } catch (error) {
    if (error.status === 409) return failure(res, 409, "PUBLICATION_CHANGED", error.message);
    console.error("Could not delete the local experiment:", error.message);
    return failure(res, checkingPublication ? 503 : 500, "LOCAL_DELETION_FAILED", "The local experiment could not be removed. Try again.");
  }
});

export default router;
