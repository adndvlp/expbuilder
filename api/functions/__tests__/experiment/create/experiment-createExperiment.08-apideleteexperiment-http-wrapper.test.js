import { jest } from "@jest/globals";
import { makeFsMock, makeReq, makeRes, makeSnapshot } from "../../helpers/firestore-mock.js";
import fetchMock from "../../helpers/fetch-mock.js";

const fs = makeFsMock();
const mockVerifyIdToken = jest.fn();
const mockWriteLog = jest.fn().mockResolvedValue(true);
const mockGetValidToken = jest.fn();
const mockDeleteFolder = jest.fn();
const mockDeleteRepositoryGithub = jest.fn();
const rtdbRefRemove = jest.fn().mockResolvedValue(undefined);

jest.unstable_mockModule("firebase-functions/v2/https", () => ({
  onRequest: (...args) => args[args.length - 1],
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: () => ({ verifyIdToken: mockVerifyIdToken }),
}));
jest.unstable_mockModule("firebase-admin/database", () => ({
  getDatabase: () => ({ ref: () => ({ remove: rtdbRefRemove }) }),
}));
jest.unstable_mockModule("../../../app.js", () => ({ db: fs.db, app: {} }));
jest.unstable_mockModule("../../../experiment/sessions/logging/write-log.js", () => ({
  default: mockWriteLog,
}));
jest.unstable_mockModule("../../../experiment/sessions/services/folder.js", () => ({
  deleteFolder: mockDeleteFolder,
}));
jest.unstable_mockModule("../../../oauth/index.js", () => ({
  getValidToken: mockGetValidToken,
}));
jest.unstable_mockModule("../../../experiment/hosting/services.js", () => ({
  deleteRepositoryGithub: mockDeleteRepositoryGithub,
}));

const { apiDeleteExperiment } = await import("../../../experiment/api/delete.js");

function deletionRequest(body = {}, options = {}) {
  return makeReq({
    headers: { authorization: "Bearer firebase-token" },
    body: { experimentID: "EID", intent: "deletePublishedExperiment", ...body },
    ...options,
  });
}

beforeEach(() => {
  fs.refsByPath.clear();
  fs.colsByPath.clear();
  jest.clearAllMocks();
  mockVerifyIdToken.mockReset().mockResolvedValue({ uid: "u1" });
  mockDeleteRepositoryGithub.mockReset();
  fetchMock.__reset();
});

