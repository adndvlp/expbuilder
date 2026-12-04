import { jest } from '@jest/globals';
import { makeTransactionalFirestore } from '../../helpers/transactional-firestore.js';
import { makeReq, makeRes } from '../../helpers/firestore-mock.js';
const store = makeTransactionalFirestore(), removeFile = jest.fn(async () => ({ success: true }));
const removePresence = jest.fn(async () => {});
jest.unstable_mockModule('../../../app.js', () => ({ db: store.db, app: {} }));
jest.unstable_mockModule('../../../experiment/sessions/logging/write-log.js', () => ({ default: async () => {} }));
jest.unstable_mockModule('../../../oauth/index.js', () => ({ getValidToken: async () => ({ success: true, access_token: 'token' }) }));
jest.unstable_mockModule('../../../experiment/sessions/storage.js', () => ({ deleteSession: removeFile }));
jest.unstable_mockModule('firebase-admin/database', () => ({ getDatabase: () => ({ ref: path => ({ remove: () => removePresence(path) }) }) }));
jest.unstable_mockModule('../../../experiment/sessions/services/folder.js', () => ({ deleteFolder: async () => ({ success: true }) }));
jest.unstable_mockModule('../../../experiment/hosting/services.js', () => ({ deleteRepositoryGithub: async () => ({ success: true }) }));
const { handleDeleteSession } = await import('../../../experiment/sessions/handlers/delete-session.js');
const base = 'experiments/EID/sessions/S1';
beforeEach(() => {
  store.reset(); removeFile.mockClear(); removePresence.mockClear();
  store.records.set('experiments/EID', { owner: 'owner', storageProvider: 'osf', osfComponentId: 'legacyComp', sessions: 1 });
  store.records.set(base, { sessionProtocolVersion: 2, exportRequestedRevision: 1, exportConfirmedRevision: 0, exportFence: 1 });
  store.records.set(base + '/event_receipts/A', { eventId: 'A' });
  store.records.set(base + '/trials/A', { response: 'A' });
  store.records.set(base + '/export_jobs/1', { status: 'pending', dispatchDue: true });
  store.records.set(base + '/export_jobs/1/chunks/0', { data: 'snapshot' });
  store.records.set(base + '/recovery_sources/original', { data: 'original backup' });
  store.records.set(base + '/recovery_plans/plan', { status: 'export_requested' });
});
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
  expect(removeFile).toHaveBeenCalledWith('osf', 'token', 'originalComp', 'EID', 'S1', 'originalFile');
});

test('uses the original component saved on a historical OSF session', async () => {
  store.records.set('experiments/EID', { owner: 'owner', storageProvider: 'dropbox', dropboxFolder: '/new', sessions: 1 });
  store.records.set(base, { storageProvider: 'osf', osfUploadLink: osfDestination.folder });

  const res = makeRes();
  await handleDeleteSession(makeReq(), res, 'EID', 'S1');

  expect(res.statusCode).toBe(200);
  expect(removeFile).toHaveBeenCalledWith('osf', 'token', 'originalComp', 'EID', 'S1', undefined);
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
