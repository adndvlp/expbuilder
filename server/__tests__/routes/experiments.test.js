import path from 'path'
import fs from 'fs'
import os from 'os'
import express from 'express'
import request from 'supertest'
import { jest } from '@jest/globals'

const freshApp = async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exp-exps-'))
  process.env.DB_ROOT = tmpDir
  delete process.env.DB_PATH
  jest.resetModules()

  const { db, ensureDbData } = await import('../../utils/db.js')
  db.data = {}
  ensureDbData()
  await db.write()

  const router = (await import('../../routes/experiments.js')).default
  const app = express()
  app.use(express.json({ limit: '10mb' }))
  app.use('/', router)

  return { app, db, tmpDir }
}

afterEach(() => {
  delete process.env.FIREBASE_URL
  delete process.env.GITHUB_FILE_LIMIT_BYTES
  jest.restoreAllMocks()
})

describe('GET /api/load-experiments', () => {
  test('returns empty list', async () => {
    const { app } = await freshApp()
    const res = await request(app).get('/api/load-experiments').expect(200)
    expect(res.body.experiments).toEqual([])
  })

  test('returns experiments sorted by createdAt desc', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push(
      { experimentID: 'E1', name: 'Old', createdAt: '2024-01-01', updatedAt: '2024-01-01' },
      { experimentID: 'E2', name: 'New', createdAt: '2024-06-01', updatedAt: '2024-06-01' },
    )
    await db.write()
    const res = await request(app).get('/api/load-experiments').expect(200)
    expect(res.body.experiments[0].name).toBe('New')
    expect(res.body.experiments[1].name).toBe('Old')
  })
})

describe('GET /api/experiment/:experimentID', () => {
  test('404 when not found', async () => {
    const { app } = await freshApp()
    await request(app).get('/api/experiment/missing').expect(404)
  })

  test('returns experiment', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'TestExp',
      description: 'A test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    await db.write()
    const res = await request(app).get('/api/experiment/E1').expect(200)
    expect(res.body.experiment.name).toBe('TestExp')
    expect(res.body.experiment.description).toBe('A test')
  })
})

describe('POST /api/create-experiment', () => {
  test('400 when name missing', async () => {
    const { app } = await freshApp()
    const res = await request(app)
      .post('/api/create-experiment')
      .send({ description: 'desc' })
      .expect(400)
    expect(res.body.error).toBe('Name required')
  })

  test('creates experiment with generated UUID', async () => {
    const { app, db } = await freshApp()
    const res = await request(app)
      .post('/api/create-experiment')
      .send({ name: 'NewExp', description: 'desc', author: 'author1', uid: 'u1', storage: 'googledrive' })
      .expect(200)
    expect(res.body.success).toBe(true)
    expect(res.body.experiment.experimentID).toBeDefined()
    expect(res.body.experiment.name).toBe('NewExp')
    await db.read()
    expect(db.data.experiments).toHaveLength(1)
  })
})

