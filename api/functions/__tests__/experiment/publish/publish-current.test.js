import { jest } from '@jest/globals';
import { makeTransactionalFirestore } from '../../helpers/transactional-firestore.js';
import { makeReq, makeRes } from '../../helpers/firestore-mock.js';
import { createDefaultPublicSettings } from '../../../experiment/settings.js';

const store = makeTransactionalFirestore(), files = new Map();
const upload = jest.fn(async (_token, _owner, _repo, filePath, content) => {
  files.set(filePath, content); return { success: true };
});
const getStorageToken = jest.fn();
const createFolder = jest.fn();
jest.unstable_mockModule('../../../app.js', () => ({ db: store.db }));
jest.unstable_mockModule('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => ({ __op: 'serverTimestamp' }) } }));
jest.unstable_mockModule('firebase-functions/v2/https', () => ({ onRequest: (_options, handler) => handler }));
jest.unstable_mockModule('../../../utils/auth.js', () => ({ requireAuth: async () => 'owner' }));
jest.unstable_mockModule('../../../experiment/hosting/services.js', () => ({ uploadFileGithub: upload }));
jest.unstable_mockModule('../../../oauth/providers/github/token.js', () => ({
  getGithubToken: async () => ({ success: true, access_token: 'test-token' }), getGithubOwner: async () => 'lab',
}));
jest.unstable_mockModule('../../../experiment/publish/repo.js', () => ({
  provisionRepository: async () => ({
    success: true, repoExists: true, repository: { id: 7, owner: 'lab', name: 'study' },
  }),
  enablePages: async () => 'https://lab.github.io/study/',
}));
jest.unstable_mockModule('../../../oauth/index.js', () => ({ getValidToken: getStorageToken }));
jest.unstable_mockModule('../../../experiment/sessions/services/folder.js', () => ({ createFolder }));
jest.unstable_mockModule('../../../experiment/sessions/logging/write-log.js', () => ({ default: async () => {} }));

const { publishCurrentExperiment: publish } = await import('../../../experiment/publish/current.js');
const { publishExperiment } = await import('../../../experiment/publish/index.js');
const { uploadMediaFiles } = await import('../../../experiment/publish/media.js');
function input(code = 'A') {
  return { accessToken: 'test-token', owner: 'lab', repoName: 'study', experimentID: 'EID',
    htmlContent: `<html><head></head><body><script>window.JSPSYCH_EXPERIMENT_ID = 'EID';</script>${code}<img src="img/a.bin"></body></html>`,
    mediaFiles: ['img', 'vid', 'aud'].map(type => ({ type, filename: `${type === 'img' ? 'a' : type}.bin`, content: Buffer.from(code).toString('base64') })) };
}
async function publishWithProvider(storageProvider, code) {
  const response = makeRes();
  await publishExperiment(makeReq({ body: { ...input(code), storageProvider } }), response);
  return response;
}
beforeEach(() => {
  store.reset(); files.clear(); upload.mockReset();
  getStorageToken.mockReset().mockResolvedValue({ success: true, access_token: 'storage-token' });
  createFolder.mockReset().mockResolvedValue({ success: true, folderId: 'original' });
  upload.mockImplementation(async (_token, _owner, _repo, filePath, content) => { files.set(filePath, content); return { success: true }; });
  store.records.set('experiments/EID', { ...createDefaultPublicSettings(), owner: 'owner', storageProvider: 'googledrive', driveFolderId: 'original',
    useValidation: true, requiredFields: ['trial_type'] });
});

test.each(['credentials', 'folder', 'media', 'HTML', 'confirmation'])('a %s failure preserves the old destination and permits retry', async failure => {
  expect((await publishWithProvider('googledrive')).statusCode).toBe(200);
  const experiment = 'experiments/EID';
  const session = `${experiment}/sessions/S1`;
  const previous = store.records.get(experiment).publishedConfiguration;
  store.records.set(session, { exportDestination: previous.exportDestination });

  if (failure === 'credentials') getStorageToken.mockResolvedValueOnce({ success: false, error: 'Expired token' });
  if (failure === 'folder') createFolder.mockResolvedValueOnce({ success: false, errorText: 'Folder unavailable' });
  if (failure === 'media') upload.mockResolvedValueOnce({ success: false });
  if (failure === 'HTML' || failure === 'confirmation') {
    upload.mockImplementation(async (_token, _owner, _repo, filePath, content) => {
      expect(store.records.get(experiment)).toMatchObject({ storageProvider: 'googledrive', driveFolderId: 'original', publishedConfiguration: previous });
      if (filePath === 'index.html') {
        if (failure === 'HTML') return { success: false };
        store.failNextCommit(new Error('Firestore confirmation unavailable'));
      }
      files.set(filePath, content);
      return { success: true };
    });
  }

  const rejected = await publishWithProvider('dropbox', 'B');
  expect(rejected.statusCode).toBe(failure === 'credentials' || failure === 'folder' ? 400 : 500);
  expect(store.records.get(experiment)).toMatchObject({ storageProvider: 'googledrive', driveFolderId: 'original',
    publishedConfiguration: previous, publicationLeaseId: null, publicationLeaseUntil: 0 });

  upload.mockResolvedValue({ success: true });
  expect((await publishWithProvider('dropbox', 'B')).statusCode).toBe(200);
  expect(store.records.get(experiment)).toMatchObject({ storageProvider: 'dropbox', driveFolderId: null, dropboxFolder: '/ExpBuilder/study',
    publishedConfiguration: { exportDestination: { provider: 'dropbox', owner: 'owner', folder: '/ExpBuilder/study' } } });
  expect(store.records.get(session).exportDestination).toEqual(previous.exportDestination);
});

test('reuses the legacy Drive path and confirms the canonical provider ID', async () => {
  const experimentId = 'experiments/EID';
  Object.assign(store.records.get(experimentId), {
    storageProvider: 'google-drive',
    driveFolderPath: '/ExpBuilder/original-study',
  });

  expect((await publishWithProvider('google-drive')).statusCode).toBe(200);
  expect(createFolder).toHaveBeenCalledWith('googledrive', 'storage-token', '/ExpBuilder/original-study', 'study');
  expect(store.records.get(experimentId)).toMatchObject({
    storageProvider: 'googledrive',
    publishedConfiguration: {
      exportDestination: { provider: 'googledrive', owner: 'owner', folder: 'original' },
    },
  });
});

test('a first publication holds an inactive draft until the upload and destination are confirmed', async () => {
  store.records.clear();
  upload.mockImplementationOnce(async () => {
    expect(store.records.get('experiments/EID')).toMatchObject({ active: null, owner: 'owner' });
    expect(store.records.get('experiments/EID')).not.toHaveProperty('storageProvider');
    return { success: false };
  });
  expect((await publishWithProvider('dropbox')).statusCode).toBe(500);
  expect(store.records.get('experiments/EID')).toMatchObject({
    active: null, publicationLeaseUntil: 0, sessions: 0,
    publication: { pendingRepository: { id: 7, owner: 'lab', name: 'study' } },
  });
  expect(store.records.get('experiments/EID')).not.toHaveProperty('publishedConfiguration');
  expect((await publishWithProvider('googledrive')).statusCode).toBe(200);
  expect(store.records.get('experiments/EID')).toMatchObject({ active: true, storageProvider: 'googledrive',
    publishedConfiguration: { exportDestination: { provider: 'googledrive', folder: 'original' } } });
});

test.each(['draining', 'complete'])('rejects publication while the experiment deletion is %s', async phase => {
  store.records.set('experiment_deletions/EID', { owner: 'owner', phase });
  if (phase === 'complete') store.records.delete('experiments/EID');
  expect((await publishWithProvider('googledrive')).statusCode).toBe(410);
  expect(upload).not.toHaveBeenCalled();
  expect(getStorageToken).not.toHaveBeenCalled();
});

test('another provider cannot prepare a destination while the current publisher holds the lease', async () => {
  let entered, resume;
  const started = new Promise(resolve => { entered = resolve; });
  const waiting = new Promise(resolve => { resume = resolve; });
  getStorageToken.mockImplementationOnce(async () => {
    entered();
    await waiting;
    return { success: true, access_token: 'dropbox-token' };
  });
  const first = publishWithProvider('dropbox');
  await started;
  try {
    expect((await publishWithProvider('googledrive')).statusCode).toBe(409);
    expect(getStorageToken).toHaveBeenCalledTimes(1);
    expect(store.records.get('experiments/EID').storageProvider).toBe('googledrive');
  } finally {
    resume();
  }
  expect((await first).statusCode).toBe(200);
  expect(store.records.get('experiments/EID').storageProvider).toBe('dropbox');
});

test('a publisher that lost the lease cannot activate its destination or release the new lease', async () => {
  const experiment = 'experiments/EID';
  upload.mockImplementation(async (_token, _owner, _repo, filePath) => {
    if (filePath === 'index.html') {
      Object.assign(store.records.get(experiment), { publicationLeaseId: 'another-publisher' });
    }
    return { success: true };
  });
  expect((await publishWithProvider('dropbox')).statusCode).toBe(409);
  expect(store.records.get(experiment)).toMatchObject({
    storageProvider: 'googledrive', driveFolderId: 'original', publicationLeaseId: 'another-publisher',
  });
  expect(store.records.get(experiment)).not.toHaveProperty('publishedConfiguration');
});

test('the HTTP publisher writes only the current HTML/media and one configuration on the experiment', async () => {
  const request = input();
  const res = makeRes();
  await publishExperiment(makeReq({ body: { ...request, storageProvider: 'googledrive' } }), res);
  expect(res.statusCode).toBe(200);
  expect([...files.keys()].sort()).toEqual(['aud/aud.bin', 'img/a.bin', 'index.html', 'vid/vid.bin']);
  expect(files.get('index.html')).toBe(request.htmlContent);
  expect(String(files.get('img/a.bin'))).toBe('A');
  expect([...store.records.keys()]).toEqual(['experiments/EID']);
  expect(store.records.get('experiments/EID').publication).toEqual({ repository: { id: 7, owner: 'lab', name: 'study' } });
  expect(store.records.get('experiments/EID')).toMatchObject({ sessionExportProtocolVersion: 1, publishedConfiguration: {
    storageProvider: 'googledrive', exportDestination: { provider: 'googledrive', owner: 'owner', folder: 'original' },
    validation: { useValidation: true, requiredFields: ['trial_type'] },
  } });
  for (const key of ['publicationId', 'executionRevision', 'artifactUrl']) expect(res.jsonBody).not.toHaveProperty(key);
});

test('republishing after ON → OFF → ON preserves saved settings without copying them into the publication', async () => {
  for (const [code, useIndexedDB] of [['A', true], ['B', false], ['C', true]]) {
    store.records.get('experiments/EID').batchConfig = { useIndexedDB, batchSize: 3, resumeTimeoutMinutes: 45 };
    await publish(input(code));
    expect(store.records.get('experiments/EID').batchConfig).toEqual({ useIndexedDB, batchSize: 3, resumeTimeoutMinutes: 45 });
  }
  expect(files.size).toBe(4);
  expect(files.get('index.html')).toBe(input('C').htmlContent);
  expect(String(files.get('img/a.bin'))).toBe('C');
  expect([...store.records.keys()]).toEqual(['experiments/EID']);
  expect(Object.keys(store.records.get('experiments/EID').publishedConfiguration).sort()).toEqual(['exportDestination', 'storageProvider', 'validation']);
});

test('the media uploader has only the root layout even if a caller supplies an obsolete extra argument', async () => {
  await uploadMediaFiles('test-token', 'lab', 'study', input().mediaFiles, 'publications/obsolete/');
  expect([...files.keys()].sort()).toEqual(['aud/aud.bin', 'img/a.bin', 'vid/vid.bin']);
  expect(String(files.get('img/a.bin'))).toBe('A');
});

test('publishing stores only the current configuration contract, without passing arbitrary publication fields through', async () => {
  const request = input();
  store.records.get('experiments/EID').publishedConfiguration = { ...createDefaultPublicSettings(), unused: 'removed' };
  await publish(request);
  expect(store.records.get('experiments/EID').publishedConfiguration).toEqual({
    storageProvider: 'googledrive', exportDestination: { provider: 'googledrive', owner: 'owner', folder: 'original' },
    validation: { useValidation: true, allowCSV: true, allowJSON: true, requiredFields: ['trial_type'] } });
  expect([...store.records.keys()]).toEqual(['experiments/EID']);
});

test('a resource upload failure preserves the confirmed configuration and does not replace index.html', async () => {
  await publish(input());
  const previous = structuredClone(store.records.get('experiments/EID').publishedConfiguration), entry = files.get('index.html');
  upload.mockResolvedValueOnce({ success: false, errorText: 'unavailable' });
  await expect(publish(input('B'))).rejects.toThrow();
  expect(files.get('index.html')).toBe(entry);
  expect(store.records.get('experiments/EID').publishedConfiguration).toEqual(previous);
  expect(store.records.get('experiments/EID').publicationLeaseUntil).toBe(0);
});

test('an HTML upload failure cannot confirm new settings', async () => {
  await publish(input());
  const previous = structuredClone(store.records.get('experiments/EID').publishedConfiguration), entry = files.get('index.html');
  upload.mockImplementation(async (_token, _owner, _repo, filePath, content) => {
    if (filePath === 'index.html') return { success: false, errorText: 'unavailable' };
    files.set(filePath, content); return { success: true };
  });
  await expect(publish(input('B'))).rejects.toThrow();
  expect(files.get('index.html')).toBe(entry);
  expect(store.records.get('experiments/EID').publishedConfiguration).toEqual(previous);
});

test.each(['', '../EID', null])('rejects invalid experiment identity %s before uploading', async experimentID => {
  await expect(publish({ ...input(), experimentID })).rejects.toMatchObject({ status: 400 });
  expect(upload).not.toHaveBeenCalled();
});

test('rejects a traversal in a media filename before uploading', async () => {
  await expect(publish({ ...input(), mediaFiles: [{ type: 'img', filename: '../outside.png', content: 'QQ==' }] })).rejects.toMatchObject({ status: 400 });
  expect(upload).not.toHaveBeenCalled();
});

test('concurrent publication cannot replace the entry or settings owned by another publisher', async () => {
  let release, entered;
  const blocked = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; });
  upload.mockImplementationOnce(async () => { entered(); await blocked; return { success: true }; });
  const first = publish(input('A')); await started;
  try { await expect(publish(input('B'))).rejects.toMatchObject({ status: 409 }); }
  finally { release(); }
  await first;
  expect(store.records.get('experiments/EID').batchConfig).toEqual(createDefaultPublicSettings().batchConfig);
  expect(files.get('index.html')).toBe(input().htmlContent);
});

test.each([true, false])('saving during upload survives publication success=%s', async success => {
  await publish(input());
  const previous = structuredClone(store.records.get('experiments/EID').publishedConfiguration);
  const saved = { batchConfig: { useIndexedDB: false, batchSize: 9, resumeTimeoutMinutes: 60 },
    recruitmentConfig: { platform: 'mturk', prolificCompletionCode: '' },
    captchaConfig: { enabled: true, provider: 'recaptcha', siteKey: 'saved-during-upload' } };
  upload.mockImplementation(async (_token, _owner, _repo, filePath, content) => {
    Object.assign(store.records.get('experiments/EID'), structuredClone(saved));
    if (filePath === 'index.html' && !success) return { success: false };
    files.set(filePath, content); return { success: true };
  });
  const pending = publish(input('B'));
  if (success) await pending; else await expect(pending).rejects.toThrow();
  expect(store.records.get('experiments/EID')).toMatchObject(saved);
  expect(store.records.get('experiments/EID').publishedConfiguration).toEqual(previous);
});
