import { db } from "../../../app.js";
import writeLog from "../logging/write-log.js";
import MESSAGES from "../../api/messages.js";
import { getValidToken } from "../../../oauth/index.js";
import { deleteSession } from "../storage.js";
import { exportError } from "../export/contract.js";
import { prepareSessionExportDeletion, purgeSessionExportData } from '../export/deletion.js';
import { getOsfComponentId } from "../storage/providers/osf/reference.js";
import {
  getInvalidTokenMessage,
  getSessionFolderIdentifier,
} from "./helpers.js";

function resolveDeletionTarget(experiment, session, experimentID, sessionId) {
  const destination = session?.exportDestination ?? session?.configuration?.exportDestination;
  const currentProvider = experiment.storageProvider || "googledrive";
  const storageProvider = destination?.provider || session?.storageProvider || currentProvider;

  if (storageProvider !== "osf") {
    return {
      storageProvider,
      owner: destination?.owner || experiment.owner,
      folderIdentifier: destination?.folder || (storageProvider === currentProvider ? getSessionFolderIdentifier(experiment) : null),
    };
  }

  const owner = experiment.owner;
  if (!owner || (destination?.owner && destination.owner !== owner)) {
    throw exportError("The recorded storage account does not belong to the experiment owner", { status: 403 });
  }
  if ((session?.experimentID && session.experimentID !== experimentID) || (session?.sessionId && session.sessionId !== sessionId)) {
    throw exportError("Session not found for this experiment", { status: 404 });
  }

  const legacyExperiment = !experiment.publishedConfiguration && session?.sessionProtocolVersion !== 3 && currentProvider === "osf";
  const legacyFolder = session?.osfComponentId || session?.osfUploadLink
    || (legacyExperiment && (experiment.osfComponentId || experiment.osfUploadLink));
  const folderIdentifier = getOsfComponentId(destination ? destination.folder : legacyFolder);
  if (!folderIdentifier) throw exportError("The original OSF component could not be determined", { status: 409 });

  const resource = session?.exportReceipt?.resource;
  if ((resource?.provider && resource.provider !== "osf")
      || (resource?.id != null && (typeof resource.id !== "string" || !resource.id.trim()))) {
    throw exportError("The OSF CSV identity could not be verified from its export receipt", { status: 409 });
  }
  return { storageProvider, owner, folderIdentifier, resourceId: resource?.id };
}

/**
 * Función auxiliar para eliminar sesión
 */
export async function handleDeleteSession(req, res, experimentID, sessionId) {
  try {
    await writeLog(experimentID, "deleteSession");

    const exp_doc_ref = db.collection("experiments").doc(experimentID);
    const exp_doc = await exp_doc_ref.get();

    if (!exp_doc.exists) {
      res.status(400).json(MESSAGES.EXPERIMENT_NOT_FOUND);
      return;
    }

    const exp_data = exp_doc.data();
    const { registered, target } = await prepareSessionExportDeletion(experimentID, sessionId, session =>
      resolveDeletionTarget(exp_data, session, experimentID, sessionId));
    const { storageProvider, owner, folderIdentifier, resourceId } = target;

    const tokenResult = await getValidToken(storageProvider, owner);

    if (!tokenResult.success) {
      res.status(400).json(getInvalidTokenMessage(storageProvider));
      return;
    }

    console.log(`Deleting session from ${storageProvider}:`, {
      folderIdentifier,
      experimentID,
      sessionId,
    });

    const result = await deleteSession(
      storageProvider,
      tokenResult.access_token,
      folderIdentifier,
      experimentID,
      sessionId,
      resourceId,
    );

    console.log(`${storageProvider} delete result:`, result);

    if (!result.success) {
      const status = storageProvider === "osf" && [404, 409].includes(result.errorCode) ? result.errorCode : 400;
      res.status(status).json({
        success: false,
        message: result.errorText || "Error deleting session",
      });
      return;
    }
    if (registered) await purgeSessionExportData(db.collection('experiments').doc(experimentID).collection('sessions').doc(sessionId));

    // H-5: floor the decrement at 0 so deleting an "uncounted" session (e.g.
    // imported test data, or a duplicate delete) doesn't drive the counter
    // negative. Wrapped in a transaction to avoid lost updates.
    try {
      await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(exp_doc_ref);
        const current = snap.exists ? snap.data()?.sessions || 0 : 0;
        transaction.set(
          exp_doc_ref,
          { sessions: Math.max(0, current - 1) },
          { merge: true },
        );
      });
    } catch (txnErr) {
      console.error(
        "[handleDeleteSession] sessions counter txn failed:",
        txnErr,
      );
    }

    res.status(200).json({
      success: true,
      message: "Session deleted successfully",
    });
  } catch (error) {
    console.error("Error in handleDeleteSession:", error);
    res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : "Internal server error",
    });
  }
}
