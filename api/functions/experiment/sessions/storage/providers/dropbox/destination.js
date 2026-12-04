import { createDropboxFolder } from "../../../services/folders/create-dropbox.js";
import { deleteDropboxFolder } from "../../../services/folders/delete-dropbox.js";
import { isSafeFolderPath } from "../../../services/folders/helpers.js";
import { lookupFileUrl } from "./file-url.js";

export const dropboxDestination = {
  legacyFields: ["dropboxFolder"],
  createFolder: createDropboxFolder,
  lookupFileUrl,
  deleteFolder: deleteDropboxFolder,
  validatePath: isSafeFolderPath,
  publicationTarget({ experiment, published, sameProvider, folderPath, componentName }) {
    return {
      folderPath: (sameProvider && (published?.folder || experiment.dropboxFolder)) || folderPath,
      componentName,
    };
  },
  buildLegacyFields(folderPath) {
    return { dropboxFolder: folderPath };
  },
  createdFolder(folderPath) {
    return folderPath;
  },
  readLegacyFolder(record) {
    return record.dropboxFolder;
  },
};

