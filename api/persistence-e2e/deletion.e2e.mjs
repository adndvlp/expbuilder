import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { store } from '../mock-providers/store.mjs';
import { startHarness } from './harness.mjs';
import { finish, participant } from './settings-helpers.mjs';

let h, dashboard;
before(async () => { try {
  h = await startHarness({ storageResults: true });
  dashboard = await (await h.authoring()).dashboard();
}
  catch (error) { setTimeout(() => process.exit(1), 500).unref(); throw error; } });
after(async () => { await h?.close(); });

test('Dashboard defers deletion for an active session and retries a GitHub failure without losing local or exported data', async t => {
  const study = await h.study({ auto: false });
  const name = 'Published deletion';
  const checkLocalCopy = await dashboard.seedLocalCopy(study.id, name, study.url);
  const run = await participant(h, study);
  const investigator = await dashboard.open(h.browser, study.id, name);
  t.after(() => investigator.close());
  try {
    const { sid } = run;
    await run.page.locator('#answer').waitFor();
    const experiment = h.db.collection('experiments').doc(study.id), session = experiment.collection('sessions').doc(sid);
    const operation = h.db.collection('experiment_deletions').doc(study.id);
    for (const [account, status] of [['none', 401], ['other', 403]]) {
      const unauthorized = await dashboard.open(h.browser, study.id, name, account);
      try {
        const result = await unauthorized.remove();
        assert.equal(result.status(), status, await result.text());
        await unauthorized.row.getByRole('alert').waitFor();
        await checkLocalCopy(true);
        assert.equal((await operation.get()).exists, false);
        assert.ok(store.github.repos.has(`lab/${study.id}`));
      } finally { await unauthorized.close(); }
    }
    const pending = await investigator.remove();
    assert.match(pending.request().headers().authorization, /^Bearer \S+$/);
    assert.equal(pending.status(), 202, await pending.text());
    assert.equal((await pending.json()).code, 'SESSIONS_OPEN');
    await investigator.row.getByText(/wait for participants to finish/i).waitFor();
    await checkLocalCopy(true);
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
    const failed = await investigator.remove('Retry deletion');
    assert.equal(failed.status(), 503, await failed.text());
    const { message } = await failed.json();
    const error = investigator.row.getByRole('alert');
    await error.waitFor();
    assert.equal(await error.textContent(), message);
    await checkLocalCopy(true);
    assert.ok(store.github.repos.has(`lab/${study.id}`));
    assert.ok((await experiment.get()).exists);
    const removed = await investigator.remove('Retry deletion');
    assert.equal(removed.status(), 200, await removed.text());
    assert.equal((await removed.json()).success, true);
    await investigator.row.waitFor({ state: 'detached' });
    await checkLocalCopy(false);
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
    const retry = await h.deletePublishedExperiment(study.id);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.rtdbCleared, true);
    assert.equal(retry.body.folderDeleted, false);
  } finally { await run.context.close(); }
});

test('Dashboard preserves an OSF export when OSF is disconnected', async t => {
  const study = await h.study({ provider: 'osf', auto: false });
  const name = 'OSF deletion';
  const checkLocalCopy = await dashboard.seedLocalCopy(study.id, name, study.url);
  const run = await participant(h, study);
  t.after(() => run.context.close());
  const exported = await finish(h, study, run);
  assert.equal(exported.session.exportDestination.provider, 'osf');
  const before = structuredClone(store.osf.files);
  assert.ok(before.size > 0);
  const folders = structuredClone(store.osf.nodes);
  const owner = h.db.collection('users').doc('owner');
  const credentials = (await owner.get()).data().osfTokens;
  await owner.update({ osfTokens: null });
  try {
    const investigator = await dashboard.open(h.browser, study.id, name);
    t.after(() => investigator.close());
    const removed = await investigator.remove();
    assert.equal(removed.status(), 200, await removed.text());
    await investigator.row.waitFor({ state: 'detached' });
    await checkLocalCopy(false);
    assert.equal((await fetch(study.url)).status, 404);
    assert.deepEqual(structuredClone(store.osf.files), before);
    assert.deepEqual(structuredClone(store.osf.nodes), folders);
  } finally { await owner.update({ osfTokens: credentials }); }
});

test('Dashboard deletes a Run Locally experiment and its local results without Firebase sign-in', async t => {
  const id = randomUUID(), name = 'Run Locally deletion';
  const checkLocalCopy = await dashboard.seedLocalCopy(id, name);
  const investigator = await dashboard.open(h.browser, id, name, 'none');
  t.after(() => investigator.close());
  const removed = await investigator.remove();
  assert.equal(removed.status(), 200, await removed.text());
  await investigator.row.waitFor({ state: 'detached' });
  await checkLocalCopy(false);
});