describe('DELETE /api/delete-experiment/:experimentID', () => {
  const firebaseUrl = 'https://firebase.example.com'
  const deletePublished = (app) => request(app)
    .delete('/api/delete-experiment/E1')
    .set('Authorization', 'Bearer firebase-id-token')

  const confirmed = { success: true, experimentID: 'E1', repoDeleted: true, rtdbCleared: true, folderDeleted: false }

  async function publishedApp() {
    process.env.FIREBASE_URL = firebaseUrl
    const setup = await freshApp()
    const { db, tmpDir } = setup
    db.data.experiments.push({ experimentID: 'E1', name: 'Published', pagesUrl: 'https://pages.example.com/study' })
    db.data.sessionResults.push({ experimentID: 'E1', sessionId: 's1' })
    const files = [
      path.join(tmpDir, 'experiments_html', 'E1.html'),
      path.join(tmpDir, 'trials_previews_html', 'E1.html'),
      path.join(tmpDir, 'Published', 'img', 'stimulus.png'),
      path.join(tmpDir, 'Published', 'participant-files', 'response.txt'),
    ]
    for (const file of files) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, 'data')
    }
    await db.write()
    return { ...setup, files }
  }

  test('handles non-existent experiment gracefully', async () => {
    const { app } = await freshApp()
    const res = await request(app)
      .delete('/api/delete-experiment/E1')
      .send({})
      .expect(200)
    expect(res.body.success).toBe(true)
  })

  test('deletes experiment and related data', async () => {
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'Exp1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    db.data.trials.push({ entryItemId: null, experimentID: 'E1', trials: [], loops: [], timeline: [] })
    db.data.configs.push({ experimentID: 'E1', data: {}, isDevMode: false })
    db.data.sessionResults.push({ experimentID: 'E1', sessionId: 's1', createdAt: new Date().toISOString(), data: [], state: 'completed', lastUpdate: new Date().toISOString(), metadata: {} })
    db.data.participantFiles.push({ id: 'pf1', experimentID: 'E1', filename: 'f.txt' })
    db.data.sessionCounters.E1 = 7
    db.data.mutationReceipts = [
      { operation: 'create-loop-branch', idempotencyKey: 'k1', experimentId: 'E1', payload: '{}', response: {}, createdAt: new Date().toISOString() },
      { operation: 'create-loop-branch', idempotencyKey: 'k2', payload: JSON.stringify({ experimentId: 'E1' }), response: {}, createdAt: new Date().toISOString() },
      { operation: 'create-loop-branch', idempotencyKey: 'k3', experimentId: 'E2', payload: JSON.stringify({ experimentId: 'E2' }), response: {}, createdAt: new Date().toISOString() },
      { operation: 'create-loop-branch', idempotencyKey: 'k4', payload: 'not-json', response: {}, createdAt: new Date().toISOString() },
    ]
    // Create upload directory
    fs.mkdirSync(path.join(tmpDir, 'Exp1', 'img'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'Exp1', 'img', 'photo.jpg'), 'data')
    await db.write()

    const res = await request(app)
      .delete('/api/delete-experiment/E1')
      .send({})
      .expect(200)
    expect(res.body.success).toBe(true)
    await db.read()
    expect(db.data.experiments).toHaveLength(0)
    expect(db.data.trials).toHaveLength(0)
    expect(db.data.configs).toHaveLength(0)
    expect(db.data.sessionResults).toHaveLength(0)
    expect(db.data.participantFiles).toHaveLength(0)
    expect(db.data.sessionCounters.E1).toBeUndefined()
    expect(db.data.mutationReceipts.map((receipt) => receipt.idempotencyKey)).toEqual(['k3', 'k4'])
    expect(fs.existsSync(path.join(tmpDir, 'Exp1'))).toBe(false)
  })

  test('forwards the token and retains the local copy while Firebase waits', async () => {
    const { app, db, files } = await publishedApp()
    const pending = { success: false, pending: true, experimentID: 'E1', code: 'EXPORT_PENDING', message: 'Waiting for exports' }
    const firebase = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json(pending, { status: 202 }))
      .mockResolvedValueOnce(Response.json(confirmed))

    const first = await deletePublished(app).send({ uid: 'ignored', repoName: 'ignored' }).expect(202)
    expect(first.body).toMatchObject({ pending: true, code: pending.code, message: pending.message })
    const endpoint = `${firebaseUrl}/apiDeleteExperiment`
    expect(firebase).toHaveBeenNthCalledWith(1, endpoint, expect.objectContaining({
      method: 'POST',
      headers: { Authorization: 'Bearer firebase-id-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishedExperiment: { experimentID: 'E1' }, intent: 'deletePublishedExperiment' }),
    }))
    await db.read()
    expect(db.data.experiments[0]).toMatchObject({ deletionPending: true, publicationBackend: firebaseUrl })
    expect(db.data.sessionResults).toHaveLength(1)
    expect(files.every(file => fs.existsSync(file))).toBe(true)

    await deletePublished(app).expect(200, { success: true })
    await db.read()
    expect(db.data.experiments).toHaveLength(0)
    expect(db.data.sessionResults).toHaveLength(0)
    expect(files.some(file => fs.existsSync(file))).toBe(false)
    await deletePublished(app).expect(200, { success: true })
    expect(firebase).toHaveBeenCalledTimes(2)
  })

  test('omits the required top-level identity so a legacy backend cannot delete provider files', async () => {
    const { app, db, files } = await publishedApp()
    const firebase = jest.spyOn(global, 'fetch').mockImplementationOnce(async (_endpoint, options) => {
      expect(JSON.parse(options.body).experimentID).toBeUndefined()
      return Response.json({ success: false, message: 'Missing required parameter: experimentID' }, { status: 400 })
    })
    const result = await deletePublished(app).expect(503)
    expect(result.body.code).toBe('DELETION_CONTRACT_UNAVAILABLE')
    expect(firebase).toHaveBeenCalledTimes(1)
    expect(db.data.experiments[0].deletionPending).toBeUndefined()
    expect(files.every(file => fs.existsSync(file))).toBe(true)
  })

  test.each([
    [401, 'TOKEN_INVALID', 'Sign in again', false],
    [403, 'EXPERIMENT_OWNER_REQUIRED', 'Owner required', false],
    [404, 'EXPERIMENT_NOT_FOUND', 'Experiment not found', false],
    [409, 'PUBLICATION_IN_PROGRESS', 'Publication in progress', true],
    [424, 'GITHUB_RECONNECT_REQUIRED', 'Reconnect GitHub', true],
  ])('preserves a published experiment after Firebase responds %s', async (status, code, message, shouldMarkPending) => {
    const { app, db, files } = await publishedApp()
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ success: false, code, message }, { status }))
    const response = await deletePublished(app).expect(status)
    expect(response.body).toMatchObject({ success: false, code: status === 404 ? 'PUBLICATION_NOT_VERIFIED' : code })
    if (status !== 404) expect(response.body.message).toBe(message)
    await db.read()
    expect(Boolean(db.data.experiments[0].deletionPending)).toBe(shouldMarkPending)
    expect(db.data.sessionResults).toHaveLength(1)
    expect(files.every(file => fs.existsSync(file))).toBe(true)
  })

  test('retains files after a lost response and an incomplete success', async () => {
    const { app, db, files } = await publishedApp()
    jest.spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(Response.json({ ...confirmed, repoDeleted: false }))
    await deletePublished(app).expect(503)
    await deletePublished(app).expect(503)
    await db.read()
    expect(db.data.experiments[0].deletionPending).toBe(true)
    expect(files.every(file => fs.existsSync(file))).toBe(true)
  })

  test('requires authentication and the original backend for a known publication', async () => {
    const { app, db, files } = await publishedApp()
    const firebase = jest.spyOn(global, 'fetch')
    await request(app).delete('/api/delete-experiment/E1').send({ uid: 'ignored' }).expect(401)
    db.data.experiments[0].publicationBackend = 'https://original.example.com'
    await db.write()
    await deletePublished(app).expect(503)
    expect(firebase).not.toHaveBeenCalled()
    expect(files.every(file => fs.existsSync(file))).toBe(true)
  })

  test('allows an authenticated Firebase not-found response to establish a legacy local copy', async () => {
    process.env.FIREBASE_URL = firebaseUrl
    const { app, db } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'Legacy', storage: 'googledrive' })
    await db.write()
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ code: 'EXPERIMENT_NOT_FOUND' }, { status: 404 }))
    await deletePublished(app).expect(200, { success: true })
    await db.read()
    expect(db.data.experiments).toHaveLength(0)
  })

  test('deletes a newly created local experiment with a storage preference while Firebase is configured', async () => {
    process.env.FIREBASE_URL = firebaseUrl
    const { app, db } = await freshApp()
    const firebase = jest.spyOn(global, 'fetch')
    const created = await request(app).post('/api/create-experiment').send({ name: 'Local', storage: 'dropbox' }).expect(200)
    await request(app).delete(`/api/delete-experiment/${created.body.experiment.experimentID}`).expect(200)
    expect(firebase).not.toHaveBeenCalled()
    await db.read()
    expect(db.data.experiments).toHaveLength(0)
  })

  test('retries the local cleanup after Firebase succeeds and LowDB fails to write', async () => {
    const { app, db } = await publishedApp()
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json(confirmed))
      .mockResolvedValueOnce(Response.json(confirmed))
    const write = db.write.bind(db)
    jest.spyOn(db, 'write').mockImplementationOnce(write).mockRejectedValueOnce(new Error('Disk write failed'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    await deletePublished(app).expect(503)
    await db.read()
    expect(db.data.experiments[0].deletionPending).toBe(true)
    expect(db.data.sessionResults).toHaveLength(1)
    await deletePublished(app).expect(200)
    await db.read()
    expect(db.data.experiments).toHaveLength(0)
  })
})

