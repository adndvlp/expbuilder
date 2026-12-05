import { jest } from '@jest/globals';
import { makeTransactionalFirestore } from '../../helpers/transactional-firestore.js';
import { makeReq, makeRes } from '../../helpers/firestore-mock.js';
const store = makeTransactionalFirestore(), removeFile = jest.fn(), locateFile = jest.fn(), getToken = jest.fn();
const removePresence = jest.fn(async () => {});
const writeLog = jest.fn(async () => {});
jest.unstable_mockModule('../../../app.js', () => ({ db: store.db, app: {} }));
jest.unstable_mockModule('../../../experiment/sessions/logging/write-log.js', () => ({ default: writeLog }));
jest.unstable_mockModule('../../../oauth/index.js', () => ({ getValidToken: getToken }));
jest.unstable_mockModule('../../../experiment/sessions/storage/providers/osf/delete-session.js', () => ({
  locateSessionCsv: locateFile, deleteLocatedSessionCsv: removeFile, deleteSession: jest.fn(),
}));
jest.unstable_mockModule('firebase-admin/database', () => ({ getDatabase: () => ({ ref: path => ({ remove: () => removePresence(path) }) }) }));
jest.unstable_mockModule('../../../experiment/sessions/services/folder.js', () => ({ deleteFolder: async () => ({ success: true }) }));
jest.unstable_mockModule('../../../experiment/hosting/services.js', () => ({ deleteRepositoryGithub: async () => ({ success: true }) }));
const { handleDeleteSession } = await import('../../../experiment/sessions/handlers/delete-session.js');
const { findExperimentDeletionBlocker } = await import('../../../experiment/sessions/export/deletion.js');
const { requestSessionExport } = await import('../../../experiment/sessions/export/request.js');
const experimentPath = 'experiments/EID';
const base = 'experiments/EID/sessions/S1';
const operationPath = 'experiments/EID/session_deletions/S1';
const located = { success: true, resourceId: 'originalFile', deleteUrl: 'https://files.osf.io/delete/originalFile' };

async function remove(uid = 'owner') {
  const res = makeRes();
  await handleDeleteSession(makeReq(), res, 'EID', 'S1', uid);
  return res;
}

beforeEach(() => {
  store.reset(); removePresence.mockClear(); writeLog.mockClear();
  locateFile.mockReset().mockResolvedValue(located);
  removeFile.mockReset().mockResolvedValue({ success: true });
  getToken.mockReset().mockResolvedValue({ success: true, access_token: 'token' });
  store.records.set('experiments/EID', { owner: 'owner', storageProvider: 'osf', osfComponentId: 'legacyComp', sessions: 1 });
  store.records.set(base, { experimentID: 'EID', sessionId: 'S1', sessionProtocolVersion: 2,
    exportRequestedRevision: 1, exportConfirmedRevision: 0, exportFence: 1 });
  store.records.set(base + '/event_receipts/A', { eventId: 'A', sequence: 0, payloadHash: 'hash' });
  store.records.set(base + '/trials/A', { response: 'A' });
  store.records.set(base + '/export_jobs/1', { status: 'pending', dispatchDue: true });
  store.records.set(base + '/export_jobs/1/chunks/0', { data: 'snapshot' });
  store.records.set(base + '/recovery_sources/original', { data: 'original backup' });
  store.records.set(base + '/recovery_plans/plan', { status: 'export_requested' });
});

afterEach(() => jest.restoreAllMocks());
test.each([2, 3])('deleting a protocol %s session stops its jobs and removes new child resources', async version => {
  store.records.set(base, { ...store.records.get(base), sessionProtocolVersion: version,
    exportDestination: { provider: 'osf', owner: 'owner', folder: 'legacyComp' } });
  const res = makeRes(); await handleDeleteSession(makeReq(), res, 'EID', 'S1');
  expect(res.statusCode).toBe(200);
  expect([...store.records.keys()].filter(key => key.startsWith(base))).toEqual([]);
  expect(store.records.get('experiments/EID').sessions).toBe(0);
  expect(removeFile).toHaveBeenCalledTimes(1);
});
test('deleting a session with an active or uncertain writer preserves both copies until the write is reconciled', async () => {
  store.records.set(base + '/export_jobs/1', { status: 'reconciling', phase: 'writing', dispatchDue: true });
  const res = makeRes(); await handleDeleteSession(makeReq(), res, 'EID', 'S1');
  expect(res.statusCode).toBe(409);
  expect(removeFile).not.toHaveBeenCalled();
  expect(store.records.has(base + '/trials/A')).toBe(true);
});

