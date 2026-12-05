import { jest } from "@jest/globals";
import { base, hash, providerHttp, request, resetTokenResolver, setTokenResolver, setup, store } from "./export-test-harness.js";

jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: () => ({ verifyIdToken: async uid => ({ uid }) }),
}));

const csv = "trial_type,response\ntest,A";
const destination = { provider: "dropbox", owner: "owner", folder: "/original", name: "EID_S1.csv" };
const resource = { provider: "dropbox", path: "/original/EID_S1.csv", id: "id:original" };
const download = (uid = "owner", body = {}) => request(
  { action: "download", ...body }, uid ? { authorization: `Bearer ${uid}` } : {},
);

function dropboxResponse(content = csv) {
  return new Response(content, {
    headers: { "Dropbox-API-Result": JSON.stringify({ id: resource.id, rev: "r1" }) },
  });
}

beforeEach(() => {
  setup("googledrive");
  resetTokenResolver();
  store.records.set(base, {
    ...store.records.get(base),
    exportDestination: destination,
    exportReceipt: { resource, csvHash: hash(csv), revision: 1, eventCount: 1 },
    exportRequestedRevision: 1,
    exportStatus: "confirmed",
  });
});

test("the authenticated owner can download the confirmed Dropbox CSV when the experiment uses Drive", async () => {
  providerHttp.mockResolvedValueOnce(dropboxResponse());
  const resolveToken = jest.fn(async () => ({ success: true, access_token: "dropbox-token" }));
  setTokenResolver(resolveToken);

  const response = await download();

  expect(response.statusCode).toBe(200);
  expect(response.sentBody).toBe(csv);
  expect(response.headers).toMatchObject({
    "Content-Type": "text/csv",
    "Content-Disposition": 'attachment; filename="EID_S1.csv"',
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "no-store",
  });
  expect(resolveToken).toHaveBeenCalledWith("dropbox", "owner");
  expect(providerHttp).toHaveBeenCalledWith(expect.stringContaining("dropbox"), expect.objectContaining({
    method: "POST",
    headers: expect.objectContaining({ "Dropbox-API-Arg": '{"path":"/original/EID_S1.csv"}' }),
  }));
});

test("the route rejects anonymous users, other users and experiments without an owner", async () => {
  expect((await download(null)).statusCode).toBe(401);
  expect((await download("other")).statusCode).toBe(403);
  delete store.records.get("experiments/EID").owner;
  expect((await download()).statusCode).toBe(403);
  expect(providerHttp).not.toHaveBeenCalled();
});

test("invalid or mismatched session identities and missing destinations cannot trigger a provider read", async () => {
  expect((await download("owner", { sessionId: "other/session" })).statusCode).toBe(400);
  expect((await download("owner", { sessionId: "missing" })).statusCode).toBe(404);
  store.records.get(base).experimentID = "other";
  expect((await download()).jsonBody.code).toBe("CSV_REFERENCE_MISSING");
  store.records.set(base, { experimentID: "EID", sessionId: "S1", lifecycle: "completed" });
  expect((await download()).jsonBody.code).toBe("CSV_REFERENCE_MISSING");
  expect(providerHttp).not.toHaveBeenCalled();
});

test("a newer export revision pending confirmation returns 409 without serving the older CSV", async () => {
  store.records.get(base).exportRequestedRevision = 2;
  const response = await download();
  expect(response.statusCode).toBe(409);
  expect(response.jsonBody.code).toBe("CSV_PENDING");
  expect(providerHttp).not.toHaveBeenCalled();
});

test("a missing CSV and a CSV with changed content have different errors", async () => {
  providerHttp
    .mockResolvedValueOnce(new Response(JSON.stringify({ error_summary: "path/not_found/..." }), { status: 409 }))
    .mockResolvedValueOnce(dropboxResponse("changed"));
  const missing = await download();
  expect(missing.statusCode).toBe(404);
  expect(missing.jsonBody.code).toBe("CSV_NOT_FOUND");
  const changed = await download();
  expect(changed.statusCode).toBe(409);
  expect(changed.jsonBody.code).toBe("CSV_UNVERIFIED");
  expect(changed.sentBody).toBeNull();
});

test("the original provider's credentials and temporary errors have distinct responses", async () => {
  setTokenResolver(jest.fn().mockResolvedValueOnce({ success: false }).mockResolvedValue({ success: true, access_token: "tok" }));
  const expired = await download();
  expect(expired.statusCode).toBe(424);
  expect(expired.jsonBody.code).toBe("STORAGE_RECONNECT_REQUIRED");
  providerHttp.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const unavailable = await download();
  expect(unavailable.statusCode).toBe(503);
  expect(unavailable.jsonBody.code).toBe("STORAGE_UNAVAILABLE");
});

test("a historical OSF component can be read without using the currently selected provider", async () => {
  store.records.set(base, { configuration: { exportDestination: { provider: "osf", owner: "owner", folder: "abc12" } } });
  providerHttp.mockResolvedValueOnce(new Response(JSON.stringify({
    data: [{ id: "osf-file", attributes: { name: "EID_S1.csv" }, links: {
      upload: "https://files.osf.io/file/upload", download: "https://files.osf.io/file/download",
    } }],
  }))).mockResolvedValueOnce(new Response(csv));
  const response = await download();
  expect(response.statusCode).toBe(200);
  expect(response.sentBody).toBe(csv);
  expect(providerHttp.mock.calls[0][0]).toContain("files.osf.io/v1/resources/abc12/providers/osfstorage/");
  expect(providerHttp.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
});
