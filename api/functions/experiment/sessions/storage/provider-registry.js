import { getStorageProvider } from "../../storage-provider-registry.js";

export function getSessionStorageProvider(provider) {
  return getStorageProvider(provider)?.sessions ?? null;
}