describe('uploaded media passthrough middleware', () => {
  test('serves media only from the experiment identified in the URL', async () => {
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push(
      { experimentID: 'E1', name: 'Folder Exp', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { experimentID: 'E2', name: 'Other Exp', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    )
    await db.write()
    fs.mkdirSync(path.join(tmpDir, 'experiments_html', 'img'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'experiments_html', 'img', 'ignored.png'), 'ignored')
    fs.mkdirSync(path.join(tmpDir, 'Folder Exp', 'img'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'Folder Exp', 'img', 'hello world.png'), 'image-data')
    fs.mkdirSync(path.join(tmpDir, 'Other Exp', 'img'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'Other Exp', 'img', 'hello world.png'), 'other-data')

    const res = await request(app).get('/E1/img/hello%20world.png').expect(200)
    expect(res.body.toString()).toBe('image-data')
    const other = await request(app).get('/E2/img/hello%20world.png').expect(200)
    expect(other.body.toString()).toBe('other-data')
    await request(app).get('/img/hello%20world.png').expect(404)
  })

  test('falls through when media file is absent', async () => {
    const { app } = await freshApp()
    await request(app).get('/E1/img/missing.png').expect(404)
  })
})

describe('GET /api/appearance-settings/:experimentID', () => {
  test('404 when experiment not found', async () => {
    const { app } = await freshApp()
    await request(app).get('/api/appearance-settings/E1').expect(404)
  })

  test('returns default settings when none set', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'Exp1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()
    const res = await request(app).get('/api/appearance-settings/E1').expect(200)
    expect(res.body.success).toBe(true)
    expect(res.body.settings.backgroundColor).toBe('#ffffff')
    expect(res.body.settings.fullScreen).toBe(true)
    expect(res.body.settings.progressBar).toBe(false)
  })

  test('returns saved settings', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'Exp1',
      appearanceSettings: { backgroundColor: '#000000', fullScreen: false, progressBar: true },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    await db.write()
    const res = await request(app).get('/api/appearance-settings/E1').expect(200)
    expect(res.body.settings.backgroundColor).toBe('#000000')
    expect(res.body.settings.fullScreen).toBe(false)
    expect(res.body.settings.progressBar).toBe(true)
  })
})

