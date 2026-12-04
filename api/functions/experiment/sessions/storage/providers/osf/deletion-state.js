import { randomUUID } from "node:crypto";
import { db } from "../../../../../app.js";
import { EXPORT_LEASE_MS, exportError } from "../../../export/contract.js";

export function acquireOsfSessionDeletion(transaction, refs, experiment, session, previous, target) {
  if (previous && previous.owner !== experiment.owner) {
    throw exportError("The deletion belongs to a different experiment owner", { status: 403 });
  }
  if (previous?.phase === "complete") return { complete: true };
  if (experiment.deleting || (experiment.deletionPending && !previous && !session?.deleting)) {
    throw exportError("The experiment is being deleted", { status: 409, code: "EXPERIMENT_DELETING" });
  }
  const now = Date.now();
  if (previous?.leaseUntil > now) return { busy: true };

  const operation = previous ?? {
    owner: target.owner,
    folderIdentifier: target.folderIdentifier,
    resourceId: target.resourceId ?? null,
    phase: "preparing",
    previousDeleting: session?.deleting === true,
    hadSession: Boolean(session),
    timeoutPending: session?.timeoutPending === true,
    presenceCheckPending: session?.presenceCheckPending === true,
  };
  const leaseId = randomUUID();
  transaction.set(refs.operationRef, { ...operation, leaseId, leaseUntil: now + EXPORT_LEASE_MS });
  if (!previous) {
    transaction.set(refs.sessionRef, { deleting: true, exportFence: (session?.exportFence || 0) + 1 }, { merge: true });
  }
  return { ...refs, ...operation, leaseId };
}

export async function updateOsfSessionDeletion(attempt, write) {
  try {
    return await db.runTransaction(async transaction => {
      const operation = (await transaction.get(attempt.operationRef)).data();
      if (operation?.leaseId !== attempt.leaseId || operation.leaseUntil <= Date.now()) {
        throw exportError("Another request is recovering this deletion", { status: 202, code: "SESSION_DELETION_IN_PROGRESS" });
      }
      return write(transaction, operation);
    });
  } catch (error) {
    if (error.status) throw error;
    throw exportError("The deletion state could not be saved. Try again shortly", { status: 503, code: "SESSION_DELETION_STATE_UNAVAILABLE" });
  }
}

export function releaseOsfSessionDeletion(attempt, phase) {
  return updateOsfSessionDeletion(attempt, async (transaction, operation) => {
    if (operation.phase !== phase) return false;
    const session = await transaction.get(attempt.sessionRef);
    if (session.exists) {
      if (operation.hadSession) {
        transaction.update(attempt.sessionRef, {
          deleting: operation.previousDeleting,
          ...(operation.timeoutPending && { timeoutPending: true }),
          ...(operation.presenceCheckPending && { presenceCheckPending: true }),
        });
      } else {
        transaction.delete(attempt.sessionRef);
      }
    }
    transaction.delete(attempt.operationRef);
    return true;
  });
}

export function finishOsfSessionDeletion(attempt) {
  return updateOsfSessionDeletion(attempt, async (transaction, operation) => {
    if (operation.phase !== "cleanup") {
      throw exportError("OSF deletion has not been confirmed", { status: 409 });
    }
    const experiment = (await transaction.get(attempt.experimentRef)).data();
    if (!experiment || experiment.owner !== operation.owner) {
      throw exportError("The experiment is unavailable to finish session deletion", { status: 409 });
    }
    transaction.update(attempt.experimentRef, { sessions: Math.max(0, (experiment.sessions || 0) - 1) });
    transaction.delete(attempt.sessionRef);
    transaction.set(attempt.operationRef, { owner: operation.owner, phase: "complete" });
  });
}
