import { randomUUID } from "node:crypto";
import { getDatabase } from "firebase-admin/database";
import { app, db } from "../app.js";
import { removePublishedRepository, resolvePublishedRepository } from "./hosting/published-repository.js";
import { assertExperimentOwner, validateExperimentIdentity } from "./identity.js";
import writeLog from "./sessions/logging/write-log.js";
import { findExperimentDeletionBlocker } from "./sessions/export/deletion.js";
import { exportError } from "./sessions/export/contract.js";

const DELETION_LEASE_MS = 360_000;
const pendingMessages = {
  SESSIONS_OPEN: "Wait for participants to finish or for their sessions to expire.",
  EXPORTS_PENDING: "Wait for session exports to finish, then try again.",
  DELETION_IN_PROGRESS: "Deletion is in progress. Try again shortly.",
};

const pending = (experimentID, code) => ({ success: false, pending: true, experimentID, code, message: pendingMessages[code] });
const completed = experimentID => ({
  success: true, experimentID, message: "Experiment deleted successfully", repoDeleted: true, rtdbCleared: true, folderDeleted: false,
});

/**
 * Stream-delete a collection in page-sized chunks. Optionally drains named
 * subcollections of each doc first. Bounded memory regardless of dataset
 * size — necessary for experiments with thousands of sessions (E-6).
 *
 * @param {FirebaseFirestore.CollectionReference} colRef
 * @param {Object} [options]
 * @param {string[]} [options.deleteSubcollections] - names to drain per doc
 * @param {number}   [options.pageSize=400]
 */
async function paginatedDelete(colRef, options = {}) {
  const pageSize = options.pageSize ?? 400;
  const subcols = options.deleteSubcollections ?? [];

  while (true) {
    const snap = await colRef.limit(pageSize).get();
    if (snap.empty) return;

    for (const doc of snap.docs) {
      for (const sub of subcols) {
        const name = typeof sub === 'string' ? sub : sub.name;
        await paginatedDelete(doc.ref.collection(name), { pageSize, deleteSubcollections: typeof sub === 'string' ? [] : sub.children });
      }
    }

    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    if (snap.size < pageSize) return;
  }
}

async function purgeCloudRecords(experimentRef) {
  await paginatedDelete(experimentRef.collection("session_metadata"), {
    deleteSubcollections: ["participant_files", "trials"],
  });
  await paginatedDelete(experimentRef.collection("session_metadata").doc("_unlinked").collection("participant_files"));
  await paginatedDelete(experimentRef.collection("sessions"), {
    deleteSubcollections: ["trials", "event_receipts", "recovery_sources", "recovery_plans", { name: "export_jobs", children: ["chunks"] }],
  });
  await paginatedDelete(experimentRef.collection("session_deletions"));
  const rtdb = getDatabase(app);
  for (const path of ["sessions", "session_connections", "session_connection_leases"]) {
    await rtdb.ref(`${path}/${experimentRef.id}`).remove();
  }
}

function checkPublicationLease(experiment) {
  if (experiment.publicationLeaseUntil > Date.now()) {
    throw exportError("Wait for the current publication before deleting this experiment", { status: 409, code: "PUBLICATION_IN_PROGRESS" });
  }
}

async function closeAdmission(experimentRef, operationRef, uid) {
  const [snapshot, previous] = await Promise.all([experimentRef.get(), operationRef.get()]);
  if (previous.exists) {
    assertExperimentOwner(previous.data(), uid);
    return;
  }
  const experiment = snapshot.data();
  assertExperimentOwner(experiment, uid);
  checkPublicationLease(experiment);
  const repository = await resolvePublishedRepository(experiment, experimentRef.id, uid);
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(experimentRef)).data();
    const operation = (await transaction.get(operationRef)).data();
    if (operation) {
      assertExperimentOwner(operation, uid);
      return;
    }
    assertExperimentOwner(current, uid);
    checkPublicationLease(current);
    if (current.title !== experiment.title || JSON.stringify(current.publication) !== JSON.stringify(experiment.publication)) {
      throw exportError("The publication changed. Verify the repository and try again.", { status: 409, code: "PUBLICATION_CHANGED" });
    }
    transaction.set(operationRef, { owner: uid, repository, phase: "draining" });
    transaction.update(experimentRef, {
      publication: { repository },
      deletionPending: true,
      deleting: false,
    });
  });
}

