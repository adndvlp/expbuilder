import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { build } from '../../client/node_modules/esbuild/lib/main.js';
import { simulatedIntegration } from './simulated-storage.mjs';

export async function mountStorageExtensionUi({ fixture, origin, root, token, publishExperiment }) {
  const { getStorageProviders, storageOAuthCallback, disconnectStorageProvider } =
    await import('../functions/oauth/api/storage-connections.js');
  const { createOAuthStateEndpoint } = await import('../functions/oauth/api/state.js');
  fixture.get('/getStorageProviders', getStorageProviders);
  fixture.get('/storageOAuthCallback', storageOAuthCallback);
  fixture.post('/createOAuthStateEndpoint', createOAuthStateEndpoint);
  fixture.post('/disconnectStorageProvider', disconnectStorageProvider);

  const publications = new Map();
  fixture.get('/extension-artifact/:id', (req, res) => {
    const publication = publications.get(req.params.id);
    if (!publication) return res.sendStatus(404);
    return res.type('text').send(publication.htmlContent);
  });
  fixture.post('/api/publish-experiment/:id', (req, res) => {
    const publication = publications.get(req.params.id);
    if (!publication) return res.sendStatus(404);
    const { uid, storage, generatedPublicCode } = req.body;
    req.body = { ...publication, uid, storageProvider: storage, htmlContent: generatedPublicCode };
    return publishExperiment(req, res);
  });

  const clientDir = path.join(root, 'client');
  const manifest = JSON.parse(await readFile(path.join(root, 'api/functions/oauth/integrations.json'), 'utf8'));
  const context = {
    firebase: `export const auth = { currentUser: { uid: 'owner', getIdToken: async () => ${JSON.stringify(token)} } };
      export const db = null;
      export const subscribeToAuth = callback => { callback(auth.currentUser); return () => {}; };`,
    apiBaseUrl: 'export const getApiBaseUrl = () => location.origin;',
    oauthConfig: `export const buildFunctionsBaseUrl = () => location.origin;
      export const getBackendProjectId = async () => 'demo-public-persistence';
      export const getProviderClientId = async () => null;`,
    manifest: `export default ${JSON.stringify([...manifest, simulatedIntegration])};`,
  };
  const bundle = await build({
    stdin: {
      contents: `
        import { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { auth } from './src/lib/firebase';
        import { StorageConnections } from './src/pages/Settings/components/StorageConnections';
        import PublishExperiment from './src/pages/ExperimentBuilder/components/Timeline/PublishExperiment';
        import { StorageSelectModal } from './src/pages/ExperimentBuilder/components/Timeline/StorageSelectModal';
        import { getUserTokens } from './src/pages/ExperimentBuilder/components/Timeline/hooks/useUserTokens';
        function App() {
          const experimentID = new URLSearchParams(location.search).get('experimentID');
          const [availableStorages, setAvailableStorages] = useState([]);
          const [showStorageModal, setShowStorageModal] = useState(false);
          const [lastPagesUrl, setLastPagesUrl] = useState('');
          const [status, setPublishStatus] = useState('');
          const [isPublishing, setIsPublishing] = useState(false);
          const publish = PublishExperiment({ experimentID, setLastPagesUrl, setPublishStatus, getUserTokens,
            setAvailableStorages, setShowStorageModal, setIsPublishing,
            generateExperiment: async () => (await fetch('/extension-artifact/' + experimentID)).text() });
          return <main><h1>Storage connections</h1><StorageConnections user={auth.currentUser} />
            <button disabled={isPublishing} onClick={publish.handlePublishToGitHub}>Publish to GitHub Pages</button>
            <p role="status">{status}</p>
            {lastPagesUrl && <a href={lastPagesUrl}>Open published experiment</a>}
            <StorageSelectModal isOpen={showStorageModal} availableStorages={availableStorages}
              onConfirm={id => publish.publishWithStorage(auth.currentUser.uid, id)}
              onCancel={() => setShowStorageModal(false)} /></main>;
        }
        createRoot(document.getElementById('root')).render(<App />);
      `,
      resolveDir: clientDir,
      loader: 'jsx',
    },
    bundle: true,
    jsx: 'automatic',
    write: false,
    define: { 'import.meta.env': JSON.stringify({ DEV: false }) },
    loader: { '.css': 'empty' },
    plugins: [{
      name: 'storage-extension-environment',
      setup(plugin) {
        plugin.onResolve({ filter: /(?:\/lib\/|^\.\/)(firebase|apiBaseUrl|oauthConfig)$|\/oauth\/integrations\.json$/ }, args => {
          if (/^\.\/[^/]+$/.test(args.path) && args.resolveDir !== path.join(clientDir, 'src/lib')) return;
          return { path: args.path.endsWith('.json') ? 'manifest' : path.basename(args.path), namespace: 'storage-extension' };
        });
        plugin.onLoad({ filter: /.*/, namespace: 'storage-extension' }, args => ({
          contents: context[args.path], resolveDir: clientDir,
        }));
      },
    }],
  });
  fixture.get('/extension-ui', (_req, res) => res.type('html').send('<!doctype html><div id="root"></div><script src="/extension-ui.js"></script>'));
  fixture.get('/extension-ui.js', (_req, res) => res.type('js').send(bundle.outputFiles[0].text));
  return { token, setPublication(publication) { publications.set(publication.experimentID, publication); } };
}
