import { getStorageProvider } from "../../../storage-provider-registry.js";

export async function createFolder(
  provider,
  token,
  folderPath,
  componentName = "Data",
) {
  const destination = getStorageProvider(provider)?.destination;
  if (!destination?.createFolder) return { success: false, errorText: "Unknown provider" };
  if (destination.validatePath && !destination.validatePath(folderPath)) {
    return {
      success: false,
      errorCode: 400,
      errorText: "Invalid folderPath: contains unsafe characters or traversal",
    };
  }

  try {
    return await destination.createFolder(token, folderPath, componentName);
  } catch (error) {
    return { success: false, errorText: error.message };
  }
}
