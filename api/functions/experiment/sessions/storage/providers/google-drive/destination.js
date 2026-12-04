import { createDriveFolder } from "../../../services/folders/create-drive.js";
import { deleteDriveFolder } from "../../../services/folders/delete-drive.js";
import { isSafeFolderPath } from "../../../services/folders/helpers.js";
import { lookupFileUrl } from "./file-url.js";

export const googleDriveDestination = {
  legacyFields: ["driveFolderPath", "driveFolderId"],
  createFolder: createDriveFolder,
  lookupFileUrl,
  deleteFolder: deleteDriveFolder,
  validatePath: isSafeFolderPath,
  publicationTarget({ experiment, sameProvider, folderPath, componentName }) {
    return {
      folderPath: (sameProvider && experiment.driveFolderPath) || folderPath,
      componentName,
    };
  },
  buildLegacyFields(folderPath, result) {
    return { driveFolderPath: folderPath, driveFolderId: result.folderId };
  },
  createdFolder(_folderPath, result) {
    return result.folderId;
  },
  readLegacyFolder(record) {
    return record.driveFolderId;
  },
};