describe("apiDeleteExperiment — HTTP wrapper", () => {
  test("only accepts POST with CORS preflight", async () => {
    const preflight = makeRes();
    await apiDeleteExperiment(deletionRequest({}, { method: "OPTIONS" }), preflight);
    expect(preflight.statusCode).toBe(204);

    const res = makeRes();
    await apiDeleteExperiment(deletionRequest({}, { method: "GET" }), res);
    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe("POST, OPTIONS");
    expect(mockVerifyIdToken).not.toHaveBeenCalled();
    expect(fs.db.collection).not.toHaveBeenCalled();
  });

  test("401 without Firebase authentication and 403 for a mismatched UID", async () => {
    const unauthenticated = makeRes();
    await apiDeleteExperiment(deletionRequest({}, { headers: {} }), unauthenticated);
    expect(unauthenticated.statusCode).toBe(401);

    const mismatched = makeRes();
    await apiDeleteExperiment(deletionRequest({ uid: "u2" }), mismatched);
    expect(mismatched.statusCode).toBe(403);
    expect(mockVerifyIdToken).toHaveBeenCalledWith("firebase-token");
    expect(fs.db.collection).not.toHaveBeenCalled();
    expect(mockWriteLog).not.toHaveBeenCalled();
  });

  test.each([undefined, "factoryReset"])("400 for deletion intent %s", async intent => {
    const res = makeRes();
    await apiDeleteExperiment(deletionRequest({ intent, repoName: "repo-name" }), res);
    expect(res.statusCode).toBe(400);
    expect(res.jsonBody.code).toBe("DELETION_INTENT_REQUIRED");
    expect(fs.db.collection).not.toHaveBeenCalled();
  });

  test.each([undefined, "../EID", {}])("400 for invalid experiment identity %j", async experimentID => {
    const res = makeRes();
    await apiDeleteExperiment(deletionRequest({ experimentID }), res);
    expect(res.statusCode).toBe(400);
    expect(res.jsonBody.code).toBe("INVALID_EXPERIMENT_ID");
    expect(fs.db.collection).not.toHaveBeenCalled();
  });

  test.each([{ owner: "u2" }, {}])("403 when the experiment has a different or missing owner %j", async fields => {
    const ref = fs.getRef("experiments/EID");
    ref.get.mockResolvedValueOnce({
      exists: true, data: () => ({ sessionExportProtocolVersion: 1, ...fields }),
    });

    const res = makeRes();
    await apiDeleteExperiment(deletionRequest(), res);

    expect(res.statusCode).toBe(403);
    expect(res.jsonBody.code).toBe("EXPERIMENT_ACCESS_DENIED");
    expect(mockWriteLog).not.toHaveBeenCalled();
    expect(fs.db.runTransaction).not.toHaveBeenCalled();
    expect(mockDeleteRepositoryGithub).not.toHaveBeenCalled();
    expect(ref.delete).not.toHaveBeenCalled();
    expect(rtdbRefRemove).not.toHaveBeenCalled();
  });

  test("checks ownership again inside the export lock transaction", async () => {
    const ref = fs.getRef("experiments/EID");
    ref.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ owner: "u1", sessionExportProtocolVersion: 1 }) })
      .mockResolvedValueOnce({ exists: true, data: () => ({ owner: "u2", sessionExportProtocolVersion: 1 }) });

    const res = makeRes();
    await apiDeleteExperiment(deletionRequest(), res);

    expect(res.statusCode).toBe(403);
    expect(ref.set).not.toHaveBeenCalled();
    expect(mockWriteLog).not.toHaveBeenCalled();
    expect(ref.delete).not.toHaveBeenCalled();
  });

  test("404 when the experiment does not exist", async () => {
    fs.getRef("experiments/EID").get.mockResolvedValueOnce({ exists: false });
    const res = makeRes();
    await apiDeleteExperiment(deletionRequest(), res);
    expect(res.statusCode).toBe(404);
    expect(res.jsonBody.code).toBe("EXPERIMENT_NOT_FOUND");
  });

  test("500 on generic error from deleteExperiment", async () => {
    fs.getRef("experiments/EID").get.mockRejectedValueOnce(new Error("boom"));
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = makeRes();
    await apiDeleteExperiment(deletionRequest(), res);
    expect(res.statusCode).toBe(500);
    expect(res.jsonBody.message).toBe("Internal server error");
    errSpy.mockRestore();
  });

  test("409 explains an active export conflict", async () => {
    fs.getRef("experiments/EID").get.mockRejectedValueOnce(
      Object.assign(new Error("Reconcile active exports before deleting"), { status: 409 }),
    );
    const res = makeRes();
    await apiDeleteExperiment(deletionRequest(), res);
    expect(res.statusCode).toBe(409);
    expect(res.jsonBody.message).toBe("Reconcile active exports before deleting");
  });

  test("200 preserves storage and uses the stored title in the existing GitHub flow", async () => {
    fs.getRef("experiments/EID").get.mockResolvedValueOnce({
      exists: true,
      data: () => ({ owner: "u1", title: "published-repo", storageProvider: "googledrive", driveFolderPath: "/x" }),
    });
    fs.getRef("users/u1").get.mockResolvedValueOnce({
      exists: true, data: () => ({ githubTokens: { access_token: "github-token" } }),
    });
    fetchMock.__setMockResponses([{ status: 200, body: { login: "owner" } }]);
    mockDeleteRepositoryGithub.mockResolvedValueOnce({ success: true });
    fs.getCol("experiments/EID/session_metadata").get.mockResolvedValueOnce(makeSnapshot([]));
    fs.getCol("experiments/EID/sessions").get.mockResolvedValueOnce(makeSnapshot([]));

    const res = makeRes();
    await apiDeleteExperiment(deletionRequest({ repoName: "different-repo" }), res);
    expect(res.statusCode).toBe(200);
    expect(res.jsonBody).toMatchObject({ success: true, folderDeleted: false, repoDeleted: true });
    expect(mockGetValidToken).not.toHaveBeenCalled();
    expect(mockDeleteFolder).not.toHaveBeenCalled();
    expect(mockDeleteRepositoryGithub).toHaveBeenCalledWith("github-token", "owner", "published-repo");
  });
});