describe('PUT /api/appearance-settings/:experimentID', () => {
  test('404 when experiment not found', async () => {
    const { app } = await freshApp()
    await request(app)
      .put('/api/appearance-settings/E1')
      .send({ backgroundColor: '#ccc' })
      .expect(404)
  })

  test('saves appearance settings', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'Exp1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()
    const res = await request(app)
      .put('/api/appearance-settings/E1')
      .send({ backgroundColor: '#123456', fullScreen: false, progressBar: true })
      .expect(200)
    expect(res.body.settings.backgroundColor).toBe('#123456')
    expect(res.body.settings.fullScreen).toBe(false)
    expect(res.body.settings.progressBar).toBe(true)
  })

  test('truncates backgroundColor to 20 chars', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'Exp1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()
    const res = await request(app)
      .put('/api/appearance-settings/E1')
      .send({ backgroundColor: '#12345678901234567890extra' })
      .expect(200)
    expect(res.body.settings.backgroundColor.length).toBeLessThanOrEqual(20)
  })
})

describe('POST /api/run-experiment/:experimentID', () => {
  test('404 when experiment not found', async () => {
    const { app } = await freshApp()
    const res = await request(app)
      .post('/api/run-experiment/E1')
      .send({ generatedCode: 'const x = 1;' })
      .expect(404)
  })

  test('400 when generated code is missing after template copy', async () => {
    const { app, db } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'RunExp', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()

    const res = await request(app)
      .post('/api/run-experiment/E1')
      .send({})
      .expect(400)

    expect(res.body.error).toBe('No generated code provided')
  })

  test('builds runnable HTML with the saved experiment appearance', async () => {
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'RunExp',
      appearanceSettings: { backgroundColor: '#abcdef', fullScreen: false },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    db.data.trials.push({ entryItemId: null,
      experimentID: 'E1',
      trials: [
        { defaultNextTrialId: null, branchConditions: [], branches: [], id: 1, columnMapping: { } },
      ],
      loops: [],
      timeline: [],
    })
    await db.write()

    const res = await request(app)
      .post('/api/run-experiment/E1')
      .send({ generatedCode: 'const generated = true;' })
      .expect(200)

    expect(new URL(res.body.experimentUrl).pathname).toBe('/E1')
    const html = fs.readFileSync(path.join(tmpDir, 'experiments_html', 'E1.html'), 'utf8')
    expect(html).toContain('const generated = true;')
    expect(html).toContain('background-color: #abcdef')
    expect(html).toContain('<base id="experiment-base" href="/E1/">')
  })
})

