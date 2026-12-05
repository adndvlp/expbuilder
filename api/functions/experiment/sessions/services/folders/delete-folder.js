import { getStorageProvider } from "../../../storage-provider-registry.js";

export async function deleteFolder(provider, token, folderPath) {
  const destination = getStorageProvider(provider)?.destination;
  if (!destination?.deleteFolder) return { success: false, errorText: "Unknown provider" };
  if (destination.validatePath && !destination.validatePath(folderPath)) {
    return {
      success: false,
      errorCode: 400,
      errorText: "Invalid folderPath: contains unsafe characters or traversal",
    };
  }

  try {
    return await destination.deleteFolder(token, folderPath);
  } catch (error) {
    return { success: false, errorText: error.message };
  }
}