async function acquireDeletion(experimentRef, operationRef, uid) {
  return db.runTransaction(async transaction => {
    const operation = (await transaction.get(operationRef)).data();
    assertExperimentOwner(operation, uid);
    if (operation.phase === "complete") return { complete: true };
    const now = Date.now();
    if (operation.leaseUntil > now) return { blocker: "DELETION_IN_PROGRESS" };
    const experiment = (await transaction.get(experimentRef)).data();
    if (experiment || operation.phase !== "cleanup") assertExperimentOwner(experiment, uid);
    if (operation.phase === "draining") {
      const legacy = (await getDatabase(app).ref(`sessions/${experimentRef.id}`).once("value")).val() || {};
      const blocker = await findExperimentDeletionBlocker(transaction, experimentRef, legacy, now);
      if (blocker) return { blocker };
      for (const [sessionId, session] of Object.entries(legacy)) {
        if (!["completed", "abandoned"].includes(session.state)) return { blocker: "SESSIONS_OPEN" };
        if (session.finalizationError && !session.noDataToFinalize) return { blocker: "EXPORTS_PENDING" };
        if (session.finalizationProcessed !== true) {
          const metadata = (await transaction.get(experimentRef.collection("session_metadata").doc(sessionId))).data();
          if (!metadata?.completedAt) return { blocker: "EXPORTS_PENDING" };
        }
      }
      transaction.update(experimentRef, { deleting: true, active: false });
    }
    const phase = operation.phase === "draining" ? "removing" : operation.phase;
    const leaseId = randomUUID();
    transaction.update(operationRef, { phase, leaseId, leaseUntil: now + DELETION_LEASE_MS });
    return { phase, leaseId, repository: operation.repository };
  });
}

async function updateDeletion(operationRef, leaseId, write) {
  return db.runTransaction(async transaction => {
    const operation = (await transaction.get(operationRef)).data();
    if (operation?.leaseId !== leaseId) throw exportError("Deletion was taken over by another request.", { status: 409 });
    return write(transaction);
  });
}

export async function deleteExperiment(experimentID, uid) {
  validateExperimentIdentity(experimentID);
  const experimentRef = db.collection("experiments").doc(experimentID);
  const operationRef = db.collection("experiment_deletions").doc(experimentID);
  await closeAdmission(experimentRef, operationRef, uid);
  const deletion = await acquireDeletion(experimentRef, operationRef, uid);
  if (deletion.complete) return completed(experimentID);
  if (deletion.blocker === "EXPORTS_NEED_ATTENTION") {
    throw exportError("Resolve the session export error in Results before deleting this experiment.", {
      status: 409, code: deletion.blocker,
    });
  }
  if (deletion.blocker) return pending(experimentID, deletion.blocker);
  const { leaseId, phase, repository } = deletion;
  let githubConfirmed = phase === "cleanup";
  try {
    if (!githubConfirmed) {
      await writeLog(experimentID, "deleteExperiment");
      await removePublishedRepository(uid, repository);
      githubConfirmed = true;
      await updateDeletion(operationRef, leaseId, transaction => transaction.update(operationRef, { phase: "cleanup" }));
    }
    await purgeCloudRecords(experimentRef);
    await updateDeletion(operationRef, leaseId, transaction => {
      transaction.delete(experimentRef);
      transaction.set(operationRef, { owner: uid, phase: "complete" });
    });
    return completed(experimentID);
  } catch (error) {
    await updateDeletion(operationRef, leaseId, transaction => transaction.update(operationRef, {
      leaseId: null, leaseUntil: 0, ...(githubConfirmed && { phase: "cleanup" }),
    })).catch(releaseError => console.error("Could not release experiment deletion lease:", releaseError));
    if (error.status) throw error;
    console.error("Could not complete experiment deletion:", error);
    throw exportError("Experiment deletion could not be completed. Try again shortly.", { status: 503, code: "DELETION_INCOMPLETE" });
  }
}
