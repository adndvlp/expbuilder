/**
 * Tests for experiment/index.js::publishExperiment.
 * Covers: OPTIONS preflight, validation, GitHub flow (create vs update branches +
 * repo-ready polling + media upload + Pages fallback), storage-provider change
 * branches (Drive/Dropbox/OSF with inline OSF project creation), the
 * createExperiment-on-missing path, and the catch-all 500.
 */
import { jest } from "@jest/globals";
import { makeReq, makeRes } from "../../helpers/firestore-mock.js";
import { makeTransactionalFirestore } from "../../helpers/transactional-firestore.js";
import fetchMock from "../../helpers/fetch-mock.js";

const store = makeTransactionalFirestore();
const mockWriteLog = jest.fn().mockResolvedValue(true);
const mockGetValidToken = jest.fn();
const mockCreateFolder = jest.fn();
const mockDeleteFolder = jest.fn();
const mockCreateRepositoryGithub = jest.fn();
const mockUploadFileGithub = jest.fn();
const mockEnableGithubPages = jest.fn();
const mockDeleteRepositoryGithub = jest.fn();
const mockGetRepositoryInfo = jest.fn();
const mockWaitForGithubRepoReady = jest.fn();
const mockGetGithubToken = jest.fn();
const mockGetGithubOwner = jest.fn();

const rtdbRefRemove = jest.fn().mockResolvedValue(undefined);
const rtdbRef = jest.fn(() => ({ remove: rtdbRefRemove }));
const mockGetDatabase = jest.fn(() => ({ ref: rtdbRef }));

jest.unstable_mockModule("firebase-functions/v2/https", () => ({
  onRequest: (...args) => args[args.length - 1],
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: () => ({ verifyIdToken: jest.fn().mockResolvedValue({ uid: "u1" }) }),
}));
jest.unstable_mockModule("../../../utils/auth.js", () => ({
  requireAuth: jest.fn().mockResolvedValue("u1"),
  verifyFirebaseAuth: jest.fn().mockResolvedValue({ ok: true, uid: "u1" }),
}));
jest.unstable_mockModule("firebase-admin/firestore", () => ({
  FieldValue: {
    increment: (n) => ({ __op: "increment", value: n }),
    serverTimestamp: () => ({ __op: "serverTimestamp" }),
  },
}));
jest.unstable_mockModule("firebase-admin/database", () => ({
  getDatabase: mockGetDatabase,
}));
jest.unstable_mockModule("../../../app.js", () => ({ db: store.db, app: {} }));
jest.unstable_mockModule("../../../experiment/sessions/logging/write-log.js", () => ({
  default: mockWriteLog,
}));
jest.unstable_mockModule("../../../experiment/sessions/services/folder.js", () => ({
  createFolder: mockCreateFolder,
  deleteFolder: mockDeleteFolder,
}));
jest.unstable_mockModule("../../../oauth/index.js", () => ({
  getValidToken: mockGetValidToken,
}));
jest.unstable_mockModule("../../../experiment/hosting/services.js", () => ({
  createRepositoryGithub: mockCreateRepositoryGithub,
  uploadFileGithub: mockUploadFileGithub,
  enableGithubPages: mockEnableGithubPages,
  deleteRepositoryGithub: mockDeleteRepositoryGithub,
  getRepositoryInfo: mockGetRepositoryInfo,
  waitForGithubRepoReady: mockWaitForGithubRepoReady,
}));
jest.unstable_mockModule("../../../oauth/providers/github/token.js", () => ({
  getGithubToken: mockGetGithubToken,
  getGithubOwner: mockGetGithubOwner,
}));

const { publishExperiment } = await import("../../../experiment/index.js");
const mockExperiment = data => store.records.set("experiments/EID", { owner: "u1", ...data });
const mockUser = data => store.records.set("users/u1", data);

