import MESSAGES from "../../api/messages.js";
import { resolveSessionFolder } from "../storage/destination.js";

export function getSessionFolderIdentifier(exp_data) {
  return resolveSessionFolder(exp_data.storageProvider || "googledrive", exp_data) ?? null;
}

export function getInvalidTokenMessage(storageProvider) {
  if (storageProvider === "dropbox") {
    return MESSAGES.INVALID_DROPBOX_TOKEN;
  }
  if (storageProvider === "osf") {
    return MESSAGES.INVALID_OSF_TOKEN;
  }
  return MESSAGES.INVALID_GOOGLE_DRIVE_TOKEN;
}
