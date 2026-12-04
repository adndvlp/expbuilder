import { getValidToken } from "../../oauth/index.js";
import { canPublishWithStorage, getLegacyStorageFields, getStorageProvider } from "../storage-provider-registry.js";
import { buildProviderFields, ensureProviderFolder } from "./provider-folder.js";

function storageError(message, detail) {
  return Object.assign(new Error(message), { status: 400, detail });
}

export async function prepareExperimentStorage(experiment, providerId, uid, repoName) {
  const registered = getStorageProvider(providerId);
  if (!canPublishWithStorage(registered)) {
    throw storageError("Unknown storage provider", providerId);
  }
  const { id: provider, destination } = registered;

  const token = await getValidToken(provider, uid);
  if (!token.success) {
    throw storageError(`Could not get a valid ${provider} token to create the experiment folder`, token.error);
  }

  const published = experiment.publishedConfiguration?.exportDestination;
  const currentProvider = getStorageProvider(published?.provider ?? experiment.storageProvider);
  const target = await destination.publicationTarget({
    experiment, published, sameProvider: currentProvider?.id === provider,
    uid, token: token.access_token, folderPath: `/ExpBuilder/${repoName}`, componentName: repoName,
  });
  if (target.error) throw storageError(target.error, target.detail);
  const { folderPath, componentName } = target;

  const result = await ensureProviderFolder({
    provider, uid, token: token.access_token, folderPath, componentName,
  });
  if (!result.success) {
    throw storageError(`Could not create the experiment folder in ${provider}`, result.error);
  }

  const fields = buildProviderFields(provider, folderPath, result);
  const folder = destination.createdFolder?.(folderPath, result) ?? result.folder;
  if (typeof folder !== "string" || !folder) {
    throw storageError(`Could not resolve the experiment folder in ${provider}`);
  }

  // Published sessions already carry their own destination. Clear only the
  // experiment's obsolete folder fields when the new publication commits.
  const obsoleteFields = getLegacyStorageFields(provider).filter(key => experiment[key] != null);
  return {
    storageFields: {
      ...Object.fromEntries(obsoleteFields.map(key => [key, null])),
      ...fields,
      storageProvider: provider,
    },
    exportDestination: { provider, owner: experiment.owner ?? uid, folder },
  };
}
