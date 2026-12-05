# 03 - API Reference

Express routes use the local server URL. Firebase Cloud Function routes use the configured Firebase backend. `experimentID` refers to the UUID of the experiment.

## Experiments (`server/routes/experiments.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/load-experiments` | List all experiments sorted by newest first |
| GET | `/api/experiment/:experimentID` | Get a single experiment by ID |
| POST | `/api/create-experiment` | Create new experiment. Body: `{ name, description?, author?, uid?, storage? }` |
| DELETE | `/api/delete-experiment/:experimentID` | Delete the experiment. Published experiments require the owner's Firebase ID token. |
| POST | `/api/run-experiment/:experimentID` | Compile experiment to HTML. Body: `{ generatedCode }` |
| POST | `/api/trials-preview/:experimentID` | Compile trial preview HTML. Body: `{ generatedCode }` |
| GET | `/:experimentID` | Serve compiled experiment HTML |
| GET | `/:experimentID/preview` | Serve compiled trial preview HTML |
| POST | `/api/publish-experiment/:experimentID` | Publish to GitHub Pages. Body: `{ uid, storage?, generatedPublicCode }` |
| GET | `/api/appearance-settings/:experimentID` | Get appearance settings |
| PUT | `/api/appearance-settings/:experimentID` | Save appearance settings. Body: `{ backgroundColor, fullScreen, progressBar }` |

Run, preview and publication resolve appearance from the saved experiment,
defaulting to white when unset. Construction requests use the fields listed
above; appearance is configured through its dedicated settings API.

### Experiment deletion

Send `DELETE /api/delete-experiment/:experimentID` with an empty body. For a published experiment, include `Authorization: Bearer <Firebase ID token>` for the owner. Express waits for GitHub and Firebase to confirm removal before clearing the local record and its files. Files already in Google Drive, Dropbox and OSF stay in the folders used by their sessions, including folders from earlier publications.

An experiment created for **Run Locally** can be deleted without Firebase sign-in. This removes its local results and attachments along with the experiment.

| Status | Response and next action |
|--------|--------------------------|
| `200` | `{ success: true }`. Remove the row. Retrying an already completed deletion also succeeds. |
| `202` | `{ success: false, pending: true, code, message }`. Keep the row and retry after the sessions, exports or other pending work finish. |
| `400` | Invalid experiment identifier or request. Correct it before retrying. |
| `401` / `403` | Sign in to ExpBuilder as the owner. |
| `404` | The configured backend could not locate the recorded publication. Verify its association before retrying. |
| `409` | Check the message for the publication, repository verification or export conflict. |
| `424` | Reconnect the GitHub account or restore repository deletion permissions, then retry. |
| `503` | Follow the message to resolve a failure in GitHub, Firebase or local cleanup. Then retry the same experiment. |

Errors return `{ success: false, code?, message }`. Keep the experiment visible until a `200` response confirms success. The local server calls `POST /apiDeleteExperiment` on the configured Firebase backend with the same bearer token and the following body. The backend needs to support this request shape before the new desktop app can remove published experiments.

```json
{
  "intent": "deletePublishedExperiment",
  "publishedExperiment": { "experimentID": "<experimentID>" }
}
```

Firebase verifies the owner and identifies the repository from its own publication records. Its completed response includes `experimentID`, `repoDeleted: true`, `rtdbCleared: true` and `folderDeleted: false`, in addition to `success: true`. Use the Express route when the local copy must also be cleaned up.

### Static File Serving
- Files under an experiment's `img|aud|vid|others/` directories are resolved by exact `experimentID`
- Pattern: `/:experimentID/img/filename` etc.; one experiment cannot fall through to another experiment's files

---

## Trials (`server/routes/timeline/trials.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/trials-metadata/:experimentID` | Get full timeline with metadata (no trial code) |
| GET | `/api/trials-extensions/:experimentID` | Get unique extensions used by trials |
| POST | `/api/trial/:experimentID` | Create trial. Body: `Trial` (without id) |
| GET | `/api/trial/:experimentID/:id` | Get single trial by ID |
| PATCH | `/api/trial/:experimentID/:id` | Partial update trial. Supports granular field updates |
| DELETE | `/api/trial/:experimentID/:id` | Delete trial. Smart reconnect: parents → children |
| DELETE | `/api/trials/:experimentID` | Delete all trials for experiment |

### Smart Delete Behavior (Trials)
When a trial is deleted, all parents that had it in their `branches[]` are reconnected to the deleted trial's children:
```
Before: Trial0 → Trial1 → [Trial2, Trial3]
Delete Trial1 → Trial0 → [Trial2, Trial3]
```

