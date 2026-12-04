import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { store } from '../mock-providers/store.mjs';
import { startHarness } from './harness.mjs';
import { finish, participant } from './settings-helpers.mjs';

let h;
before(async () => { try { h = await startHarness({ storageResults: true }); }
  catch (error) { setTimeout(() => process.exit(1), 500).unref(); throw error; } });
after(async () => { await h?.close(); });

test('current experiment deletion drains receipts, jobs, metadata and presence and preserves the exported CSV', async () => {
  const study = await h.study({ auto: false });
  const run = await participant(h, study);
  try {
    const { sid } = run;
    await run.page.locator('#answer').waitFor();
    const experiment = h.db.collection('experiments').doc(study.id), session = experiment.collection('sessions').doc(sid);
    const pending = await h.deletePublishedExperiment(study.id);
    assert.equal(pending.status, 202);
    assert.equal(pending.body.code, 'SESSIONS_OPEN');
    const rejected = await fetch(h.origin + '/apiData', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'createSession', sessionProtocolVersion: 3, experimentID: study.id,
        sessionId: randomUUID(), connectionId: randomUUID(), writeToken: randomUUID() }),
    });
    assert.equal(rejected.status, 409);
    assert.match((await rejected.json()).message, /closing to new participants/);

    const exported = await finish(h, study, run);
    const metadata = experiment.collection('session_metadata').doc(sid);
    await metadata.collection('participant_files').doc('file-1').set({ name: 'participant.txt' });
    await metadata.collection('trials').doc('trial-1').set({ response: 'metadata response' });
    assert.equal((await session.collection('event_receipts').get()).size, 5);
    const jobs = await session.collection('export_jobs').get(); assert.ok(jobs.size > 0);
    assert.equal(exported.rows.length, 5);
    assert.equal((await experiment.get()).data().sessionExportProtocolVersion, 1);

    const { folder } = exported.session.exportDestination;
    assert.ok(store.github.repos.has(`lab/${study.id}`));

    h.faults.push({ provider: 'github', method: 'DELETE', path: `/repos/lab/${study.id}`, status: 503 });
    assert.equal((await h.deletePublishedExperiment(study.id)).status, 503);
    assert.ok((await experiment.get()).exists);
    const removed = await h.deletePublishedExperiment(study.id);
    assert.equal(removed.status, 200);
    const result = removed.body;
    assert.equal(result.success, true); assert.equal(result.rtdbCleared, true);
    assert.equal(result.folderDeleted, false);
    assert.equal(store.github.repos.has(`lab/${study.id}`), false);
    assert.equal((await fetch(study.url)).status, 404);
    assert.ok(store.drive.files.has(folder));
    assert.equal(store.drive.files.get(exported.session.exportReceipt.resource.id).content.toString('utf8'), exported.csv);
    assert.equal((await experiment.get()).exists, false); assert.equal((await session.get()).exists, false);
    assert.equal((await metadata.get()).exists, false);
    for (const name of ['trials', 'event_receipts', 'export_jobs']) assert.equal((await session.collection(name).get()).size, 0);
    for (const job of jobs.docs) assert.equal((await job.ref.collection('chunks').get()).size, 0);
    for (const name of ['participant_files', 'trials']) assert.equal((await metadata.collection(name).get()).size, 0);
    for (const name of ['sessions', 'session_connections', 'session_connection_leases']) {
      assert.equal((await h.realtime.ref(`${name}/${study.id}`).once('value')).val(), null);
    }
    assert.equal((await h.deletePublishedExperiment(study.id)).status, 200);
  } finally { await run.context.close(); }
});
