import { resolveFolderIdentifier } from "../finalization/storage-file.js";

const providers = new Set(["googledrive", "dropbox", "osf"]);

export function resolveRecordedStorageDestination(record, owner) {
  const stored = record.exportDestination ?? record.configuration?.exportDestination;
  const providerId = stored?.provider ?? record.storageProvider;
  const provider = providerId === "google-drive" ? "googledrive" : providerId;
  if (!providers.has(provider) || (stored?.owner && stored.owner !== owner)) return null;

  let folder = stored?.folder ?? resolveFolderIdentifier(provider, record);
  if (provider === "osf" && typeof folder === "string" && /^[A-Za-z0-9]+$/.test(folder)) {
    folder = resolveFolderIdentifier(provider, { osfComponentId: folder });
  }
  if (typeof folder !== "string" || !folder) return null;

  return { provider, owner, folder, ...(stored?.name && { name: stored.name }) };
}
