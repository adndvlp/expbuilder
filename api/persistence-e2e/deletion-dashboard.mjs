import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from '../../client/node_modules/esbuild/lib/main.js';

const dashboardPath = '/dashboard';

export async function mountDeletionDashboard({ app, apiBaseUrl, root, firebaseUrl, owner }) {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
  assert.match(authHost, /^127\.0\.0\.1:\d+$/);
  assert.match(firebaseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
  process.env.FIREBASE_URL = firebaseUrl;
  const { userDataRoot } = await import('../../server/utils/db.js');
  const { experimentsHtmlDir, trialsPreviewsHtmlDir } = await import('../../server/routes/experiments/paths.js');
  const { withDbMutation, withDbRead } = await import('../../server/modules/session-persistence/dbQueue.js');
  const { default: deletion } = await import('../../server/routes/experiments/delete.js');
  app.use(deletion);

  const clientDir = path.join(root, 'client');
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { BrowserRouter } from 'react-router';
        import { connectAuthEmulator, signInAnonymously, signInWithEmailAndPassword } from 'firebase/auth';
        import { getFirebaseAuth } from './src/lib/firebase';
        import Dashboard from './src/pages/Dashboard';

        async function mount() {
          const auth = await getFirebaseAuth();
          connectAuthEmulator(auth, ${JSON.stringify('http://' + authHost)}, { disableWarnings: true });
          const account = new URLSearchParams(location.search).get('account');
          if (account === 'owner') await signInWithEmailAndPassword(auth, ${JSON.stringify(owner.email)}, ${JSON.stringify(owner.password)});
          if (account === 'other') await signInAnonymously(auth);
          createRoot(document.getElementById('root')).render(<BrowserRouter><Dashboard /></BrowserRouter>);
        }

        mount().catch(error => { document.getElementById('root').textContent = error.message; throw error; });
      `,
      resolveDir: clientDir,
      loader: 'jsx',
    },
    bundle: true,
    jsx: 'automatic',
    outfile: 'dashboard.js',
    write: false,
    define: {
      'import.meta.env': JSON.stringify({
        DEV: false,
        VITE_API_URL: apiBaseUrl,
        VITE_FIREBASE_API_KEY: 'demo',
        VITE_FIREBASE_PROJECT_ID: 'demo-public-persistence',
      }),
    },
  });
  app.get(dashboardPath, (_req, res) => res.type('html').send(
    '<!doctype html><link rel="stylesheet" href="/dashboard.css"><div id="root"></div><script src="/dashboard.js"></script>',
  ));
  for (const file of bundle.outputFiles) {
    const name = path.basename(file.path);
    app.get('/' + name, (_req, res) => res.type(path.extname(name)).send(file.text));
  }

  return {
    async open(browser, id, name, account = 'owner') {
      const context = await browser.newContext();
      try {
        await context.route(/https:\/\//, route => route.abort());
        const page = await context.newPage();
        page.on('dialog', dialog => dialog.accept());
        await page.goto(`${apiBaseUrl}${dashboardPath}?account=${account}`);
        const row = page.locator('.experiment-bar').filter({ hasText: name });
        await row.waitFor();
        return { row, close: () => context.close(), async remove(button = 'Delete') {
          const response = page.waitForResponse(result => result.url() === `${apiBaseUrl}/api/delete-experiment/${id}`
            && result.request().method() === 'DELETE');
          await row.getByRole('button', { name: button, exact: true }).click();
          return response;
        } };
      } catch (error) {
        await context.close();
        throw error;
      }
    },
    async seedLocalCopy(id, name, publication) {
      await withDbMutation(data => {
        const current = data.experiments.find(experiment => experiment.experimentID === id);
        const fields = publication ? { publicationStatus: 'published', publicationBackend: firebaseUrl, pagesUrl: publication }
          : { publicationStatus: 'local' };
        if (current) Object.assign(current, fields);
        else data.experiments.push({ experimentID: id, name, ...fields });
        data.sessionResults.push({ experimentID: id, sessionId: 'local-session' });
        data.participantFiles.push({ experimentID: id, id: 'local-file' });
      });
      const files = [path.join(experimentsHtmlDir, `${id}.html`), path.join(trialsPreviewsHtmlDir, `${id}.html`),
        path.join(userDataRoot, name, 'participant-files', 'local.txt')];
      for (const file of files) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, 'local fixture');
      }
      return async present => {
        const local = await withDbRead(data => [data.experiments, data.sessionResults, data.participantFiles]
          .map(collection => collection.some(entry => entry.experimentID === id)));
        assert.deepEqual(local, [present, present, present]);
        assert.deepEqual(files.map(file => existsSync(file)), [present, present, present]);
      };
    },
  };
}
