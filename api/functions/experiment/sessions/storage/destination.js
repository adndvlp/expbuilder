import { getStorageProvider } from "../../storage-provider-registry.js";

export function resolveFolderIdentifier(provider, record, storedFolder) {
  const destination = getStorageProvider(provider)?.destination;
  const folder = storedFolder ?? destination?.readLegacyFolder?.(record);
  return destination?.normalizeFolder ? destination.normalizeFolder(folder) : folder;
}

export function resolveSessionFolder(provider, record, storedFolder) {
  const destination = getStorageProvider(provider)?.destination;
  if (destination?.readSessionFolder) {
    return destination.readSessionFolder(record, storedFolder);
  }
  return resolveFolderIdentifier(provider, record, storedFolder);
}

export function resolveRecordedStorageDestination(record, owner) {
  const stored = record.exportDestination ?? record.configuration?.exportDestination;
  const provider = getStorageProvider(stored?.provider ?? record.storageProvider)?.id;
  if (!provider || (stored?.owner && stored.owner !== owner)) return null;

  const folder = resolveFolderIdentifier(provider, record, stored?.folder);
  if (typeof folder !== "string" || !folder) return null;

  return { provider, owner, folder, ...(stored?.name && { name: stored.name }) };
}

export function resolveHistoricalStorageDestination(experiment, session) {
  const recorded = resolveRecordedStorageDestination(session, experiment.owner);
  if (recorded) return recorded;

  // Once a publication has a confirmed destination, its current folder is
  // not evidence of where an older session originally wrote.
  if (session.exportDestination || session.configuration?.exportDestination
      || session.sessionProtocolVersion >= 3 || experiment.publishedConfiguration) return null;

  const experimentProvider = getStorageProvider(experiment.storageProvider || "googledrive");
  if (!experimentProvider) return null;
  if (session.storageProvider && getStorageProvider(session.storageProvider) !== experimentProvider) return null;
  return resolveRecordedStorageDestination({ ...experiment, storageProvider: experimentProvider.id }, experiment.owner);
}