const osfDestination = {
  provider: 'osf',
  owner: 'owner',
  folder: 'https://files.osf.io/v1/resources/originalComp/providers/osfstorage/',
};

test.each([
  { exportDestination: osfDestination },
  { configuration: { exportDestination: osfDestination } },
])('uses the recorded OSF component and receipt after republication', async sessionConfig => {
  const ref = 'experiments/EID';
  store.records.set(ref, { ...store.records.get(ref), storageProvider: 'googledrive', driveFolderId: 'newDriveFolder', publishedConfiguration: {} });
  store.records.set(base, { ...store.records.get(base), ...sessionConfig,
    exportReceipt: { resource: { provider: 'osf', id: 'originalFile' } } });

  const res = makeRes();
  await handleDeleteSession(makeReq(), res, 'EID', 'S1');

  expect(res.statusCode).toBe(200);
  expect(locateFile).toHaveBeenCalledWith('token', 'originalComp', 'EID', 'S1', 'originalFile');
  expect(removeFile).toHaveBeenCalledWith('token', located);
});

test('uses the original component saved on a historical OSF session', async () => {
  store.records.set('experiments/EID', { owner: 'owner', storageProvider: 'dropbox', dropboxFolder: '/new', sessions: 1 });
  store.records.set(base, { storageProvider: 'osf', osfUploadLink: osfDestination.folder });

  const res = makeRes();
  await handleDeleteSession(makeReq(), res, 'EID', 'S1');

  expect(res.statusCode).toBe(200);
  expect(locateFile).toHaveBeenCalledWith('token', 'originalComp', 'EID', 'S1', null);
  expect(removeFile).toHaveBeenCalledWith('token', located);
});

test('rejects an incomplete recorded destination before setting the deletion flag', async () => {
  store.records.set(base, { ...store.records.get(base), exportDestination: { provider: 'osf', owner: 'owner' } });

  const res = makeRes();
  await handleDeleteSession(makeReq(), res, 'EID', 'S1');

  expect(res.statusCode).toBe(409);
  expect(store.records.get(base).deleting).toBeUndefined();
  expect(removeFile).not.toHaveBeenCalled();
});

test('rejects an OSF destination owned by another account before setting the deletion flag', async () => {
  store.records.set(base, { ...store.records.get(base), exportDestination: { ...osfDestination, owner: 'other' } });

  const res = makeRes();
  await handleDeleteSession(makeReq(), res, 'EID', 'S1');

  expect(res.statusCode).toBe(403);
  expect(store.records.get(base).deleting).toBeUndefined();
  expect(removeFile).not.toHaveBeenCalled();
});

test('authorizes the experiment owner before setting a lock, writing a log or contacting OSF', async () => {
  const previous = store.records.get(base);
  const denied = await remove('other-user');

  expect(denied.statusCode).toBe(403);
  expect(store.records.get(base)).toEqual(previous);
  expect(store.records.has(operationPath)).toBe(false);
  expect(writeLog).not.toHaveBeenCalled();
  expect(getToken).not.toHaveBeenCalled();
});

