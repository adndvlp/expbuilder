import { getStorageProvider } from "../storage-provider-registry.js";

export function getParticipantFileProvider(provider) {
  return getStorageProvider(provider)?.participantFiles ?? null;
}
