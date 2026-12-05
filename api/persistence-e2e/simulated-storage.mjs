import { exportError } from '../functions/experiment/sessions/export/contract.js';
import { readBody, sendJson } from '../mock-providers/http-utils.mjs';

const id = 'simulated-storage';
const clientId = 'demo-storage-client';
const clientSecret = 'demo-storage-secret';
const accessToken = 'demo-storage-access';
export const simulatedIntegration = {
  id, key: 'simulatedStorage', kind: 'storage', name: 'Simulated Storage', envPrefix: 'SIMULATED_STORAGE',
  consoleUrl: 'https://simulated-storage.invalid/console',
  authorizationUrl: 'https://simulated-storage.invalid/authorize',
  scope: 'files.read files.write', authorizationParams: { response_type: 'code' },
};

function origin() {
  const url = process.env.PERSISTENCE_SIMULATED_STORAGE_URL ?? '';
  if (process.env.PERSISTENCE_E2E !== '1' || process.env.GCLOUD_PROJECT !== 'demo-public-persistence'
      || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error('Simulated storage requires the demo harness');
  return url;
}

async function request(path, token, options = {}) {
  return fetch(origin() + path, { ...options, signal: AbortSignal.timeout(5000),
    headers: { ...options.headers, ...(token && { Authorization: `Bearer ${token}` }) } });
}

async function requireSuccess(response) {
  if (!response.ok) throw exportError('Simulated storage request failed', { status: response.status });
  return response;
}

const objectPath = (folder, name) => `/objects/${encodeURIComponent(folder)}/${encodeURIComponent(name)}`;
function createCsvAdapter(destination, token) {
  const resource = { provider: id, id: objectPath(destination.folder, destination.name) };
  const read = async (reference) => {
    const response = await request(reference.id, token);
    if (response.status === 404) return { exists: false, resource: reference };
    return { exists: true, resource: reference, csv: await (await requireSuccess(response)).text(),
      version: response.headers.get('etag') };
  };
  return {
    conditional: true,
    inspect: () => read(resource),
    reserve: async () => resource,
    read,
    async write(reference, csv, base) {
      const headers = base.exists ? { 'If-Match': base.version } : { 'If-None-Match': '*' };
      await requireSuccess(await request(reference.id, token, { method: 'PUT', headers, body: csv }));
      return reference;
    },
  };
}

async function completeOAuth(req, res, { credentials }) {
  const exchange = await request('/token', null, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: req.query.code, clientId: process.env.SIMULATED_STORAGE_CLIENT_ID,
      clientSecret: process.env.SIMULATED_STORAGE_CLIENT_SECRET, state: req.query.state }),
  });
  if (!exchange.ok) return res.status(exchange.status).json({ success: false });
  await credentials.set(await exchange.json());
  return res.status(200).json({ success: true });
}

export const simulatedStorageProvider = {
  id, name: simulatedIntegration.name, aliases: [],
  credentials: {
    oauthCallback: async () => completeOAuth,
    async resolveToken({ userRef }) {
      const stored = (await userRef.collection('storage_credentials').doc(id).get()).data();
      return stored?.access_token
        ? { success: true, access_token: stored.access_token }
        : { success: false, error: 'Simulated account is disconnected' };
    },
  },
  destination: {
    publicationTarget: ({ folderPath, componentName }) => ({ folderPath, componentName }),
    async createFolder(token, folder) {
      const response = await request(`/folders/${encodeURIComponent(folder)}`, token, { method: 'PUT' });
      return response.ok ? { success: true, folder } : { success: false, errorText: 'Could not prepare simulated folder' };
    },
  },
  createCsvAdapter,
  participantFiles: {
    async uploadFile({ token, folder, filename, buffer }) {
      const path = objectPath(folder, `attachments/${filename}`);
      await requireSuccess(await request(path, token, { method: 'PUT', body: buffer }));
      return origin() + path;
    },
  },
};

export function createSimulatedStorageService() {
  const folders = new Set(), files = new Map(), authorizationCodes = new Map();
  let sequence = 0, csvWrites = 0, loseWriteResponse = false;
  return {
    files, folders,
    get csvWrites() { return csvWrites; },
    loseNextCsvResponse() { loseWriteResponse = true; },
    async handle(req, res) {
      const url = new URL(req.url, origin());
      if (req.method === 'GET' && url.pathname === '/authorize') {
        const redirect = new URL(url.searchParams.get('redirect_uri'));
        const state = url.searchParams.get('state');
        if (url.searchParams.get('client_id') !== clientId || !state || redirect.origin !== process.env.PERSISTENCE_SIMULATED_APP_URL
            || redirect.pathname !== '/storageOAuthCallback' || redirect.searchParams.get('provider') !== id) return sendJson(res, 400, {});
        const code = `demo-code-${++sequence}`;
        authorizationCodes.set(code, state);
        redirect.searchParams.set('code', code);
        redirect.searchParams.set('state', state);
        res.writeHead(302, { Location: redirect.toString() });
        return res.end();
      }
      if (req.method === 'POST' && url.pathname === '/token') {
        const claim = JSON.parse((await readBody(req)).toString());
        if (claim.clientId !== clientId || claim.clientSecret !== clientSecret
            || !authorizationCodes.has(claim.code) || authorizationCodes.get(claim.code) !== claim.state) return sendJson(res, 400, {});
        authorizationCodes.delete(claim.code);
        return sendJson(res, 200, { access_token: accessToken });
      }
      const [, kind, encodedFolder, encodedName] = url.pathname.split('/');
      const folder = decodeURIComponent(encodedFolder || ''), name = decodeURIComponent(encodedName || '');
      const attachment = name.startsWith('attachments/');
      if (!(req.method === 'GET' && attachment) && req.headers.authorization !== `Bearer ${accessToken}`) return sendJson(res, 401, {});
      if (kind === 'folders' && req.method === 'PUT') {
        folders.add(folder);
        return sendJson(res, 200, {});
      }
      if (kind !== 'objects' || !folders.has(folder) || !name) return sendJson(res, 404, {});
      const previous = files.get(url.pathname);
      if (req.method === 'GET') {
        if (!previous) return sendJson(res, 404, {});
        res.writeHead(200, { ETag: previous.version, 'Content-Type': 'text/plain' });
        return res.end(previous.content);
      }
      if (req.method !== 'PUT') return sendJson(res, 405, {});
      if (!attachment && (previous
        ? req.headers['if-match'] !== previous.version
        : req.headers['if-none-match'] !== '*')) return sendJson(res, 412, {});
      files.set(url.pathname, { version: `"${++sequence}"`, content: await readBody(req) });
      if (!attachment) {
        csvWrites++;
        if (loseWriteResponse) {
          loseWriteResponse = false;
          return res.destroy();
        }
      }
      return sendJson(res, 200, {});
    },
  };
}

export function configureSimulatedStorage(url, appUrl) {
  process.env.PERSISTENCE_SIMULATED_STORAGE_URL = url;
  if (appUrl) process.env.PERSISTENCE_SIMULATED_APP_URL = appUrl;
  process.env.SIMULATED_STORAGE_CLIENT_ID = clientId;
  process.env.SIMULATED_STORAGE_CLIENT_SECRET = clientSecret;
}