test('releases the session and keeps its export and timeout schedule after a failed OSF lookup', async () => {
  store.records.set(base, { ...store.records.get(base), lifecycle: 'active', timeoutPending: true,
    timeoutNextDispatchAt: 100, presenceCheckPending: true, presenceCheckAt: 200 });
  locateFile.mockImplementationOnce(async () => {
    const current = store.records.get(base);
    expect(current.deleting).toBe(true);
    expect(store.records.get(operationPath).phase).toBe('preparing');
    // A concurrent presence worker may clear these flags while the session is fenced.
    store.records.set(base, { ...current, timeoutPending: false, presenceCheckPending: false });
    return { success: false, errorCode: 404, errorText: 'Error accessing OSF component' };
  });

  const res = await remove();

  expect(res.statusCode).toBe(404);
  expect(store.records.has(operationPath)).toBe(false);
  expect(store.records.get(base)).toMatchObject({ deleting: false, exportFence: 2, timeoutPending: true,
    timeoutNextDispatchAt: 100, presenceCheckPending: true, presenceCheckAt: 200 });
  expect(store.records.has(base + '/trials/A')).toBe(true);
  expect(removeFile).not.toHaveBeenCalled();
  await expect(requestSessionExport('EID', 'S1')).resolves.toMatchObject({ success: true, revision: 2 });
});

test('credential rejection releases the lock and leaves the CSV and session intact', async () => {
  getToken.mockResolvedValueOnce({ success: false });

  const res = await remove();

  expect(res.statusCode).toBe(424);
  expect(res.jsonBody.code).toBe('OSF_RECONNECT_REQUIRED');
  expect(store.records.get(base).deleting).toBe(false);
  expect(store.records.has(operationPath)).toBe(false);
  expect(locateFile).not.toHaveBeenCalled();
  expect(removeFile).not.toHaveBeenCalled();
});

test('never sends DELETE when saving the remote intent fails', async () => {
  locateFile.mockImplementationOnce(async () => {
    store.failNextCommit(new Error('Firestore temporarily unavailable'));
    return located;
  });

  const res = await remove();

  expect(res.statusCode).toBe(503);
  expect(res.jsonBody.code).toBe('SESSION_DELETION_STATE_UNAVAILABLE');
  expect(store.records.get(base).deleting).toBe(false);
  expect(store.records.has(operationPath)).toBe(false);
  expect(removeFile).not.toHaveBeenCalled();
});

test('a first DELETE rejected for permission can release the session', async () => {
  removeFile.mockResolvedValueOnce({ success: false, errorCode: 403 });

  const res = await remove();

  expect(res.statusCode).toBe(424);
  expect(store.records.has(operationPath)).toBe(false);
  expect(store.records.get(base).deleting).toBe(false);
  expect(store.records.get(experimentPath).sessions).toBe(1);
});

test('an unconfirmed DELETE keeps its resource ID until the same CSV is verified absent', async () => {
  removeFile.mockImplementationOnce(async () => {
    expect(store.records.get(operationPath)).toMatchObject({ phase: 'removing', resourceId: located.resourceId });
    throw new Error('response lost');
  });
  expect((await remove()).jsonBody).toMatchObject({ pending: true, code: 'SESSION_DELETION_UNCONFIRMED' });
  expect(store.records.get(base).deleting).toBe(true);
  expect(store.records.get(experimentPath).sessions).toBe(1);

  locateFile.mockResolvedValueOnce({ success: false, errorCode: 404, errorText: 'Error accessing OSF component' });
  expect((await remove()).statusCode).toBe(202);
  expect(store.records.has(base + '/trials/A')).toBe(true);

  locateFile.mockResolvedValueOnce({ success: false, errorCode: 409, resourceMissing: true });
  expect((await remove()).statusCode).toBe(200);
  expect(locateFile).toHaveBeenLastCalledWith('token', 'legacyComp', 'EID', 'S1', located.resourceId);
  expect(removeFile).toHaveBeenCalledTimes(1);
  expect(store.records.has(base)).toBe(false);
  expect(store.records.get(operationPath)).toEqual({ owner: 'owner', phase: 'complete' });
});

