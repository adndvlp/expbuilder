import { jest } from "@jest/globals";
import fetchMock from "../../helpers/fetch-mock.js";
import { makeReq, makeRes } from "../../helpers/firestore-mock.js";
import { makeTransactionalFirestore } from "../../helpers/transactional-firestore.js";

const store = makeTransactionalFirestore();
const getValidToken = jest.fn();
const experimentPath = "experiments/EID";
const owner = "owner";
const dropbox = { provider: "dropbox", owner, folder: "/original" };
const drive = { provider: "googledrive", owner, folder: "new-drive-folder" };
const file = { name: "answer.txt", data: "data:text/plain;base64,YW5zd2Vy", type: "text/plain", size: 6 };

jest.unstable_mockModule("firebase-functions/v2/https", () => ({ onRequest: (_options, handler) => handler }));
jest.unstable_mockModule("../../../app.js", () => ({ db: store.db }));
jest.unstable_mockModule("../../../oauth/index.js", () => ({ getValidToken }));
const { uploadParticipantFile } = await import("../../../experiment/participant-files/api/upload.js");

function setSession(sessionId, destination, data = {}) {
  store.records.set(`${experimentPath}/sessions/${sessionId}`, {
    experimentID: "EID", sessionId, sessionProtocolVersion: 3, exportDestination: destination, ...data,
  });
}

async function upload(sessionId, overrides) {
  const res = makeRes();
  await uploadParticipantFile(makeReq({ body: { experimentID: "EID", sessionId, files: [file], ...overrides } }), res);
  return res;
}

function simulateDropboxAndDrive() {
  fetchMock.__setRouter(async (value, options) => {
    const url = new URL(value);
    if (url.hostname.includes("dropbox")) {
      expect(options.headers.Authorization).toBe("Bearer dropbox-token");
      return url.pathname.endsWith("/upload")
        ? { status: 200, body: { path_lower: "/original/participant-files/answer.txt" } }
        : { status: 200, body: { url: "https://dropbox.test/answer" } };
    }
    expect(options.headers.Authorization).toBe("Bearer googledrive-token");
    if (url.pathname.startsWith("/upload/")) {
      expect(options.body).toContain('"parents":["new-drive-attachments"]');
      return { status: 200, body: { webViewLink: "https://drive.test/answer" } };
    }
    expect(url.searchParams.get("q")).toContain("'new-drive-folder' in parents");
    return { status: 200, body: { files: [{ id: "new-drive-attachments" }] } };
  });
}

beforeEach(() => {
  store.reset();
  fetchMock.__reset();
  getValidToken.mockReset().mockImplementation(async provider => ({ success: true, access_token: `${provider}-token` }));
  store.records.set(experimentPath, {
    owner, storageProvider: "googledrive", driveFolderId: drive.folder,
    publishedConfiguration: { storageProvider: drive.provider, exportDestination: drive },
  });
});

test("sessions from either side of a provider change keep their own attachment folders and links", async () => {
  setSession("before", dropbox);
  setSession("after", drive);
  simulateDropboxAndDrive();
  const historical = `${experimentPath}/session_metadata/before/participant_files/historical`;
  store.records.set(historical, { originalName: "earlier.txt", url: "https://dropbox.test/earlier" });

  expect((await upload("before", { storageProvider: "googledrive", folder: "other-folder" })).jsonBody)
    .toEqual({ fileUrl: "https://dropbox.test/answer", fileUrls: ["https://dropbox.test/answer"], count: 1 });
  expect((await upload("after")).jsonBody.fileUrl).toBe("https://drive.test/answer");
  expect(getValidToken.mock.calls).toEqual([["dropbox", owner], ["googledrive", owner]]);
  const [dropboxUpload] = fetchMock.__getCalls();
  expect(JSON.parse(dropboxUpload.options.headers["Dropbox-API-Arg"]).path).toMatch(/^\/original\/participant-files\/before_/);
  expect(store.records.get(historical).url).toBe("https://dropbox.test/earlier");

  const entries = [...store.records.entries()].filter(([key]) => key.includes("/participant_files/"));
  expect(entries).toEqual(expect.arrayContaining([
    [expect.stringContaining("/session_metadata/before/participant_files/"), expect.objectContaining({ sessionId: "before", url: "https://dropbox.test/answer" })],
    [expect.stringContaining("/session_metadata/after/participant_files/"), expect.objectContaining({ sessionId: "after", url: "https://drive.test/answer" })],
  ]));
});

test("an upload without a session uses the published destination and is recorded under _unlinked", async () => {
  store.records.get(experimentPath).publishedConfiguration = { storageProvider: dropbox.provider, exportDestination: dropbox };
  simulateDropboxAndDrive();

  expect((await upload()).jsonBody.fileUrl).toBe("https://dropbox.test/answer");
  expect(getValidToken).toHaveBeenCalledWith("dropbox", owner);
  expect([...store.records.entries()]).toEqual(expect.arrayContaining([
    [expect.stringContaining("/session_metadata/_unlinked/participant_files/"), expect.objectContaining({ sessionId: null, url: "https://dropbox.test/answer" })],
  ]));
});

test("invalid, mismatched and unrecorded linked destinations stop before requesting storage credentials", async () => {
  store.records.set("experiments/OTHER/sessions/foreign", { exportDestination: dropbox });
  setSession("different", dropbox, { experimentID: "OTHER" });
  setSession("no-destination", undefined);
  expect((await upload("other/session")).statusCode).toBe(400);
  expect((await upload("foreign")).statusCode).toBe(404);
  expect((await upload("different")).statusCode).toBe(404);
  expect((await upload("no-destination")).jsonBody.code).toBe("STORAGE_DESTINATION_UNAVAILABLE");
  expect(getValidToken).not.toHaveBeenCalled();
  expect(fetchMock.__getCalls()).toHaveLength(0);
});

test("read-only OSF reports the original provider's rejection without falling back to Drive", async () => {
  setSession("osf", { provider: "osf", owner, folder: "abc123" });
  fetchMock.__setMockResponses([
    { status: 200, body: { data: [{ attributes: { name: "participant-files", kind: "folder" }, links: {
      upload: "https://files.osf.io/v1/resources/abc123/providers/osfstorage/attachments/",
    } }] } },
    { status: 403, body: "Project is read-only" },
  ]);

  const response = await upload("osf");
  expect(response.statusCode).toBe(424);
  expect(response.jsonBody).toMatchObject({ code: "STORAGE_WRITE_REJECTED", retryable: false, error: expect.stringContaining("OSF") });
  expect(getValidToken.mock.calls).toEqual([["osf", owner]]);
  expect(fetchMock.__getCalls()[1].url).toContain("/resources/abc123/");
  expect([...store.records.keys()].filter(key => key.includes("participant_files"))).toHaveLength(0);
});

test("an unavailable original Drive folder stops the upload before any file request", async () => {
  setSession("drive", { provider: "googledrive", owner, folder: "old-drive-folder" });
  fetchMock.__setMockResponses([{ status: 404, body: {} }]);

  const response = await upload("drive");
  expect(response.statusCode).toBe(424);
  expect(response.jsonBody.code).toBe("STORAGE_WRITE_REJECTED");
  const calls = fetchMock.__getCalls();
  expect(calls).toHaveLength(1);
  expect(new URL(calls[0].url).searchParams.get("q")).toContain("'old-drive-folder' in parents");
});
