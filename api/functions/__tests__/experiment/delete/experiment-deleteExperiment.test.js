import { jest } from "@jest/globals";
import { makeTransactionalFirestore } from "../../helpers/transactional-firestore.js";

const store = makeTransactionalFirestore();
const experimentPath = "experiments/EID";
const operationPath = "experiment_deletions/EID";
const sessionPath = experimentPath + "/sessions/session";
const repository = { owner: "lab", name: "study", id: 15 };
const resolveRepository = jest.fn();
const removeRepository = jest.fn();
const removePresence = jest.fn();
const legacyPresence = jest.fn();

jest.unstable_mockModule("../../../app.js", () => ({ db: store.db, app: {} }));
jest.unstable_mockModule("../../../experiment/sessions/logging/write-log.js", () => ({ default: async () => {} }));
jest.unstable_mockModule("../../../experiment/hosting/published-repository.js", () => ({
  resolvePublishedRepository: resolveRepository, removePublishedRepository: removeRepository,
}));
jest.unstable_mockModule("firebase-admin/database", () => ({
  getDatabase: () => ({ ref: path => ({
    once: async () => ({ val: () => legacyPresence() }),
    remove: () => removePresence(path),
  }) }),
}));

const { deleteExperiment } = await import("../../../experiment/delete.js");

beforeEach(() => {
  store.reset();
  resolveRepository.mockReset().mockResolvedValue(repository);
  removeRepository.mockReset().mockResolvedValue(undefined);
  removePresence.mockReset().mockResolvedValue(undefined);
  legacyPresence.mockReset().mockReturnValue(null);
  store.records.set(experimentPath, { owner: "owner", active: true, publication: { repository } });
});

test("requires the owner and rejects deletion during publication before contacting GitHub", async () => {
  await expect(deleteExperiment("EID", "other")).rejects.toMatchObject({ status: 403 });
  await expect(deleteExperiment("missing", "owner")).rejects.toMatchObject({ status: 404 });
  store.records.get(experimentPath).publicationLeaseUntil = Date.now() + 60_000;
  await expect(deleteExperiment("EID", "owner")).rejects.toMatchObject({ status: 409 });
  expect(resolveRepository).not.toHaveBeenCalled();
  expect(store.records.has(operationPath)).toBe(false);
});

test("keeps admission open if the repository association cannot be verified", async () => {
  resolveRepository.mockRejectedValueOnce(Object.assign(new Error("Unverified"), { status: 409 }));
  await expect(deleteExperiment("EID", "owner")).rejects.toMatchObject({ status: 409 });
  expect(store.records.get(experimentPath).deletionPending).toBeUndefined();
  expect(store.records.has(operationPath)).toBe(false);
});

test("waits for an open session and pending exports, then removes only the experiment's Firebase records", async () => {
  store.records.set(sessionPath, { lifecycle: "active", sessionProtocolVersion: 3, receivedEventCount: 1 });
  store.records.set(sessionPath + "/trials/A", { answer: "kept until confirmation" });
  store.records.set("experiments/another/sessions/S/trials/B", { answer: "unrelated" });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "SESSIONS_OPEN" });
  expect(store.records.get(experimentPath)).toMatchObject({ active: true, deletionPending: true, deleting: false });

  store.records.get(sessionPath).lifecycle = "completed";
  store.records.get(sessionPath).exportRequestedRevision = 1;
  store.records.set(sessionPath + "/export_jobs/1", { experimentID: "EID", status: "reconciling", phase: "writing" });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "EXPORTS_PENDING" });
  expect(store.records.has(sessionPath + "/trials/A")).toBe(true);
  expect(store.records.get(experimentPath).deleting).toBe(false);
  expect(removeRepository).not.toHaveBeenCalled();

  store.records.get(sessionPath + "/export_jobs/1").status = "needs_attention";
  await expect(deleteExperiment("EID", "owner")).rejects.toMatchObject({ status: 409, code: "EXPORTS_NEED_ATTENTION" });
  expect(store.records.get(experimentPath).deleting).toBe(false);

  store.records.get(sessionPath + "/export_jobs/1").status = "confirmed";
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "EXPORTS_PENDING" });
  store.records.get(sessionPath).exportConfirmedRevision = 1;
  store.records.get(sessionPath).exportReceipt = { revision: 1, eventCount: 1, csvHash: "verified", resource: { id: "csv" } };
  store.records.set(sessionPath + "/export_jobs/1/chunks/0", { csv: "a,b" });
  store.records.set(sessionPath + "/event_receipts/A", { eventId: "A" });
  store.records.set(experimentPath + "/session_metadata/_unlinked/participant_files/one", { name: "one.txt" });

  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true, folderDeleted: false, repoDeleted: true });
  expect(removeRepository).toHaveBeenCalledWith("owner", repository);
  expect(removePresence.mock.calls.map(([path]) => path)).toEqual(["sessions/EID", "session_connections/EID", "session_connection_leases/EID"]);
  expect([...store.records.keys()].filter(key => key.startsWith(experimentPath))).toEqual([]);
  expect(store.records.get("experiments/another/sessions/S/trials/B")).toEqual({ answer: "unrelated" });
});

