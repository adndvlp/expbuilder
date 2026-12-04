import { getStorageProvider } from "../experiment/storage-provider-registry.js";

export function getTokenProvider(provider) {
  return getStorageProvider(provider)?.credentials ?? null;
}
