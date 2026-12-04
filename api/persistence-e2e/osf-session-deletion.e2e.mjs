import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { store } from '../mock-providers/store.mjs';
import { startHarness } from './harness.mjs';
import { disconnect, finish, participant, resume } from './settings-helpers.mjs';

async function otherAccountToken() {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.match(host, /^127\.0\.0\.1:\d+$/);
  const response = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, password: 'other-password', returnSecureToken: true }),
  });
  assert.equal(response.status, 200, 'Could not authenticate a second account in the emulator');
  const { idToken } = await response.json();
  assert.ok(idToken);
  return idToken;
}

async function saveParticipantFile(h, study, sid) {
  const content = Buffer.from('Attachment retained in OSF');
  const response = await fetch(`${h.origin}/uploadParticipantFile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      experimentID: study.id,
      sessionId: sid,
      files: [{ name: 'attachment.txt', type: 'text/plain', size: content.length, data: content.toString('base64') }],
    }),
  });
  const { fileUrl } = await response.json();
  assert.equal(response.status, 200);
  const id = new URL(fileUrl).pathname.split('/').filter(Boolean)[0];
  const file = store.osf.files.get(id);
  assert.ok(file);
  assert.deepEqual(file.content, content);
  return { id, component: file.nodeId, content, fileUrl };
}

test('authenticated OSF session deletion releases a failed lookup and reconciles a lost DELETE after republication', async t => {
  const h = await startHarness({ storageResults: true });
  t.after(() => h.close());
  const study = await h.study({ provider: 'osf', auto: false });
  const old = await participant(h, study);
  await old.page.locator('#answer').waitFor();
  const attachment = await saveParticipantFile(h, study, old.sid);
  const experiment = h.db.collection('experiments').doc(study.id);
  const oldSession = experiment.collection('sessions').doc(old.sid);
  const operation = experiment.collection('session_deletions').doc(old.sid);
  const metadata = experiment.collection('session_metadata').doc(old.sid);
  const attachmentBytes = () => store.osf.files.get(attachment.id)?.content;

  const lookupFailure = { provider: 'osf', method: 'GET', path: `/v2/nodes/${attachment.component}/files/`, status: 503 };
  h.faults.push(lookupFailure);
  assert.equal((await h.deletePublishedSession(study.id, old.sid, null)).status, 401);
  const denied = await h.deletePublishedSession(study.id, old.sid, await otherAccountToken());
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, 'EXPERIMENT_ACCESS_DENIED');
  assert.equal((await operation.get()).exists, false);
  assert.ok(h.faults.includes(lookupFailure));

  const failed = await h.deletePublishedSession(study.id, old.sid);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.code, 'OSF_UNAVAILABLE');
  assert.equal(h.faults.includes(lookupFailure), false);
  assert.equal((await operation.get()).exists, false);
  assert.equal((await oldSession.get()).data().deleting, false);
  assert.deepEqual(attachmentBytes(), attachment.content);
  await disconnect(h, study, old);
  await resume(study, old);
  const osf = await finish(h, study, old);
  assert.equal(osf.session.exportDestination.provider, 'osf');
  const original = store.osf.files.get(osf.session.exportReceipt.resource.id);
  assert.ok(original);
  assert.equal(original.nodeId, attachment.component);
  await old.context.close();

  const republished = await h.study({ id: study.id, provider: 'googledrive', auto: false });
  const fresh = await participant(h, republished);
  const drive = await finish(h, republished, fresh);
  await fresh.context.close();
  assert.equal(drive.session.exportDestination.provider, 'googledrive');
  assert.equal((await oldSession.get()).data().exportDestination.provider, 'osf');
  const driveFile = drive.session.exportReceipt.resource.id;
  const driveBytes = () => store.drive.files.get(driveFile)?.content.toString('utf8');

  const lost = { provider: 'osf', method: 'DELETE', path: `/v2/files/${original.id}/`, mode: 'lost' };
  h.faults.push(lost);
  const uncertain = await h.deletePublishedSession(study.id, old.sid);
  assert.equal(uncertain.status, 202);
  assert.equal(uncertain.body.pending, true);
  assert.equal(uncertain.body.code, 'SESSION_DELETION_UNCONFIRMED');
  assert.equal(h.faults.includes(lost), false);
  assert.equal(store.osf.files.has(original.id), false);
  assert.equal((await oldSession.get()).data().deleting, true);
  assert.equal((await experiment.get()).data().sessions, 2);
  assert.equal((await operation.get()).data().resourceId, original.id);

  const closing = await h.deletePublishedExperiment(study.id);
  assert.equal(closing.status, 202);
  assert.equal(closing.body.code, 'EXPORTS_PENDING');
  assert.ok(store.github.repos.has(`lab/${study.id}`));

  const replacement = { ...original, id: 'replacement-' + randomUUID(), content: Buffer.from('Unrelated replacement') };
  store.osf.files.set(replacement.id, replacement);
  const unexpectedDelete = { provider: 'osf', method: 'DELETE', status: 500 };
  h.faults.push(unexpectedDelete);
  const completed = await h.deletePublishedSession(study.id, old.sid);
  assert.equal(completed.status, 200);
  assert.equal(completed.body.success, true);
  assert.equal(h.faults.includes(unexpectedDelete), true);
  assert.equal((await oldSession.get()).exists, false);
  for (const name of ['trials', 'event_receipts', 'export_jobs']) {
    assert.equal((await oldSession.collection(name).get()).size, 0);
  }
  const files = await metadata.collection('participant_files').get();
  assert.equal(files.size, 1);
  assert.equal(files.docs[0].data().url, attachment.fileUrl);
  assert.deepEqual((await operation.get()).data(), { owner: 'owner', phase: 'complete' });
  assert.equal((await h.deletePublishedSession(study.id, old.sid)).status, 200);
  assert.equal((await experiment.get()).data().sessions, 1);
  assert.equal((await h.session(study.id, fresh.sid)).exportStatus, 'confirmed');
  assert.deepEqual(attachmentBytes(), attachment.content);
  assert.deepEqual(store.osf.files.get(replacement.id)?.content, replacement.content);
  assert.equal(driveBytes(), drive.csv);

  const removed = await h.deletePublishedExperiment(study.id);
  assert.equal(removed.status, 200);
  assert.equal(removed.body.folderDeleted, false);
  assert.equal((await operation.get()).exists, false);
  assert.equal((await experiment.get()).exists, false);
  assert.equal((await fetch(republished.url)).status, 404);
  assert.equal(h.faults.includes(unexpectedDelete), true);
  assert.deepEqual(attachmentBytes(), attachment.content);
  assert.deepEqual(store.osf.files.get(replacement.id)?.content, replacement.content);
  assert.equal(driveBytes(), drive.csv);
});