test("preserves legacy payloads until finalization records evidence of export", async () => {
  store.records.set(sessionPath, { trialCount: 1 });
  const metadata = experimentPath + "/session_metadata/session";
  store.records.set(metadata, { completedAt: "yesterday" });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "EXPORTS_PENDING" });
  store.records.get(metadata).fileUrl = "https://example.test/file.csv";
  legacyPresence.mockReturnValue({ existing: { state: "disconnected" } });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "SESSIONS_OPEN" });
  expect(removeRepository).not.toHaveBeenCalled();
  legacyPresence.mockReturnValue(null);
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true });
});

test("waits for an individual OSF deletion and removes its completed record during experiment cleanup", async () => {
  const individual = experimentPath + "/session_deletions/session";
  store.records.set(individual, { owner: "owner", phase: "cleanup" });

  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "EXPORTS_PENDING" });
  expect(removeRepository).not.toHaveBeenCalled();
  expect(store.records.has(individual)).toBe(true);

  store.records.set(individual, { owner: "owner", phase: "complete" });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true, folderDeleted: false });
  expect(store.records.has(individual)).toBe(false);
});

test("keeps records when GitHub does not confirm deletion and can retry the same repository", async () => {
  removeRepository.mockRejectedValueOnce(Object.assign(new Error("GitHub timeout"), { status: 503 }));
  await expect(deleteExperiment("EID", "owner")).rejects.toMatchObject({ status: 503 });
  expect(store.records.get(operationPath)).toMatchObject({ repository, phase: "removing", leaseId: null });
  expect(store.records.has(experimentPath)).toBe(true);
  expect(removePresence).not.toHaveBeenCalled();

  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true });
  expect(removeRepository.mock.calls).toEqual([["owner", repository], ["owner", repository]]);
  await expect(deleteExperiment("EID", "other")).rejects.toMatchObject({ status: 403 });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true });
  expect(removeRepository).toHaveBeenCalledTimes(2);
});

test("continues a partial Firebase cleanup without contacting GitHub again", async () => {
  removePresence.mockRejectedValueOnce(new Error("Database temporarily unavailable"));
  await expect(deleteExperiment("EID", "owner")).rejects.toMatchObject({ status: 503, code: "DELETION_INCOMPLETE" });
  expect(store.records.get(operationPath)).toMatchObject({ phase: "cleanup" });
  expect(store.records.has(experimentPath)).toBe(true);

  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true });
  expect(removeRepository).toHaveBeenCalledTimes(1);
  expect(store.records.get(operationPath)).toEqual({ phase: "complete", owner: "owner" });
  expect(store.records.has(experimentPath)).toBe(false);
});

test("keeps GitHub confirmation if the initial receipt write fails", async () => {
  removeRepository.mockImplementationOnce(async () => {
    store.failNextCommit(new Error("Firestore temporarily unavailable"));
  });
  await expect(deleteExperiment("EID", "owner")).rejects.toMatchObject({ status: 503 });
  expect(store.records.get(operationPath)).toMatchObject({ phase: "cleanup" });
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ success: true });
  expect(removeRepository).toHaveBeenCalledTimes(1);
});

test("serializes concurrent requests and paginates cleanup beyond one batch", async () => {
  for (let i = 0; i < 401; i++) store.records.set(experimentPath + "/session_metadata/s" + i, { completedAt: "done" });
  let acknowledge, signal;
  const inFlight = new Promise(resolve => { signal = resolve; });
  removeRepository.mockImplementationOnce(() => new Promise(resolve => {
    acknowledge = resolve;
    signal();
  }));
  const first = deleteExperiment("EID", "owner");
  await inFlight;
  await expect(deleteExperiment("EID", "owner")).resolves.toMatchObject({ pending: true, code: "DELETION_IN_PROGRESS" });
  acknowledge();
  await expect(first).resolves.toMatchObject({ success: true });
  expect(removeRepository).toHaveBeenCalledTimes(1);
  expect([...store.records.keys()].filter(key => key.startsWith(experimentPath))).toEqual([]);
});