test('a rejected retry leaves the session blocked when the previous DELETE result was ambiguous', async () => {
  removeFile.mockResolvedValueOnce({ success: false, errorCode: 503 }).mockResolvedValueOnce({ success: false, errorCode: 403 });

  expect((await remove()).statusCode).toBe(202);
  expect((await remove()).statusCode).toBe(202);
  expect(locateFile).toHaveBeenLastCalledWith('token', 'legacyComp', 'EID', 'S1', located.resourceId);
  expect(store.records.get(base).deleting).toBe(true);
  expect(store.records.get(operationPath).phase).toBe('removing');
});

test('retries the remaining Firebase cleanup without touching OSF again and decrements once', async () => {
  store.records.set(experimentPath, { ...store.records.get(experimentPath), sessions: 2 });
  store.records.set('experiments/EID/session_metadata/S1/participant_files/one', { name: 'kept.txt' });
  store.failNextDeleteOf(base + '/trials', new Error('Firestore temporarily unavailable'));

  const failed = await remove();
  expect(failed.statusCode).toBe(503);
  expect(failed.jsonBody.code).toBe('SESSION_DELETION_CLEANUP_PENDING');
  expect(store.records.get(operationPath).phase).toBe('cleanup');
  expect(store.records.has(base)).toBe(true);
  expect(store.records.get(experimentPath).sessions).toBe(2);

  expect((await remove()).statusCode).toBe(200);
  expect((await remove()).statusCode).toBe(200);
  expect(getToken).toHaveBeenCalledTimes(1);
  expect(removeFile).toHaveBeenCalledTimes(1);
  expect(store.records.get(experimentPath).sessions).toBe(1);
  expect(store.records.has('experiments/EID/session_metadata/S1/participant_files/one')).toBe(true);
});

test('two requests share the recorded operation even if the experiment closes admission in between', async () => {
  let allowLookup;
  let lookupStarted;
  const started = new Promise(resolve => { lookupStarted = resolve; });
  locateFile.mockImplementationOnce(() => new Promise(resolve => {
    allowLookup = resolve;
    lookupStarted();
  }));
  const first = remove();
  await started;
  store.records.set(experimentPath, { ...store.records.get(experimentPath), deletionPending: true });

  const concurrent = await remove();
  expect(concurrent.statusCode).toBe(202);
  expect(concurrent.jsonBody.code).toBe('SESSION_DELETION_IN_PROGRESS');
  expect(removeFile).not.toHaveBeenCalled();
  store.records.delete(base + '/export_jobs/1');
  expect(await store.db.runTransaction(tx => findExperimentDeletionBlocker(tx, store.db.doc(experimentPath), {}, Date.now())))
    .toBe('EXPORTS_PENDING');

  allowLookup(located);
  expect((await first).statusCode).toBe(200);
  expect(removeFile).toHaveBeenCalledTimes(1);
});

test('a request that lost its lease cannot remove the CSV or undo the newer attempt', async () => {
  let now = 1_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  let allowLookup;
  let lookupStarted;
  const started = new Promise(resolve => { lookupStarted = resolve; });
  locateFile.mockImplementationOnce(() => new Promise(resolve => {
    allowLookup = resolve;
    lookupStarted();
  }));
  const expired = remove();
  await started;
  now = store.records.get(operationPath).leaseUntil + 1;

  expect((await remove()).statusCode).toBe(200);
  allowLookup(located);
  expect((await expired).statusCode).toBe(202);
  expect(removeFile).toHaveBeenCalledTimes(1);
  expect(store.records.get(operationPath).phase).toBe('complete');
});

test('a legacy deletion flag can be recovered during experiment draining without clearing an unverified old attempt', async () => {
  store.records.set(base, { ...store.records.get(base), deleting: true });
  store.records.set(experimentPath, { ...store.records.get(experimentPath), deletionPending: true });
  locateFile.mockResolvedValueOnce({ success: false, errorCode: 404, errorText: 'Session not found' });

  expect((await remove()).statusCode).toBe(404);
  expect(store.records.get(base).deleting).toBe(true);
  expect(store.records.has(operationPath)).toBe(false);
  expect((await remove()).statusCode).toBe(200);
  expect(removeFile).toHaveBeenCalledTimes(1);
});