describe('GET /:experimentID and /:experimentID/preview', () => {
  test('serves experiment and preview HTML files', async () => {
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'ServeExp', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()
    fs.mkdirSync(path.join(tmpDir, 'experiments_html'), { recursive: true })
    fs.mkdirSync(path.join(tmpDir, 'trials_previews_html'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'experiments_html', 'E1.html'), '<html>run</html>')
    fs.writeFileSync(path.join(tmpDir, 'trials_previews_html', 'E1.html'), '<html>preview</html>')

    expect((await request(app).get('/E1').expect(200)).text).toContain('run')
    expect((await request(app).get('/E1/preview').expect(200)).text).toContain('preview')
  })

  test('returns 404 for missing experiment or missing generated files', async () => {
    const { app, db } = await freshApp()
    await request(app).get('/missing').expect(404)
    db.data.experiments.push({ experimentID: 'E1', name: 'NoFile', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()
    await request(app).get('/E1').expect(404)
    await request(app).get('/E1/preview').expect(404)
  })
})

describe('POST /api/trials-preview/:experimentID', () => {
  test('404 and 400 validation paths', async () => {
    const { app, db } = await freshApp()
    await request(app).post('/api/trials-preview/missing').send({ generatedCode: 'x' }).expect(404)
    db.data.experiments.push({ experimentID: 'E1', name: 'PreviewExp', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    await db.write()
    await request(app).post('/api/trials-preview/E1').send({}).expect(400)
  })

  test('builds preview HTML with experiment appearance settings', async () => {
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'PreviewExp', appearanceSettings: { backgroundColor: '#445566', fullScreen: false, progressBar: false }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    db.data.trials.push({ entryItemId: null,
      experimentID: 'E1',
      trials: [{ defaultNextTrialId: null, branchConditions: [], branches: [], id: 1, columnMapping: {} }],
      loops: [],
      timeline: [],
    })
    await db.write()

    const res = await request(app)
      .post('/api/trials-preview/E1')
      .send({ generatedCode: 'const preview = true;' })
      .expect(200)

    expect(new URL(res.body.experimentUrl).pathname).toBe('/E1/preview')
    const html = fs.readFileSync(path.join(tmpDir, 'trials_previews_html', 'E1.html'), 'utf8')
    expect(html).toContain('const preview = true;')
    expect(html).toContain('background-color: #445566')
    expect(html).toContain('<base id="experiment-base" href="/E1/">')
  })

  test('preview background comes from experiment appearance settings, not the trial', async () => {
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'PreviewAppearance',
      appearanceSettings: { backgroundColor: '#abcdef', fullScreen: false, progressBar: true },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    db.data.trials.push({ entryItemId: null,
      experimentID: 'E1',
      trials: [{ defaultNextTrialId: null, branchConditions: [], branches: [], id: 1, columnMapping: { } }],
      loops: [],
      timeline: [],
    })
    await db.write()

    await request(app)
      .post('/api/trials-preview/E1')
      .send({ generatedCode: 'const preview = true;' })
      .expect(200)

    const html = fs.readFileSync(path.join(tmpDir, 'trials_previews_html', 'E1.html'), 'utf8')
    expect(html).toContain('background-color: #abcdef')
  })
})

describe('POST /api/publish-experiment/:experimentID', () => {
  test('validates uid, generated public code, and experiment existence', async () => {
    const { app } = await freshApp()
    await request(app).post('/api/publish-experiment/E1').send({ generatedPublicCode: 'code' }).expect(400)
    await request(app).post('/api/publish-experiment/E1').send({ uid: 'u1' }).expect(400)
    await request(app).post('/api/publish-experiment/E1').send({ uid: 'u1', generatedPublicCode: 'code' }).expect(404)
  })

  test('blocks publishing a structurally invalid graph', async () => {
    const githubFetch = jest.fn()
    const originalFetch = global.fetch
    global.fetch = githubFetch
    process.env.FIREBASE_URL = 'https://firebase.example.com'
    const { app, db } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'Broken Exp',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    // Self-branch survives dangling-branch healing: unpublishable as-is.
    db.data.trials.push({ entryItemId: 1,
      experimentID: 'E1',
      trials: [{ defaultNextTrialId: null, branchConditions: [], id: 1, name: 'T1', branches: ["missing"] }],
      loops: [],
      timeline: [{ id: 1, type: 'trial', name: 'T1', branches: ["missing"] }],
    })
    await db.write()

    const res = await request(app)
      .post('/api/publish-experiment/E1')
      .send({ uid: 'u1', generatedPublicCode: 'code' })
      .expect(400)

    expect(res.body.code).toBe('GRAPH_INVALID')
    expect(res.body.diagnostics.map((d) => d.code)).toContain('BRANCH_TARGET_NOT_FOUND')
    expect(githubFetch).not.toHaveBeenCalled()
    global.fetch = originalFetch
  })

  test('rejects dangling destinations before producing an artifact', async () => {
    const originalFetch = global.fetch
    global.fetch = jest.fn().mockResolvedValueOnce({
      json: async () => ({
        success: true,
        pagesUrl: 'https://pages.example.com/healed-exp',
        repoUrl: 'https://github.com/u/healed-exp',
      }),
    })
    process.env.FIREBASE_URL = 'https://firebase.example.com'
    const { app, db } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'Healed Exp',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    db.data.trials.push({ entryItemId: 1,
      experimentID: 'E1',
      trials: [
        { defaultNextTrialId: null, branchConditions: [], id: 1, name: 'T1', branches: [1788987326502] },
        { defaultNextTrialId: null, branchConditions: [], id: 2, name: 'T2', branches: [] },
      ],
      loops: [],
      timeline: [
        { id: 1, type: 'trial', name: 'T1', branches: [1788987326502] },
        { id: 2, type: 'trial', name: 'T2', branches: [] },
      ],
    })
    await db.write()

    await request(app)
      .post('/api/publish-experiment/E1')
      .send({ uid: 'u1', generatedPublicCode: 'const publicCode = true;' })
      .expect(400)

    await db.read()
    expect(db.data.trials[0].trials.find((t) => t.id === 1).branches).toEqual([1788987326502])
    global.fetch = originalFetch
  })

  test('publishes from existing HTML with media, CDN swaps, plugin scripts, and storage update', async () => {
    const originalFetch = global.fetch
    process.env.FIREBASE_URL = 'https://firebase.example.com'
    const { app, db, tmpDir } = await freshApp()
    global.fetch = jest.fn().mockImplementationOnce(async () => {
      expect(db.data.experiments[0].storage).toBe('googledrive')
      expect(db.data.experiments[0]).toMatchObject({ publicationStatus: 'pending', publicationBackend: process.env.FIREBASE_URL })
      return {
        json: async () => ({
          success: true,
          pagesUrl: 'https://pages.example.com/publish-exp',
          repoUrl: 'https://github.com/u/publish-exp',
        }),
      }
    })
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'Publish Exp!',
      storage: 'googledrive',
      appearanceSettings: { fullScreen: true },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    db.data.trials.push({ entryItemId: null,
      experimentID: 'E1',
      trials: [{ defaultNextTrialId: null, branchConditions: [], branches: [], id: 1, plugin: 'plugin-html-keyboard-response' }],
      loops: [],
      timeline: [],
    })
    fs.mkdirSync(path.join(tmpDir, 'experiments_html'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'experiments_html', 'Publish Exp!.html'), '<html><head><script src="jspsych-bundle.js"></script><script src="dynamicplugin/index.js"></script></head><body><script id="generated-script">local</script></body></html>')
    fs.mkdirSync(path.join(tmpDir, 'Publish Exp!', 'img'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'Publish Exp!', 'img', 'image.png'), 'image-data')
    fs.writeFileSync(path.join(tmpDir, 'Publish Exp!', 'img', '.DS_Store'), 'ignore')
    fs.writeFileSync(path.join(tmpDir, 'Publish Exp!', 'img', '.upload-temp.png'), 'ignore')
    await db.write()

    const res = await request(app)
      .post('/api/publish-experiment/E1')
      .set('Authorization', 'Bearer firebase-id-token')
      .send({ uid: 'u1', storage: 'dropbox', generatedPublicCode: 'const publicCode = true;' })
      .expect(200)

    expect(res.body.pagesUrl).toBe('https://pages.example.com/publish-exp')
    const body = JSON.parse(global.fetch.mock.calls[0][1].body)
    expect(global.fetch.mock.calls[0][0]).toBe('https://firebase.example.com/publishExperiment')
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer firebase-id-token')
    expect(body.repoName).toBe('publish-exp')
    expect(body.storageProvider).toBe('dropbox')
    expect(body.htmlContent).toContain('const publicCode = true;')
    expect(body.htmlContent).toContain('plugin-preload')
    expect(body.htmlContent).toContain('plugin-fullscreen')
    expect(body.htmlContent).toContain('@jspsych/plugin-html-keyboard-response')
    const favicon = body.htmlContent.match(/<link[^>]*rel="icon"[^>]*href="data:image\/png;base64,([^"]+)"/)
    expect(favicon).not.toBeNull()
    expect(Buffer.from(favicon[1], 'base64').subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect(body.mediaFiles).toEqual([{ type: 'img', filename: 'image.png', content: Buffer.from('image-data').toString('base64') }])
    await db.read()
    expect(db.data.experiments[0].storage).toBe('dropbox')
    expect(db.data.experiments[0].pagesUrl).toBe('https://pages.example.com/publish-exp')
    expect(db.data.experiments[0]).toMatchObject({ publicationStatus: 'published', publicationBackend: process.env.FIREBASE_URL })
    global.fetch = originalFetch
  })

  test('publishes from template fallback without fullscreen when disabled', async () => {
    const originalFetch = global.fetch
    global.fetch = jest.fn().mockResolvedValueOnce({
      json: async () => ({ success: true, repoUrl: 'https://github.com/u/template-exp' }),
    })
    process.env.FIREBASE_URL = 'https://firebase.example.com'
    const { app, db } = await freshApp()
    db.data.experiments.push({
      experimentID: 'E1',
      name: 'Template Exp',
      appearanceSettings: { fullScreen: false },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    db.data.trials.push({ entryItemId: null, experimentID: 'E1', trials: [], loops: [], timeline: [] })
    await db.write()

    await request(app)
      .post('/api/publish-experiment/E1')
      .send({ uid: 'u1', generatedPublicCode: 'const publicCode = true;' })
      .expect(200)

    const body = JSON.parse(global.fetch.mock.calls[0][1].body)
    expect(body.storageProvider).toBe('googledrive')
    expect(body.htmlContent).toContain('const publicCode = true;')
    expect(body.htmlContent).not.toContain('@jspsych/plugin-fullscreen')
    expect(body.mediaFiles).toBeUndefined()
    global.fetch = originalFetch
  })

  test('returns 413 for oversized publish media', async () => {
    process.env.GITHUB_FILE_LIMIT_BYTES = '5'
    const { app, db, tmpDir } = await freshApp()
    db.data.experiments.push({ experimentID: 'E1', name: 'Big Media', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    db.data.trials.push({ entryItemId: null, experimentID: 'E1', trials: [], loops: [], timeline: [] })
    fs.mkdirSync(path.join(tmpDir, 'Big Media', 'vid'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'Big Media', 'vid', 'movie.mp4'), 'too-large')
    await db.write()

    const res = await request(app)
      .post('/api/publish-experiment/E1')
      .send({ uid: 'u1', generatedPublicCode: 'code' })
      .expect(413)

    expect(res.body.code).toBe('GITHUB_FILE_TOO_LARGE')
    expect(res.body.oversizedFiles[0]).toMatchObject({ type: 'vid', filename: 'movie.mp4', url: 'vid/movie.mp4' })
  })

  test('reports Firebase publish failures and network errors', async () => {
    const originalFetch = global.fetch
    process.env.FIREBASE_URL = 'https://firebase.example.com'
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ json: async () => ({ success: false, message: 'denied' }) })
      .mockRejectedValueOnce(new Error('network down'))

    const first = await freshApp()
    first.db.data.experiments.push({ experimentID: 'E1', name: 'Fail One', storage: 'dropbox', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    first.db.data.trials.push({ entryItemId: null, experimentID: 'E1', trials: [], loops: [], timeline: [] })
    await first.db.write()
    await request(first.app).post('/api/publish-experiment/E1').send({ uid: 'u1', storage: 'googledrive', generatedPublicCode: 'code' }).expect(400)
    await first.db.read()
    expect(first.db.data.experiments[0].storage).toBe('dropbox')

    const second = await freshApp()
    second.db.data.experiments.push({ experimentID: 'E2', name: 'Fail Two', storage: 'dropbox', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    second.db.data.trials.push({ entryItemId: null, experimentID: 'E2', trials: [], loops: [], timeline: [] })
    await second.db.write()
    const res = await request(second.app).post('/api/publish-experiment/E2').send({ uid: 'u1', storage: 'googledrive', generatedPublicCode: 'code' }).expect(500)
    expect(res.body.error).toContain('network down')
    await second.db.read()
    expect(second.db.data.experiments[0].storage).toBe('dropbox')
    global.fetch = originalFetch
  })
})
