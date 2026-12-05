import { jest, describe, test, expect } from "@jest/globals";

const onSessionConnectionWritten = jest.fn(), enqueueSessionTimeout = jest.fn();
const reconcilePendingSessions = jest.fn();
jest.unstable_mockModule('../../experiment/sessions/reconciliation/functions.js', () => ({ reconcilePendingSessions }));
jest.unstable_mockModule('../../experiment/sessions/lifecycle/presence.js', () => ({ onSessionConnectionWritten }));
jest.unstable_mockModule('../../experiment/sessions/timeout/functions.js', () => ({ enqueueSessionTimeout }));
const apiData = jest.fn();
const apiDataComplete = jest.fn();
const finalizeDisconnectedSessions = jest.fn();
const processSessionTimeout = jest.fn();
const enqueueSessionExport = jest.fn(), processSessionExportTask = jest.fn();
jest.unstable_mockModule('../../experiment/sessions/export/functions.js', () => ({ enqueueSessionExport, processSessionExportTask }));
const publishExperiment = jest.fn();
const apiDeleteExperiment = jest.fn();
const apiCondition = jest.fn();
const dropboxOAuthCallback = jest.fn();
const githubOAuthCallback = jest.fn();
const googleDriveOAuthCallback = jest.fn();
const osfOAuthCallback = jest.fn();
const osfManage = jest.fn();
const createOAuthStateEndpoint = jest.fn();
const getOAuthClientIds = jest.fn();
const getStorageProviders = jest.fn(), disconnectStorageProvider = jest.fn(), storageOAuthCallback = jest.fn();
const uploadParticipantFile = jest.fn();
const mockSetGlobalOptions = jest.fn();

jest.unstable_mockModule("../../experiment/sessions/index.js", () => ({
  apiData,
  apiDataComplete,
  finalizeDisconnectedSessions,
}));
jest.unstable_mockModule("../../experiment/sessions/timeout/tasks.js", () => ({
  processSessionTimeout,
}));
jest.unstable_mockModule("../../experiment/index.js", () => ({
  publishExperiment,
  apiDeleteExperiment,
}));
jest.unstable_mockModule("../../experiment/api/condition.js", () => ({
  apiCondition,
}));
jest.unstable_mockModule("../../oauth/api/callbacks/dropbox.js", () => ({
  dropboxOAuthCallback,
}));
jest.unstable_mockModule("../../oauth/api/callbacks/github.js", () => ({
  githubOAuthCallback,
}));
jest.unstable_mockModule("../../oauth/api/callbacks/google-drive.js", () => ({
  googleDriveOAuthCallback,
}));
jest.unstable_mockModule("../../oauth/api/callbacks/osf.js", () => ({
  osfOAuthCallback,
}));
jest.unstable_mockModule("../../oauth/api/osf-manage.js", () => ({
  osfManage,
}));
jest.unstable_mockModule("../../oauth/api/state.js", () => ({
  createOAuthStateEndpoint,
}));
jest.unstable_mockModule("../../oauth/api/public-client-ids.js", () => ({
  getOAuthClientIds,
}));
jest.unstable_mockModule("../../oauth/api/storage-connections.js", () => ({
  getStorageProviders, disconnectStorageProvider, storageOAuthCallback,
}));
jest.unstable_mockModule("../../experiment/participant-files/api/upload.js", () => ({
  uploadParticipantFile,
}));
jest.unstable_mockModule("firebase-functions/v2", () => ({
  setGlobalOptions: mockSetGlobalOptions,
}));

const { readFileSync } = await import("node:fs");
const { dirname, join } = await import("node:path");
const { fileURLToPath } = await import("node:url");

const entrypoints = await import("../../index.js");
const functionsYamlText = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../functions.yaml"),
  "utf8",
);
const functionsYamlEndpoints = [
  ...functionsYamlText
    .split("endpoints:\n")[1]
    .matchAll(/^ {2}([A-Za-z0-9_]+):$/gm),
].map((match) => match[1]);

describe("functions/index.js", () => {
  test("sets global function options and re-exports public Cloud Functions", () => {
    expect(mockSetGlobalOptions).toHaveBeenCalledWith({ maxInstances: 5 });
    expect(entrypoints).toMatchObject({
      apiData,
      apiDataComplete,
      apiDeleteExperiment,
      apiCondition,
      finalizeDisconnectedSessions,
      processSessionTimeout,
      onSessionConnectionWritten, enqueueSessionTimeout, reconcilePendingSessions,
      enqueueSessionExport, processSessionExportTask,
      dropboxOAuthCallback,
      githubOAuthCallback,
      publishExperiment,
      googleDriveOAuthCallback,
      osfManage,
      osfOAuthCallback,
      createOAuthStateEndpoint,
      getOAuthClientIds,
      getStorageProviders,
      disconnectStorageProvider,
      storageOAuthCallback,
      uploadParticipantFile,
    });
    expect(entrypoints).not.toHaveProperty('reconcilePendingSessionTimeouts');
    expect(entrypoints).not.toHaveProperty('reconcilePendingSessionExports');
    expect(functionsYamlEndpoints.sort()).toEqual(
      [
        "apiData",
        "apiDataComplete",
        "apiDeleteExperiment",
        "apiCondition",
        "finalizeDisconnectedSessions",
        "processSessionTimeout",
        "onSessionConnectionWritten", "enqueueSessionTimeout", "reconcilePendingSessions",
        'enqueueSessionExport', 'processSessionExportTask',
        "dropboxOAuthCallback",
        "githubOAuthCallback",
        "publishExperiment",
        "googleDriveOAuthCallback",
        "osfManage",
        "osfOAuthCallback",
        "createOAuthStateEndpoint",
        "getOAuthClientIds",
        "getStorageProviders",
        "disconnectStorageProvider",
        "storageOAuthCallback",
        "uploadParticipantFile",
      ].sort(),
    );
  });
});
