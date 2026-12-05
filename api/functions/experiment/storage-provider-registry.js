import dropboxCredentials from "../oauth/providers/dropbox/index.js";
import googleDriveCredentials from "../oauth/providers/google-drive/index.js";
import osfCredentials from "../oauth/providers/osf/index.js";
import * as dropboxFiles from "./participant-files/providers/dropbox/index.js";
import * as googleDriveFiles from "./participant-files/providers/google-drive/index.js";
import * as osfFiles from "./participant-files/providers/osf/index.js";
import { dropboxExportAdapter } from "./sessions/export/providers/dropbox.js";
import { googleDriveExportAdapter } from "./sessions/export/providers/google-drive.js";
import { osfExportAdapter } from "./sessions/export/providers/osf.js";
import { dropboxDestination } from "./sessions/storage/providers/dropbox/destination.js";
import * as dropboxSessions from "./sessions/storage/providers/dropbox/index.js";
import { googleDriveDestination } from "./sessions/storage/providers/google-drive/destination.js";
import * as googleDriveSessions from "./sessions/storage/providers/google-drive/index.js";
import { osfDestination } from "./sessions/storage/providers/osf/destination.js";
import * as osfSessions from "./sessions/storage/providers/osf/index.js";

const providers = [
  {
    id: googleDriveCredentials.id,
    aliases: ["google-drive"],
    name: "Google Drive",
    credentials: googleDriveCredentials,
    destination: googleDriveDestination,
    createCsvAdapter: googleDriveExportAdapter,
    participantFiles: googleDriveFiles,
    sessions: googleDriveSessions,
  },
  {
    id: dropboxCredentials.id,
    aliases: [],
    name: "Dropbox",
    credentials: dropboxCredentials,
    destination: dropboxDestination,
    createCsvAdapter: dropboxExportAdapter,
    participantFiles: dropboxFiles,
    sessions: dropboxSessions,
  },
  {
    id: osfCredentials.id,
    aliases: [],
    name: "OSF",
    credentials: osfCredentials,
    destination: osfDestination,
    createCsvAdapter: osfExportAdapter,
    participantFiles: osfFiles,
    sessions: osfSessions,
  },
];

const providersById = new Map();
for (const provider of providers) {
  for (const id of [provider.id, ...provider.aliases]) {
    providersById.set(id, provider);
  }
}

export function getStorageProvider(id) {
  return providersById.get(id) ?? null;
}

export function listStorageProviders() {
  return providers.slice();
}

export function canPublishWithStorage(provider) {
  return Boolean(provider?.credentials && provider.destination?.publicationTarget
    && provider.destination.createFolder && provider.createCsvAdapter && provider.participantFiles?.uploadFile);
}

export function getLegacyStorageFields(exceptProvider) {
  return providers
    .filter(({ id }) => id !== exceptProvider)
    .flatMap(({ destination }) => destination?.legacyFields ?? []);
}
