import { getDatabase } from 'firebase-admin/database';
import { app } from '../../../app.js';
import { db } from '../../../app.js';
import { exportError } from './contract.js';
import { sessionReference } from './references.js';

function usesVersionedExport(data) {
  return data?.sessionProtocolVersion >= 2 || data?.exportProtocolVersion === 1;
}

export async function prepareSessionExportDeletion(experimentID, sessionId, resolveTarget) {
  const ref = sessionReference(experimentID, sessionId);
  const initial = await ref.get(), initialData = initial?.data?.();
  if (!usesVersionedExport(initialData)) return { registered: null, target: resolveTarget(initialData) };
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref), data = snapshot?.data?.();
    const target = resolveTarget(data);
    if (!usesVersionedExport(data)) return { registered: null, target };
    const revision = (data.exportConfirmedRevision || 0) + 1;
    const job = revision <= (data.exportRequestedRevision || 0)
      ? (await transaction.get(ref.collection('export_jobs').doc(String(revision)))).data() : null;
    if (data.exportLeaseUntil > Date.now() || (job?.phase === 'writing' && !['confirmed', 'empty'].includes(job.status))) {
      throw exportError('Reconcile the active or uncertain export before deleting this session', { status: 409 });
    }
    transaction.set(ref, { deleting: true, timeoutPending: false, presenceCheckPending: false, exportFence: (data.exportFence || 0) + 1 }, { merge: true });
    return { registered: data, target };
  });
}
async function drain(collection) {
  while (true) {
    const page = await collection.limit(200).get();
    if (page.empty) return;
    const batch = db.batch(); page.docs.forEach(doc => batch.delete(doc.ref)); await batch.commit();
  }
}
export async function purgeSessionExportData(ref) {
  while (true) {
    const page = await ref.collection('export_jobs').limit(100).get();
    if (page.empty) break;
    for (const doc of page.docs) await drain(doc.ref.collection('chunks'));
    const batch = db.batch(); page.docs.forEach(doc => batch.delete(doc.ref)); await batch.commit();
  }
  const [, experimentID, , sessionId] = ref.path.split('/');
  await getDatabase(app).ref(`session_connection_leases/${experimentID}/${sessionId}`).remove();
  await getDatabase(app).ref(`session_connections/${experimentID}/${sessionId}`).remove();
  await drain(ref.collection('recovery_sources')); await drain(ref.collection('recovery_plans'));
  await drain(ref.collection('event_receipts')); await drain(ref.collection('trials')); await ref.delete();
}
export async function findExperimentDeletionBlocker(transaction, experimentRef, legacySessions, now) {
  const jobs = await transaction.get(db.collectionGroup('export_jobs')
    .where('status', 'in', ['pending', 'running', 'retry_wait', 'reconciling', 'needs_attention'])
    .where('experimentID', '==', experimentRef.id).limit(1));
  if (!jobs.empty) return jobs.docs[0].data().status === 'needs_attention' ? 'EXPORTS_NEED_ATTENTION' : 'EXPORTS_PENDING';

  const sessions = experimentRef.collection('sessions');
  const pageQuery = sessions.limit(200);
  let query = pageQuery;
  while (true) {
    const page = await transaction.get(query);
    for (const session of page.docs) {
      const data = session.data();
      const count = data.receivedEventCount ?? data.trialCount ?? 0;
      if (data.exportLeaseUntil > now || data.deleting || data.historicalRecovery?.status === 'preparing') {
        return 'EXPORTS_PENDING';
      }
      if (data.sessionProtocolVersion >= 2 || data.exportProtocolVersion === 1) {
        const closed = ['completed', 'expired', 'abandoned'].includes(data.lifecycle || data.state);
        const legacyClosed = data.sessionProtocolVersion !== 3
          && ['completed', 'abandoned'].includes(legacySessions[session.id]?.state);
        if (!closed && !legacyClosed) return 'SESSIONS_OPEN';
        const receipt = data.exportReceipt;
        const requested = data.exportRequestedRevision ?? 0;
        if ((count || requested) && (!receipt || receipt.eventCount !== count || receipt.revision !== requested
            || data.exportConfirmedRevision !== requested || (count > 0 && (!receipt.csvHash || !receipt.resource)))) {
          return 'EXPORTS_PENDING';
        }
        if (!count && !(await transaction.get(session.ref.collection('trials').limit(1))).empty) return 'EXPORTS_PENDING';
      } else {
        const [metadata, trials] = await Promise.all([
          transaction.get(experimentRef.collection('session_metadata').doc(session.id)),
          transaction.get(session.ref.collection('trials').limit(1)),
        ]);
        const result = metadata.data();
        if (!result?.completedAt) return 'SESSIONS_OPEN';
        if (!trials.empty || result.batchParseFailureCount || (count && !result.fileUrl)) return 'EXPORTS_PENDING';
      }
    }
    if (page.size < 200) return null;
    query = pageQuery.startAfter(page.docs.at(-1));
  }
}