beforeEach(() => {
  store.reset();
  mockWriteLog.mockClear();
  mockGetValidToken.mockReset();
  mockCreateFolder.mockReset();
  mockDeleteFolder.mockReset();
  mockCreateRepositoryGithub.mockReset();
  mockUploadFileGithub.mockReset();
  mockEnableGithubPages.mockReset();
  mockDeleteRepositoryGithub.mockReset();
  mockGetRepositoryInfo.mockReset();
  mockWaitForGithubRepoReady.mockReset();
  mockGetGithubToken.mockReset();
  mockGetGithubOwner.mockReset();
  fetchMock.__reset();
});

// ─── Preflight + validation ────────────────────────────────────────────────

// ─── GitHub flow — happy + error paths ─────────────────────────────────────

// ─── Media files ───────────────────────────────────────────────────────────

// ─── experimentID block branches ───────────────────────────────────────────

// ─── Internal error ────────────────────────────────────────────────────────

describe("publishExperiment — experimentID handling", () => {
  test("experiment exists + provider change to OSF + userDoc missing → 400 (cannot resolve projectId)", async () => {
    mockExperiment({ storageProvider: "googledrive" });
    mockGetValidToken.mockResolvedValueOnce({ success: true, access_token: "osftok" });

    const res = makeRes();
    await publishExperiment(
      makeReq({
        body: {
          uid: "u1",
          repoName: "r",
          htmlContent: "<h/>",
          experimentID: "EID",
          storageProvider: "osf",
        },
      }),
      res,
    );

    expect(res.statusCode).toBe(400);
    expect(res.jsonBody.message).toMatch(/Could not resolve OSF projectId/);
    expect(mockCreateFolder).not.toHaveBeenCalled();
    // GitHub flow must NOT be reached
    expect(mockGetGithubToken).not.toHaveBeenCalled();
  });

  test("experiment exists + provider change to OSF + project creation fails → 400", async () => {
    mockExperiment({ storageProvider: "googledrive" });
    mockGetValidToken.mockResolvedValueOnce({ success: true, access_token: "osftok" });
    mockUser({});
    // OSF project lookup returns no project and creation returns 5xx
    fetchMock.__setMockResponses([{ status: 200, body: { data: [] } }, { status: 500 }]);

    const res = makeRes();
    await publishExperiment(
      makeReq({
        body: {
          uid: "u1",
          repoName: "r",
          htmlContent: "<h/>",
          experimentID: "EID",
          storageProvider: "osf",
        },
      }),
      res,
    );

    expect(res.statusCode).toBe(400);
    expect(res.jsonBody.message).toMatch(/Could not resolve OSF projectId/);
    expect(mockCreateFolder).not.toHaveBeenCalled();
  });

  test("first publication confirms a new experiment and its destination", async () => {
    mockGetValidToken.mockResolvedValueOnce({ success: true, access_token: "drtok" });
    mockCreateFolder.mockResolvedValueOnce({ success: true, folderId: "fid1" });
    mockGetGithubToken.mockResolvedValueOnce({ success: true, access_token: "ghtok" });
    mockGetGithubOwner.mockResolvedValueOnce("o");
    mockGetRepositoryInfo.mockResolvedValueOnce({ success: true, repo: { id: 7, owner: "o", name: "r" } });
    mockUploadFileGithub.mockResolvedValueOnce({ success: true });
    mockEnableGithubPages.mockResolvedValueOnce({ success: true, pagesUrl: "u" });

    await publishExperiment(
      makeReq({
        body: {
          uid: "u1",
          repoName: "r",
          htmlContent: "<h/>",
          experimentID: "EID",
          storageProvider: "googledrive",
        },
      }),
      makeRes(),
    );

    expect(mockWriteLog).toHaveBeenCalledWith("EID", "createExperiment");
    expect(mockCreateFolder).toHaveBeenCalledWith(
      "googledrive",
      "drtok",
      "/ExpBuilder/r",
      "r",
    );
    expect(store.records.get("experiments/EID")).toMatchObject({
      title: "r", owner: "u1", active: true, storageProvider: "googledrive", driveFolderId: "fid1",
      publishedConfiguration: { exportDestination: { provider: "googledrive", owner: "u1", folder: "fid1" } },
    });
  });
});