---

## Loops (`server/routes/timeline/loops.js`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/loop/:experimentID` | Create loop. Body: `{ name, trials[], ...loopConfig }`. Auto-updates parentLoopId on trials |
| GET | `/api/loop/:experimentID/:id` | Get single loop with trials metadata |
| GET | `/api/loop-trials-metadata/:experimentID/:loopId` | Get ordered direct members from the loop scope |
| PATCH | `/api/loop/:experimentID/:id` | Partial update loop. Syncs parentLoopId on trial add/remove |
| DELETE | `/api/loop/:experimentID/:id` | Ungroup loop. Restore direct members and preserve trial connections |

### Grouping and Ungrouping

```text
Before grouping: Trial0 → TrialA → TrialB → TrialC
After grouping:  same trial connections; Loop1 contains TrialA and TrialB
After deleting Loop1: same trial connections; TrialA and TrialB restored in order
```

Creation inserts the container at the first selected position and updates direct member ownership. Deletion replaces the container with its direct members at that position; nested loops remain containers. Neither operation substitutes loop IDs into branches or transfers branches from a loop to a trial. Responses include the canonical graph for the provider to adopt.

Loops reject `branches` and `branchConditions`, including empty arrays. Trial mutations and timeline replacement reject existing loop IDs as branch destinations. REST mutations use the same validation contract; ZIP import applies the temporary tester conversion tracked in [temporary-migrations.md](temporary-migrations.md), which must be retired before the release for users.

---

## Timeline (`server/routes/timeline/index.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/timeline-code/:experimentID` | Get all generated code (trial codes + loop codes) |
| PATCH | `/api/timeline/:experimentID` | Update timeline order (drag & drop). Body: `{ timeline[] }` |
| GET | `/api/timeline-names/:experimentID` | Get all trial/loop names for uniqueness validation |
| GET | `/api/validate-ancestor/:experimentID` | Check if source is ancestor of target. Query: `source`, `target` |
| GET | `/api/validate-connection/:experimentID` | Validate branch connection (no self-connect, no cycles) |

---

## Configs (`server/routes/configs.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/load-config/:experimentID` | Load experiment config + DevMode + SaveMode status |
| POST | `/api/save-config/:experimentID` | Save config. Body: `{ config, isDevMode, isSaveMode }` |
| GET | `/api/session-name-config/:experimentID` | Get session name configuration |
| POST | `/api/session-name-config/:experimentID` | Save session name config. Body: `{ tokens[], separator }` |

---

## Plugins (`server/routes/plugins.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/plugins-list` | List all plugin metadata files (names) |
| GET | `/api/metadata/*` | Serve static plugin metadata JSON files |
| GET | `/api/components-metadata/*` | Serve component metadata JSON |
| GET | `/api/component-metadata/:componentType` | Get metadata for a specific component |
| GET | `/api/load-plugins` | Get all custom user plugins |
| POST | `/api/save-plugin/:id` | Save custom plugin. Body: `{ name, scripTag, pluginCode }` |
| DELETE | `/api/delete-plugin/:index` | Delete custom plugin and its artifacts |

### Plugin Save Flow
1. Save plugin data to DB
2. Write plugin file to `userDataRoot/plugins/`
3. Update experiment and preview HTML templates with plugin script tag
4. Run `extract-metadata.mjs` to regenerate plugin metadata JSON

---

## Results (`server/routes/results.js`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/append-result/:experimentID` | Idempotently create a UUID session. Body: `{ sessionId, metadata?, displayName? }`; returns a strict ACK and positive `participantNumber` |
| PUT | `/api/append-result/:experimentID` | Idempotently store one trial. Body: `{ sessionId, eventId, sequence, response }`; returns matching identifiers and `storedCount` |
| GET | `/api/session-results/:experimentID` | List persisted session metadata (no trial payload); optional exact `?sessionId=` query |
| GET | `/api/participant-number/:experimentID` | Get next participant number |
| GET | `/api/download-session/:sessionId/:experimentID` | Download session as CSV |
| POST | `/api/download-sessions-zip` | Download multiple sessions as ZIP. Body: `{ sessionIds[], experimentID }` |
| POST | `/api/complete-session/:experimentID` | Complete only an exact sequence set. Body: `{ sessionId, expectedEventCount, lastSequence }` |
| POST | `/api/save-online-session-metadata/:experimentID` | Save online session metadata. Body: `{ sessionId, metadata?, state? }` |
| PATCH | `/api/rename-session/:experimentID` | Change only the visible label. Body: `{ sessionId, displayName }`; UUID identity is unchanged |
| DELETE | `/api/session-results/:sessionId/:experimentID` | Delete session + participant files |

