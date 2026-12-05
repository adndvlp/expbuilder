import { auth } from "./firebase";
import type { PublicFirebaseConfig } from "./serverConnection";
import { getIntegration } from "./integrations";

export type OAuthProviderKey = string;

export async function getProviderClientId(
  provider: OAuthProviderKey,
): Promise<string | null> {
  const integration = getIntegration(provider);
  if (!integration) return null;
  const electronApi = window.electron;
  if (electronApi?.readOauthConfig) {
    try {
      const config = await electronApi.readOauthConfig();
      const fromSettings = config?.[`${integration.key}ClientId`] || null;
      if (fromSettings) return fromSettings;
    } catch {
      return null;
    }
  } else {
    const fromEnv = import.meta.env[`VITE_${integration.envPrefix}_CLIENT_ID`] || null;
    if (fromEnv) return fromEnv;
  }
  // Members on a shared server never see the operator's Settings screen:
  // fall back to the public client IDs served by their own backend.
  return getBackendProviderClientId(integration.id);
}

export async function getBackendProjectId(): Promise<string | null> {
  const electronApi = window.electron;
  if (electronApi?.readFirebaseConfig) {
    try {
      const config = await electronApi.readFirebaseConfig();
      if (config?.projectId) return config.projectId;
    } catch {
      return null;
    }
  }
  return import.meta.env.VITE_FIREBASE_PROJECT_ID || null;
}

/**
 * Full Firebase web config of the ACTIVE backend (operator or member
 * settings), or null when the app has none (e.g. web builds rely on env).
 * Used to bake correct Firebase credentials into generated public
 * experiments instead of trusting the build env.
 */
export async function getActiveFirebaseConfig(): Promise<PublicFirebaseConfig | null> {
  try {
    const config = await window.electron?.readFirebaseConfig?.();
    if (
      config &&
      typeof config.apiKey === "string" &&
      config.apiKey.length > 0 &&
      typeof config.projectId === "string" &&
      config.projectId.length > 0
    ) {
      return config as PublicFirebaseConfig;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildFunctionsBaseUrl(projectId: string): string {
  return `https://us-central1-${projectId}.cloudfunctions.net`;
}

let backendClientIdsCache: { projectId: string; uid: string; ids: Record<string, string> } | null = null;

/** Test-only reset for the backend client-ids cache. */
export function __resetBackendClientIdsCache(): void {
  backendClientIdsCache = null;
}

async function getBackendProviderClientId(
  provider: OAuthProviderKey,
): Promise<string | null> {
  try {
    const user = auth?.currentUser;
    if (!user) return null;
    const projectId = await getBackendProjectId();
    if (!projectId) return null;
    if (backendClientIdsCache?.projectId !== projectId || backendClientIdsCache.uid !== user.uid) {
      const functionsBase = import.meta.env.DEV
        ? `http://127.0.0.1:5001/${projectId}/us-central1`
        : buildFunctionsBaseUrl(projectId);
      const idToken = await user.getIdToken();
      const res = await fetch(`${functionsBase}/getOAuthClientIds`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      backendClientIdsCache = { projectId, uid: user.uid, ids:
        data && typeof data.clientIds === "object" && data.clientIds !== null
          ? (data.clientIds as Record<string, string>)
          : {} };
    }
    return backendClientIdsCache.ids[provider] ?? null;
  } catch {
    return null;
  }
}
