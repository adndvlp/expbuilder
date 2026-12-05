import { jest } from "@jest/globals";
import { makeReq, makeRes } from "../../helpers/firestore-mock.js";
import { makeTransactionalFirestore } from "../../helpers/transactional-firestore.js";

const store = makeTransactionalFirestore();
const callback = jest.fn((req, res) => res.status(200).json({ success: true }));
jest.unstable_mockModule("../../../app.js", () => ({ app: {}, db: store.db }));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: () => ({ verifyIdToken: async () => ({ uid: "account" }) }),
}));
jest.unstable_mockModule("firebase-functions/v2/https", () => ({
  onRequest: (...args) => args.at(-1),
}));
jest.unstable_mockModule("../../../oauth/api/callbacks/google-drive.js", () => ({
  googleDriveOAuthCallback: callback,
}));

const { createOAuthState } = await import("../../../oauth/state-service.js");
const { getStorageProviders, disconnectStorageProvider, storageOAuthCallback } =
  await import("../../../oauth/api/storage-connections.js");

const env = { ...process.env };
const headers = { authorization: "Bearer firebase-token" };
beforeEach(() => {
  store.reset();
  callback.mockClear();
  process.env = { ...env, GOOGLE_DRIVE_CLIENT_ID: "drive-public", GOOGLE_DRIVE_CLIENT_SECRET: "drive-secret",
    FUNCTIONS_EMULATOR: "true" };
  store.records.set("users/account", {
    googleDriveTokens: { access_token: "drive-token", refresh_token: "refresh-secret" },
    githubTokens: { access_token: "github-token" },
    osfToken: "osf-manual", osfTokenValid: true, osfProjectId: "project",
  });
  store.records.set("users/other", { googleDriveTokens: { access_token: "other-token" } });
});
afterAll(() => { process.env = env; });

test("the active account receives connection states and public OAuth metadata only", async () => {
  const res = makeRes();
  await getStorageProviders(makeReq({ method: "GET", headers }), res);
  expect(res.statusCode).toBe(200);
  expect(res.jsonBody).toMatchObject({ githubConnected: true, providers: expect.arrayContaining([
    expect.objectContaining({ id: "googledrive", clientId: "drive-public", configured: true,
      connected: true, publishable: true, actions: ["oauth", "disconnect"] }),
    expect.objectContaining({ id: "osf", connected: true, actions: expect.arrayContaining(["manual-token"]) }),
  ]) });
  expect(JSON.stringify(res.jsonBody)).not.toMatch(/drive-secret|drive-token|refresh-secret|github-token|osf-manual|other-token/);
});

test("a signed-out request cannot read the catalog", async () => {
  const res = makeRes();
  await getStorageProviders(makeReq({ method: "GET" }), res);
  expect(res.statusCode).toBe(401);
});

test("disconnect requires the owner and preserves another account", async () => {
  const denied = makeRes();
  await disconnectStorageProvider(makeReq({ method: "POST", headers, body: { provider: "googledrive", uid: "other" } }), denied);
  expect(denied.statusCode).toBe(403);

  const res = makeRes();
  await disconnectStorageProvider(makeReq({ method: "POST", headers, body: { provider: "osf" } }), res);
  expect(res.statusCode).toBe(200);
  expect(store.records.get("users/account")).toMatchObject({ osfTokens: null, osfToken: null, osfTokenValid: false, osfProjectId: null,
    googleDriveTokens: { access_token: "drive-token" } });
  expect(store.records.get("users/other")).toMatchObject({ googleDriveTokens: { access_token: "other-token" } });
});

test("the generic callback dispatches only to the provider in the signed state", async () => {
  const wrong = await createOAuthState("account", "dropbox");
  const denied = makeRes();
  await storageOAuthCallback(makeReq({ method: "GET", query: { provider: "googledrive", state: wrong } }), denied);
  expect(denied.statusCode).toBe(400);
  expect(callback).not.toHaveBeenCalled();

  const state = await createOAuthState("account", "googledrive");
  const req = makeReq({ method: "GET", query: { provider: "googledrive", code: "authorization-code", state, response: "json" } });
  const res = makeRes();
  await storageOAuthCallback(req, res);
  expect(res.statusCode).toBe(200);
  expect(req.storageOAuthResponse).toBe("json");
  expect(callback).toHaveBeenCalledWith(req, res, expect.objectContaining({ uid: "account" }));
});
