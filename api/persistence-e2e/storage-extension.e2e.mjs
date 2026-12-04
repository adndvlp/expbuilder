import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { test } from 'node:test';
import { exportHash } from '../functions/experiment/sessions/export/contract.js';
import { startHarness } from './harness.mjs';
import { answer, participant } from './settings-helpers.mjs';
import { configureSimulatedStorage, createSimulatedStorageService, simulatedIntegration } from './simulated-storage.mjs';
import { mountStorageExtensionUi } from './storage-extension-ui.mjs';

test('registered storage extension connects, publishes and serves verified Results', { timeout: 90000 }, async t => {
  register('./storage-extension-loader.mjs', import.meta.url);
  const provider = simulatedIntegration.id;
  const remote = createSimulatedStorageService();
  let storageUrl, ui;
  const h = await startHarness({
    storageResults: true,
    async mountStorageExtension(context) {
      storageUrl = await context.listen(remote.handle);
      configureSimulatedStorage(storageUrl, context.origin);
      ui = await mountStorageExtensionUi(context);
    },
  });
  t.after(() => h.close());
  const editor = await h.browser.newContext();
  t.after(() => editor.close());
  editor.setDefaultTimeout(15000);
  await editor.route('https://**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(simulatedIntegration.authorizationUrl).origin) return route.abort();
    return route.fulfill({ status: 302, headers: { Location: storageUrl + url.pathname + url.search } });
  });
  const page = await editor.newPage();
  const experimentID = 'storage-extension-study';
  assert.equal((await fetch(h.origin + '/getStorageProviders')).status, 401);
  await page.goto(`${h.origin}/extension-ui?experimentID=${experimentID}`);

  const connection = page.locator('.token-item').filter({ hasText: simulatedIntegration.name });
  const connect = async () => {
    await connection.getByText('Not connected').waitFor();
    const opened = editor.waitForEvent('page');
    await connection.getByRole('button', { name: 'Connect', exact: true }).click();
    const oauth = await opened;
    await oauth.waitForURL(url => url.origin === h.origin && url.pathname === '/storageOAuthCallback');
    assert.deepEqual(JSON.parse(await oauth.locator('body').innerText()), { success: true });
    await oauth.close();
    await page.reload();
    await connection.getByRole('button', { name: 'Disconnect', exact: true }).waitFor();
  };
  const credentialPath = `users/owner/storage_credentials/${provider}`;
  await connect();
  await connection.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await connection.getByText('Not connected').waitFor();
  assert.equal((await h.db.doc(credentialPath).get()).exists, false);
  await connect();

  const authorization = { Authorization: `Bearer ${ui.token}` };
  const catalog = await fetch(h.origin + '/getStorageProviders', { headers: authorization }).then(response => response.json());
  const simulated = catalog.providers.find(entry => entry.id === provider);
  assert.equal(simulated.connected && simulated.configured && simulated.publishable, true);
  assert.ok(catalog.providers.some(entry => entry.id === 'osf' && entry.connected));
  assert.doesNotMatch(JSON.stringify(catalog), /demo-storage-access|demo-storage-secret/);
  assert.ok((await h.db.doc(credentialPath).get()).data().access_token);
  const privateRead = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-public-persistence/databases/(default)/documents/${credentialPath}`,
    { headers: authorization });
  assert.equal(privateRead.status, 403);

  const study = await h.study({
    id: experimentID, provider, count: 1, auto: false,
    async publish(publication) {
      ui.setPublication(publication);
      await page.getByRole('button', { name: 'Publish to GitHub Pages' }).click();
      await page.getByRole('button', { name: simulatedIntegration.name, exact: true }).click();
      await page.getByRole('button', { name: 'Confirm', exact: true }).click();
      const link = page.getByRole('link', { name: 'Open published experiment' });
      await link.waitFor();
      return link.getAttribute('href');
    },
  });
  const experiment = h.db.collection('experiments').doc(study.id);
  const destination = (await experiment.get()).data().publishedConfiguration.exportDestination;
  assert.deepEqual(destination, { provider, owner: 'owner', folder: `/ExpBuilder/${experimentID}` });
  assert.ok(remote.folders.has(destination.folder));

  const run = await participant(h, study);
  t.after(() => run.context.close());
  await run.page.locator('#answer').waitFor();
  const attachment = { name: 'attachment.txt', content: 'simulated attachment bytes' };
  const uploaded = await run.page.evaluate(async ({ experimentID, sessionId, attachment }) => {
    const response = await fetch(window.JSPSYCH_FILE_UPLOAD_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ experimentID, sessionId, files: [{
        name: attachment.name, type: 'text/plain', size: attachment.content.length,
        data: 'data:text/plain;base64,' + btoa(attachment.content),
      }] }),
    });
    return { status: response.status, body: await response.json() };
  }, { experimentID: study.id, sessionId: run.sid, attachment });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  const fileUrl = uploaded.body.fileUrl;
  assert.equal(await fetch(fileUrl).then(response => response.text()), attachment.content);

  remote.loseNextCsvResponse();
  await answer(run.page, 1, true);
  await h.wait(async () => (await h.session(study.id, run.sid))?.exportStatus === 'reconciling', 'The first CSV response should be lost');
  h.advance(31000);
  await h.wait(async () => (await h.session(study.id, run.sid))?.exportStatus === 'confirmed', 'The saved CSV should reconcile');
  const session = await h.session(study.id, run.sid);
  const filename = `${study.id}_${run.sid}.csv`;
  assert.deepEqual(session.exportDestination, { ...destination, name: filename });
  assert.equal(session.exportReceipt.resource.provider, provider);
  const csv = remote.files.get(session.exportReceipt.resource.id).content.toString();
  assert.equal(session.exportReceipt.csvHash, exportHash(csv));
  assert.match(csv, /answer 1/);
  assert.equal(remote.csvWrites, 1, 'Reconciliation should verify the original write');

  await h.study({ id: study.id, provider: 'dropbox', auto: false, count: 1 });
  assert.equal((await experiment.get()).data().publishedConfiguration.exportDestination.provider, 'dropbox');
  const results = await editor.newPage();
  await results.goto(`${h.origin}/results?experimentID=${study.id}`);
  const row = results.getByRole('row').filter({ hasText: run.sid });
  await row.getByRole('button', { name: 'Files', exact: true }).click();
  const file = row.getByRole('link', { name: attachment.name, exact: true });
  assert.equal(await file.getAttribute('href'), fileUrl);
  const downloaded = results.waitForEvent('download');
  await row.getByRole('button', { name: 'Download', exact: true }).click();
  const download = await downloaded;
  assert.equal(download.suggestedFilename(), filename);
  assert.equal(await readFile(await download.path(), 'utf8'), csv);
});
