import { ensureExpBuilderProject } from "../../../../../oauth/providers/osf/project-init.js";
import { createOsfFolder } from "../../../services/folders/create-osf.js";
import { deleteOsfFolder } from "../../../services/folders/delete-osf.js";
import { lookupFileUrl } from "./file-url.js";
import { getOsfComponentId } from "./reference.js";

function uploadLink(componentId) {
  return `https://files.osf.io/v1/resources/${componentId}/providers/osfstorage/`;
}

async function getUserRef(uid) {
  const { db } = await import("../../../../../app.js");
  return db.collection("users").doc(uid);
}

export const osfDestination = {
  legacyFields: ["osfComponentId", "osfUploadLink"],
  createFolder: createOsfFolder,
  lookupFileUrl,
  deleteFolder: deleteOsfFolder,
  async publicationTarget({ experiment, sameProvider, uid, token, componentName }) {
    const userRef = await getUserRef(uid);
    const user = await userRef.get();
    let projectId = user.data()?.osfProjectId;
    if (!projectId && !sameProvider && user.exists) {
      projectId = await ensureExpBuilderProject(token);
      if (projectId) await userRef.update({ osfProjectId: projectId });
    }
    if (!projectId) {
      return sameProvider
        ? {
            error: "Could not create the experiment folder in osf",
            detail: "OSF project not found. Connect your OSF account and try again.",
          }
        : {
            error: "Could not resolve OSF projectId for user",
            detail: "Connect your OSF account or use an existing OSF project.",
          };
    }
    return {
      folderPath: projectId,
      componentName: (sameProvider && experiment.title) || componentName,
    };
  },
  async legacyCreationPath(uid, folderPath) {
    const ref = await getUserRef(uid);
    const user = await ref.get();
    return (user.exists && user.data()?.osfProjectId) || folderPath;
  },
  buildLegacyFields(_folderPath, result) {
    return {
      osfComponentId: result.folderId ?? null,
      osfUploadLink: result.uploadLink ?? null,
    };
  },
  createdFolder(_folderPath, result) {
    return result.uploadLink || (result.folderId ? uploadLink(result.folderId) : null);
  },
  readLegacyFolder(record) {
    return record.osfUploadLink || (record.osfComponentId ? uploadLink(record.osfComponentId) : null);
  },
  normalizeFolder(folder) {
    const componentId = getOsfComponentId(folder);
    return componentId && componentId === folder ? uploadLink(componentId) : folder;
  },
  readSessionFolder(record, folder) {
    return getOsfComponentId(folder ?? (record.osfComponentId || record.osfUploadLink));
  },
};

