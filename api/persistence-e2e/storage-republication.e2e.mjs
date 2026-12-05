import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { store } from '../mock-providers/store.mjs';
import { startHarness } from './harness.mjs';
import { disconnect, participant, resume } from './settings-helpers.mjs';

const typed = value => ({ source: 'typed', value });

async function upload(page, trial, name) {
  await page.getByRole('button', { name: trial, exact: true }).waitFor();
  const body = `Answer for ${name}`;
  const response = page.waitForResponse(result => result.url().endsWith('/uploadParticipantFile'));
  await page.locator('input[type=file]').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(body),
  });
  const saved = await response;
  const data = await saved.json();
  assert.ok(saved.ok() && data.fileUrl, JSON.stringify(data));
  return { name, body, url: data.fileUrl };
}

async function checkDownload(download, expected) {
  assert.equal(download.suggestedFilename(), expected.filename);
  assert.equal(await readFile(await download.path(), 'utf8'), expected.csv);
}

test('republication and Dashboard deletion preserve CSVs and attachments in Dropbox and Drive', async t => {
  const h = await startHarness({ storageResults: true });
  t.after(() => h.close());
  const editor = await h.authoring();
  const author = editor.create();
  const name = 'Storage republication';
  await author.createExperiment(name);
  await author.createTrial('first');
  await author.createTrial('second');
  for (const [alias, next] of [['first', 'second'], ['second', null]]) {
    await author.configureButtonTrial(alias, {
      plugin: 'plugin-dynamic',
      branches: next ? [author.id(next)] : [],
      defaultNextTrialId: next ? author.id(next) : null,
      columnMapping: {
        components: typed([]),
        response_components: typed([{
          type: 'FileUploadResponseComponent',
          name: typed('attachment'),
          button_label: typed(`Upload ${alias}`),
          coordinates: typed({ x: 0, y: 0 }),
        }]),
        require_response: typed(true),
        response_ends_trial: typed(true),
      },
    });
  }

  const study = await editor.publish(author, { provider: 'dropbox' });
  const old = await participant(h, study);
  const oldFiles = [await upload(old.page, 'Upload first', 'dropbox-before.txt')];
  const initialDestination = (await h.session(study.id, old.sid)).exportDestination;
  assert.equal(initialDestination.provider, 'dropbox');
  await old.page.getByRole('button', { name: 'Upload second' }).waitFor();
  await disconnect(h, study, old);

  const republished = await editor.publish(author, { provider: 'googledrive' });
  assert.equal(republished.url, study.url);
  await resume(republished, old, 'button:has-text("Upload second")');
  oldFiles.push(await upload(old.page, 'Upload second', 'dropbox-after.txt'));
  await old.page.getByText('Experiment complete. Thank you!').waitFor();

  const fresh = await participant(h, republished);
  assert.notEqual(fresh.sid, old.sid);
  const newFiles = [
    await upload(fresh.page, 'Upload first', 'drive-first.txt'),
    await upload(fresh.page, 'Upload second', 'drive-second.txt'),
  ];
  await fresh.page.getByText('Experiment complete. Thank you!').waitFor();

  const dropbox = await h.result(study.id, old.sid);
  const drive = await h.result(study.id, fresh.sid);
  assert.deepEqual(dropbox.session.exportDestination, initialDestination);
  assert.equal(drive.session.exportDestination.provider, 'googledrive');
  const experimentRef = h.db.collection('experiments').doc(study.id);
  const { name: driveCsvName, ...destination } = drive.session.exportDestination;
  assert.equal(driveCsvName, `${study.id}_${fresh.sid}.csv`);
  assert.deepEqual((await experimentRef.get()).data().publishedConfiguration.exportDestination, destination);
  const oldMetadata = await experimentRef.collection('session_metadata').doc(old.sid).get();
  assert.ok(!oldMetadata.data().fileUrl, 'Dropbox row must work without a CSV link');

  const results = await fresh.context.newPage();
  const pageErrors = [];
  results.on('pageerror', error => pageErrors.push(error.message));
  await results.goto(`${h.origin}/results?experimentID=${study.id}`);
  const expected = new Map();
  for (const [run, result, attachments] of [[old, dropbox, oldFiles], [fresh, drive, newFiles]]) {
    const { session } = result;
    const { folder, provider } = session.exportDestination;
    assert.equal(session.exportStatus, 'confirmed');
    assert.equal(result.providerFiles, 1);
    assert.equal(result.pending, 0);
    assert.deepEqual(result.rows.map(row => row.attachment_file_url), attachments.map(file => file.url));
    const row = results.getByRole('row').filter({ hasText: run.sid });
    await row.getByRole('button', { name: 'Files', exact: true }).click();
    for (const file of attachments) {
      const link = row.getByRole('link', { name: file.name, exact: true });
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), file.url);
      if (provider === 'dropbox') {
        const key = [...store.dropbox.files.keys()].find(key =>
          key.startsWith(`${folder}/participant-files/`) && key.endsWith(file.name));
        assert.equal(store.dropbox.files.get(key)?.toString(), file.body);
        assert.equal(store.dropbox.sharedLinks.get(key.toLowerCase()), file.url);
      } else {
        const files = [...store.drive.files.values()];
        const attachmentsFolder = files.find(entry => entry.name === 'participant-files' && entry.parents?.includes(folder));
        assert.ok(attachmentsFolder);
        const saved = files.find(entry => entry.name.endsWith(file.name) && entry.parents?.includes(attachmentsFolder.id));
        assert.equal(saved?.content.toString(), file.body);
        assert.equal(saved.webViewLink, file.url);
      }
    }
    const filename = `${study.id}_${run.sid}.csv`;
    expected.set(filename, { filename, csv: result.csv });
    const download = results.waitForEvent('download');
    await row.getByRole('button', { name: 'Download', exact: true }).click();
    await checkDownload(await download, expected.get(filename));
  }

  await results.getByRole('button', { name: 'Select sessions' }).click();
  try {
    await results.locator('thead input[type=checkbox]').press('Space', { timeout: 5000 });
  } catch (error) {
    throw new Error(`Could not select the two sessions. ${pageErrors.join(' ')} ${await results.locator('body').innerText()}`, { cause: error });
  }
  const downloads = [];
  results.on('download', download => downloads.push(download));
  await results.getByRole('button', { name: 'Download (2)', exact: true }).click();
  await h.wait(() => downloads.length === 2, 'Both selected CSVs should download');
  assert.deepEqual(downloads.map(download => download.suggestedFilename()).sort(), [...expected.keys()].sort());
  for (const download of downloads) await checkDownload(download, expected.get(download.suggestedFilename()));

  const before = structuredClone({ dropbox: store.dropbox, drive: store.drive });
  const dashboard = await editor.dashboard();
  const checkLocalCopy = await dashboard.seedLocalCopy(study.id, name, republished.url);
  const investigator = await dashboard.open(h.browser, study.id, name);
  t.after(() => investigator.close());
  const removed = await investigator.remove();
  assert.equal(removed.status(), 200, await removed.text());
  await investigator.row.waitFor({ state: 'detached' });
  await checkLocalCopy(false);
  assert.equal((await experimentRef.get()).exists, false);
  assert.equal((await fetch(study.url)).status, 404);
  assert.deepEqual(structuredClone({ dropbox: store.dropbox, drive: store.drive }), before);
});
