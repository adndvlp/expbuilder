import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from '../../client/node_modules/esbuild/lib/main.js';
import { store } from '../mock-providers/store.mjs';

export async function mountStorageResults({ fixture, origin, db, root, auth, extend }) {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
  assert.match(authHost, /^127\.0\.0\.1:\d+$/);
  const email = 'owner@example.test', password = 'demo-password';
  await auth.createUser({ uid: 'owner', email, password }).catch(error => {
    if (error.code !== 'auth/uid-already-exists') throw error;
  });
  const signIn = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.ok(signIn.ok, 'Could not sign in to the Auth emulator');
  const { idToken: token } = await signIn.json();
  assert.ok(token);
  const { publishExperiment } = await import('../functions/experiment/publish/index.js');
  const { apiDeleteExperiment } = await import('../functions/experiment/api/delete.js');
  const { uploadParticipantFile } = await import('../functions/experiment/participant-files/api/upload.js');
  fixture.post('/publishExperiment', publishExperiment);
  fixture.post('/apiDeleteExperiment', apiDeleteExperiment);
  fixture.post('/uploadParticipantFile', uploadParticipantFile);
  fixture.get('/api/session-results/:id', (_req, res) => res.json({ sessions: [] }));
  store.github.users.set('token', { login: 'lab', id: 1 });
  await db.collection('users').doc('owner').update({ githubTokens: { access_token: 'token' } });
  await extend?.({ fixture, origin, db, root, token, publishExperiment });

  const clientDir = path.join(root, 'client');
  const firestorePort = Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]);
  const config = {
    firebase: `
      import { initializeApp } from 'firebase/app';
      import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
      const app = initializeApp({ apiKey: 'demo', projectId: 'demo-public-persistence' });
      const db = getFirestore(app);
      connectFirestoreEmulator(db, '127.0.0.1', ${firestorePort}, { mockUserToken: ${JSON.stringify(token)} });
      export const getFirebaseDb = async () => db;
      export const getFirebaseAuth = async () => ({
        app,
        authStateReady: async () => {},
        currentUser: { getIdToken: async () => ${JSON.stringify(token)} },
      });
    `,
    apiBaseUrl: 'export const getApiBaseUrl = () => location.origin;',
    oauthConfig: 'export const buildFunctionsBaseUrl = () => location.origin;',
    useExperimentID: "export const useExperimentID = () => new URLSearchParams(location.search).get('experimentID');",
    'socket.io-client': 'export const io = () => ({ on() {}, disconnect() {} });',
  };
  const bundle = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import ResultsList from './src/pages/ExperimentBuilder/components/ResultsList';
        createRoot(document.getElementById('root')).render(<ResultsList activeTab="online" />);
      `,
      resolveDir: clientDir,
      loader: 'jsx',
    },
    bundle: true,
    jsx: 'automatic',
    conditions: ['development'],
    define: { 'import.meta.env.DEV': 'true', 'import.meta.env.VITE_DATA_API_URL': JSON.stringify(origin + '/apiData') },
    write: false,
    plugins: [{
      name: 'isolated-results-environment',
      setup(build) {
        build.onResolve({ filter: /\/lib\/(firebase|apiBaseUrl|oauthConfig)$|\/hooks\/useExperimentID$|^socket\.io-client$/ }, args => ({
          path: path.basename(args.path),
          namespace: 'storage-results',
        }));
        build.onLoad({ filter: /.*/, namespace: 'storage-results' }, args => ({
          contents: config[args.path],
          resolveDir: clientDir,
        }));
      },
    }],
  });
  fixture.get('/results', (_req, res) => res.type('html').send('<!doctype html><div id="root"></div><script src="/results.js"></script>'));
  fixture.get('/results.js', (_req, res) => res.type('js').send(bundle.outputFiles[0].text));

  return {
    owner: { email, password },
    async deleteSession(experimentID, sessionId, idToken = token) {
      const response = await fetch(origin + '/apiData', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(idToken && { Authorization: 'Bearer ' + idToken }) },
        body: JSON.stringify({ action: 'delete', experimentID, sessionId }),
      });
      return { status: response.status, body: await response.json() };
    },
    async deleteExperiment(experimentID) {
      const response = await fetch(origin + '/apiDeleteExperiment', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ experimentID, intent: 'deletePublishedExperiment' }),
      });
      return { status: response.status, body: await response.json() };
    },
    async publish(publication) {
      const response = await fetch(origin + '/publishExperiment', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(publication),
      });
      const responseBody = await response.json();
      assert.ok(response.ok && responseBody.success, JSON.stringify(responseBody));
      assert.equal(new URL(responseBody.pagesUrl).origin, origin);
      return responseBody.pagesUrl;
    },
  };
}
