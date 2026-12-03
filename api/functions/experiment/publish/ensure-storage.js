import { db } from "../../app.js";
import { getValidToken } from "../../oauth/index.js";
import { ensureExpBuilderProject } from "../../oauth/providers/osf/project-init.js";
import { resolveFolderIdentifier } from "../sessions/finalization/storage-file.js";
import { buildProviderFields, ensureProviderFolder } from "./provider-folder.js";

const providerFields = {
  googledrive: ["driveFolderPath", "driveFolderId"],
  dropbox: ["dropboxFolder"],
  osf: ["osfComponentId", "osfUploadLink"],
};

function storageError(message, detail) {
  return Object.assign(new Error(message), { status: 400, detail });
}

async function resolveOsfProject(uid, token, allowSetup) {
  const userRef = db.collection("users").doc(uid);
  const user = await userRef.get();
  const project = user.data()?.osfProjectId;
  if (project) return project;
  if (!allowSetup || !user.exists) return null;

  const projectId = await ensureExpBuilderProject(token);
  if (projectId) await userRef.update({ osfProjectId: projectId });
  return projectId;
}

export async function prepareExperimentStorage(experiment, provider, uid, repoName) {
  if (!Object.hasOwn(providerFields, provider)) {
    throw storageError("Unknown storage provider", provider);
  }

  const token = await getValidToken(provider, uid);
  if (!token.success) {
    throw storageError(`Could not get a valid ${provider} token to create the experiment folder`, token.error);
  }

  const published = experiment.publishedConfiguration?.exportDestination;
  const currentProvider = published?.provider ?? experiment.storageProvider;
  const sameProvider = currentProvider === provider;
  let folderPath = `/ExpBuilder/${repoName}`;
  let componentName = repoName;
  if (provider === "googledrive" && sameProvider) {
    folderPath = experiment.driveFolderPath || folderPath;
  } else if (provider === "dropbox" && sameProvider) {
    folderPath = published?.folder || experiment.dropboxFolder || folderPath;
  } else if (provider === "osf") {
    folderPath = await resolveOsfProject(uid, token.access_token, !sameProvider);
    if (!folderPath && sameProvider) {
      throw storageError("Could not create the experiment folder in osf", "OSF project not found. Connect your OSF account and try again.");
    }
    if (!folderPath) {
      throw storageError("Could not resolve OSF projectId for user", "Connect your OSF account or use an existing OSF project.");
    }
    if (sameProvider) componentName = experiment.title || repoName;
  }

  const result = await ensureProviderFolder({
    provider, uid, token: token.access_token, folderPath, componentName,
  });
  if (!result.success) {
    throw storageError(`Could not create the experiment folder in ${provider}`, result.error);
  }

  const fields = buildProviderFields(provider, folderPath, result);
  if (!resolveFolderIdentifier(provider, fields)) {
    throw storageError(`Could not resolve the experiment folder in ${provider}`);
  }

  // Published sessions already carry their own destination. Clear only the
  // experiment's obsolete folder fields when the new publication commits.
  const obsoleteFields = Object.entries(providerFields)
    .filter(([name]) => name !== provider)
    .flatMap(([, keys]) => keys.filter(key => experiment[key] != null));
  return {
    ...Object.fromEntries(obsoleteFields.map(key => [key, null])),
    ...fields,
    storageProvider: provider,
  };
}