### Delete an individual published OSF session

Send `POST /apiData` to the experiment's Firebase Functions backend with the owner's `Authorization: Bearer <Firebase ID token>` header. This action removes the session CSV from its original OSF component, even after the experiment has been republished to another provider. The participant files and their metadata stay available. Firebase removes the session and its export data after OSF confirms the CSV was removed or a later check confirms the original file is absent.

The **Delete** button in Results uses the local session route. Published sessions are listed under **Results → Online**, where the CSV can be downloaded.

```json
{
  "action": "delete",
  "experimentID": "<experimentID>",
  "sessionId": "<sessionId>"
}
```

| Status | Result |
| --- | --- |
| `200` | Deletion is complete. A repeat request by the owner succeeds while the experiment's deletion record is available. |
| `202` | The response includes `pending: true`. `SESSION_DELETION_IN_PROGRESS` means another request holds the deletion lock. `SESSION_DELETION_UNCONFIRMED` means ExpBuilder still needs to verify the result in OSF. Retry the same request. |
| `400` | The experiment or session identifier is invalid. |
| `401` or `403` | Sign in with the account that owns the experiment. |
| `404` | The experiment, session or CSV could not be found while preparing the deletion. |
| `409` | Check the original destination or wait for the active export to be resolved. |
| `424` | Reconnect the original OSF account or check its file deletion permissions. |
| `503` | Retry the same request after the temporary failure. `OSF_UNAVAILABLE` can occur before any delete request reaches OSF and the session is released. `SESSION_DELETION_CLEANUP_PENDING` means OSF has been confirmed and the retry resumes Firebase cleanup. |

Responses include `success` and `message`. Errors and pending responses include `code` when available. The API confirms success only after Firebase cleanup completes and the session counter has been updated once. [OSF session deletion design](osf-session-deletion-sdd.md)

---

## Files (`server/routes/files.js`)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/upload-files/:experimentID` | Upload multimedia (multipart). Auto-classifies into img/aud/vid/others |
| GET | `/api/list-files/:type/:experimentID` | List files by type (`all`, `img`, `aud`, `vid`, `others`) |
| DELETE | `/api/delete-file/:type/:filename/:experimentID` | Delete a file |
| POST | `/api/participant-files/:experimentID` | Receive participant files (base64). Body: `{ files[], sessionId }`; the persisted session is required |
| GET | `/api/participant-files/:experimentID` | List participant files. Query: `?sessionId=xxx` |
| GET | `/api/participant-files-serve/:experimentID/:filename` | Serve participant file |
| DELETE | `/api/participant-files/:experimentID/:fileId` | Delete participant file |

---

## Database (`server/routes/db.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/export-all-experiments` | Export all as ZIP. Query: `?ids=id1,id2` |
| GET | `/api/export-experiment/:experimentID` | Export single experiment as ZIP |
| POST | `/api/import-experiments` | Import experiments from ZIP (multipart, field: `zipfile`) |
| POST | `/api/app/reset` | Factory reset. Body: `{ uid?, deleteRepos? }` |

Each exported experiment keeps its existing `data.json` and includes the current
`sessionCounter`. Import restores that counter when valid so future participant
numbers continue without reuse.

---

## Tunnel (`server/routes/tunnel.js`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/tunnel-settings/:experimentID` | Get tunnel settings |
| PUT | `/api/tunnel-settings/:experimentID` | Save tunnel settings. Body: `{ hostname, persistent }` |
| POST | `/api/create-tunnel` | Start Cloudflare tunnel. Body: `{ experimentID?, hostname? }` |
| POST | `/api/close-tunnel` | Stop tunnel. Body: `{ experimentID? }` |

---

## Client-Side API Consumption Pattern

All API calls from the React frontend go through `TrialsProvider` or similar providers:

```
Component → useTrials() → TrialsContext → TrialsProvider → fetch(API_URL + endpoint)
```

The `API_URL` is set via `import.meta.env.VITE_API_URL` (defaults to `http://localhost:3000`).

### Trial Field Update (granular autosave)

```
Component calls: saveField("columnMapping", value)
  → updateTrialField(trialId, "columnMapping", value)
    → PATCH /api/trial/:experimentID/:id
      body: { "columnMapping": value }
```

### Trial Full Save (manual save button)

```
Component calls: handleSave()
  → updateTrial(trialId, { name, plugin, parameters, columnMapping, ... })
    → PATCH /api/trial/:experimentID/:id (full update)
```
