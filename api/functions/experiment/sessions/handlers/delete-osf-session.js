import { getValidToken } from "../../../oauth/index.js";
import { exportError } from "../export/contract.js";
import { purgeSessionExportData } from "../export/deletion.js";
import { deleteLocatedSessionCsv, locateSessionCsv } from "../storage/providers/osf/delete-session.js";
import {
  finishOsfSessionDeletion,
  releaseOsfSessionDeletion,
  updateOsfSessionDeletion,
} from "../storage/providers/osf/deletion-state.js";

const completed = { status: 200, body: { success: true, message: "Session deleted successfully" } };
const inProgress = {
  status: 202,
  body: { success: false, pending: true, code: "SESSION_DELETION_IN_PROGRESS", message: "Session deletion is in progress. Try again shortly." },
};

function providerError(result) {
  if ([401, 403].includes(result.errorCode)) {
    return exportError("Reconnect the original OSF account or check its file deletion permissions", { status: 424, code: "OSF_RECONNECT_REQUIRED" });
  }
  if ([404, 409].includes(result.errorCode)) {
    return exportError(result.errorText, { status: result.errorCode, code: result.errorCode === 404 ? "OSF_CSV_NOT_FOUND" : "OSF_DESTINATION_UNVERIFIED" });
  }
  return exportError("OSF could not confirm the session CSV. Try again.", { status: 503, code: "OSF_UNAVAILABLE" });
}

function storageTokenError(result) {
  if (result.retryable && result.code !== "OAUTH_REAUTH_PENDING") {
    return exportError("OSF credentials are temporarily unavailable", { status: 503, code: "OSF_UNAVAILABLE" });
  }
  return exportError("Reconnect the original OSF account before deleting the session", { status: 424, code: "OSF_RECONNECT_REQUIRED" });
}

function unsuccessful(error) {
  return { status: error.status, body: { success: false, code: error.code, message: error.message } };
}

export async function deleteOsfSession(attempt) {
  if (attempt.complete) return completed;
  if (attempt.busy) return inProgress;

  const firstAttempt = attempt.phase === "preparing";
  let phase = attempt.phase;
  try {
    if (phase !== "cleanup") {
      if (phase === "removing" && !attempt.resourceId) {
        throw exportError("The original OSF CSV must be identified before retrying");
      }
      const credentials = await getValidToken("osf", attempt.owner);
      if (!credentials.success) throw storageTokenError(credentials);
      const token = credentials.access_token;
      const target = await locateSessionCsv(token, attempt.folderIdentifier,
        attempt.experimentRef.id, attempt.sessionRef.id, attempt.resourceId);

      if (target.success) {
        await updateOsfSessionDeletion(attempt, transaction => transaction.update(attempt.operationRef, {
          phase: "removing", resourceId: target.resourceId,
        }));
        phase = "removing";
        const result = await deleteLocatedSessionCsv(token, target);
        if (!result.success) {
          const error = providerError(result);
          if (firstAttempt && [400, 401, 403, 405, 422].includes(result.errorCode)) {
            if (await releaseOsfSessionDeletion(attempt, "removing")) return unsuccessful(error);
            return inProgress;
          }
          throw error;
        }
      } else if (phase !== "removing" || !target.resourceMissing) {
        throw providerError(target);
      }

      await updateOsfSessionDeletion(attempt, transaction => transaction.update(attempt.operationRef, { phase: "cleanup" }));
      phase = "cleanup";
    }

    await purgeSessionExportData(attempt.sessionRef, { keepSession: true });
    await finishOsfSessionDeletion(attempt);
    return completed;
  } catch (error) {
    if (error.status === 202) return inProgress;
    if (phase === "preparing") {
      if (!await releaseOsfSessionDeletion(attempt, "preparing")) return inProgress;
      return unsuccessful(error.status ? error : exportError("OSF could not be reached before deletion. Try again.", { status: 503, code: "OSF_UNAVAILABLE" }));
    }

    // An interrupted attempt may already have removed the file. Keep the
    // session fenced and let the next request verify the saved resource ID.
    await updateOsfSessionDeletion(attempt, transaction => transaction.update(attempt.operationRef, { leaseId: null, leaseUntil: 0 }));
    if (phase === "removing") {
      return { status: 202, body: { success: false, pending: true, code: "SESSION_DELETION_UNCONFIRMED",
        message: "OSF has not confirmed the deletion. Check the connection or permissions and retry." } };
    }
    return unsuccessful(exportError("The CSV was removed. Retry to finish Firebase cleanup.", { status: 503, code: "SESSION_DELETION_CLEANUP_PENDING" }));
  }
}
