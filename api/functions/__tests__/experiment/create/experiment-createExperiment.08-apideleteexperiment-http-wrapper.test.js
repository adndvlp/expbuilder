import { jest } from "@jest/globals";
import { makeReq, makeRes } from "../../helpers/firestore-mock.js";
import { validateExperimentIdentity } from "../../../experiment/identity.js";

const verifyIdToken = jest.fn();
const deleteExperiment = jest.fn();
jest.unstable_mockModule("firebase-functions/v2/https", () => ({
  onRequest: (...args) => args[args.length - 1],
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken }) }));
jest.unstable_mockModule("../../../app.js", () => ({ app: {} }));
jest.unstable_mockModule("../../../experiment/delete.js", () => ({ deleteExperiment }));
const { apiDeleteExperiment } = await import("../../../experiment/api/delete.js");

async function request(body = {}, options = {}) {
  const res = makeRes();
  await apiDeleteExperiment(makeReq({
    headers: { authorization: "Bearer firebase-token" },
    body: { experimentID: "EID", intent: "deletePublishedExperiment", ...body },
    ...options,
  }), res);
  return res;
}

beforeEach(() => {
  verifyIdToken.mockReset().mockResolvedValue({ uid: "owner" });
  deleteExperiment.mockReset().mockImplementation(async id => {
    validateExperimentIdentity(id);
    return { success: true, experimentID: id, folderDeleted: false };
  });
});

test("only accepts POST with CORS preflight", async () => {
  expect((await request({}, { method: "OPTIONS" })).statusCode).toBe(204);
  const res = await request({}, { method: "GET" });
  expect(res.statusCode).toBe(405);
  expect(res.headers.Allow).toBe("POST, OPTIONS");
  expect(verifyIdToken).not.toHaveBeenCalled();
});

test("rejects missing Firebase authentication and mismatched UID before deletion", async () => {
  expect((await request({}, { headers: {} })).statusCode).toBe(401);
  expect((await request({ uid: "other" })).statusCode).toBe(403);
  expect(verifyIdToken).toHaveBeenCalledWith("firebase-token");
  expect(deleteExperiment).not.toHaveBeenCalled();
});

test.each([undefined, "factoryReset"])("requires the published-deletion intent rather than %s", async intent => {
  const res = await request({ intent, repoName: "untrusted-repository" });
  expect(res.statusCode).toBe(400);
  expect(res.jsonBody.code).toBe("DELETION_INTENT_REQUIRED");
  expect(deleteExperiment).not.toHaveBeenCalled();
});

test.each([undefined, "../EID", {}])("rejects invalid experiment identity %j", async experimentID => {
  const res = await request({ experimentID });
  expect(res.statusCode).toBe(400);
  expect(res.jsonBody.code).toBe("INVALID_EXPERIMENT_ID");
});

test("passes only the experiment identity and verified owner to deletion", async () => {
  const res = await request({ repoName: "untrusted-repository" });
  expect(res.statusCode).toBe(200);
  expect(res.jsonBody).toMatchObject({ success: true, folderDeleted: false });
  expect(deleteExperiment).toHaveBeenCalledWith("EID", "owner");
});

test("accepts the published experiment identity sent by Express without a top-level id", async () => {
  const res = await request({ experimentID: undefined, publishedExperiment: { experimentID: "EID" } });
  expect(res.statusCode).toBe(200);
  expect(deleteExperiment).toHaveBeenCalledWith("EID", "owner");
});

test("returns 202 for an asynchronous dependency", async () => {
  deleteExperiment.mockResolvedValueOnce({ success: false, pending: true, code: "EXPORTS_PENDING" });
  const res = await request();
  expect(res.statusCode).toBe(202);
  expect(res.jsonBody.code).toBe("EXPORTS_PENDING");
});

test.each([403, 404, 409, 424, 503])("returns the deletion status %s", async status => {
  deleteExperiment.mockRejectedValueOnce(Object.assign(new Error("Deletion unavailable"), { status }));
  expect((await request()).statusCode).toBe(status);
});

test("sanitizes internal errors", async () => {
  deleteExperiment.mockRejectedValueOnce(new Error("Database failure"));
  const res = await request();
  expect(res.statusCode).toBe(500);
  expect(res.jsonBody.message).toBe("Internal server error");
});
