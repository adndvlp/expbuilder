import type { User } from "firebase/auth";
import { auth } from "./firebase";
import { buildAuthorizationUrl, getIntegration, OAUTH_CALLBACK_URI } from "./integrations";
import { buildFunctionsBaseUrl, getBackendProjectId } from "./oauthConfig";
import { oauthStartErrorMessage } from "./oauthPortError";
import { fetchOAuthState } from "./oauthState";
import { openExternal } from "./openExternal";

export interface StorageOption {
  id: string;
  name: string;
}

export interface StorageConnection extends StorageOption {
  configured: boolean;
  connected: boolean;
  publishable: boolean;
  actions: string[];
  clientId?: string;
}

export interface StorageCatalog {
  providers: StorageConnection[];
  githubConnected: boolean;
}

function functionsUrl(projectId: string) {
  return import.meta.env.DEV
    ? `http://127.0.0.1:5001/${projectId}/us-central1`
    : buildFunctionsBaseUrl(projectId);
}

async function connectionError(response: Response) {
  const data = await response.json().catch(() => null);
  return new Error(data?.message || data?.error || `Storage connection request failed (HTTP ${response.status})`);
}

async function confirmsLegacyBackend(base: string, user: User | null | undefined) {
  if (!user) return false;
  try {
    const response = await fetch(`${base}/getOAuthClientIds`, {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    });
    return response.ok && response.headers.get("X-ExpBuilder-Storage-Catalog") === null;
  } catch {
    return false;
  }
}

export async function getStorageCatalog(user: User): Promise<StorageCatalog | null> {
  const projectId = await getBackendProjectId();
  if (!projectId) return null;
  const base = functionsUrl(projectId);
  const idToken = await user.getIdToken();
  let response: Response;
  try {
    response = await fetch(`${base}/getStorageProviders`, { headers: { Authorization: `Bearer ${idToken}` } });
  } catch (error) {
    // An undeployed Firebase endpoint can return a 404 without CORS headers.
    if (await confirmsLegacyBackend(base, user)) return null;
    throw error;
  }
  if (response.status === 404) return null;
  if (!response.ok) throw await connectionError(response);
  const data = await response.json();
  if (data?.success !== true || !Array.isArray(data.providers) || typeof data.githubConnected !== "boolean") {
    throw new Error("Invalid storage provider catalog");
  }
  return data;
}

export async function disconnectStorageProvider(user: User, provider: string) {
  const projectId = await getBackendProjectId();
  if (!projectId) throw new Error("Firebase backend is not configured");
  const response = await fetch(`${functionsUrl(projectId)}/disconnectStorageProvider`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ provider }),
  });
  if (!response.ok) throw await connectionError(response);
}

export async function exchangeStorageOAuth(provider: string, code: string, state: string, redirectUri: string) {
  const integration = getIntegration(provider);
  const projectId = await getBackendProjectId();
  if (!integration || !projectId) throw new Error("Firebase backend is not configured for this provider");
  const base = functionsUrl(projectId);
  const parameters = { code, state, redirect_uri: redirectUri };
  const callback = new URL(`${base}/storageOAuthCallback`);
  callback.search = new URLSearchParams({ ...parameters, provider: integration.id, response: "json" }).toString();
  const legacyUrl = integration.callback && `${base}/${integration.callback}?${new URLSearchParams(parameters)}`;

  let response: Response;
  try {
    response = await fetch(callback);
  } catch (error) {
    if (legacyUrl && await confirmsLegacyBackend(base, auth?.currentUser)) return { legacyUrl };
    throw error;
  }
  if (response.status === 404 && legacyUrl) return { legacyUrl };
  if (!response.ok) throw await connectionError(response);
  const data = await response.json();
  if (!data?.success) throw new Error("The provider did not confirm the connection");
  return { legacyUrl: null };
}

export async function connectStorageOAuth(connection: StorageConnection): Promise<"completed" | "opened"> {
  const integration = getIntegration(connection.id);
  if (!integration || !connection.clientId || !connection.actions.includes("oauth")) {
    throw new Error("OAuth is unavailable for this provider on the active backend and app");
  }
  const user = auth?.currentUser;
  const projectId = await getBackendProjectId();
  if (!user || !projectId) throw new Error("Sign in to the active Firebase backend before connecting");

  const state = await fetchOAuthState(integration.id);
  const base = functionsUrl(projectId);
  const genericCallback = new URL(`${base}/storageOAuthCallback`);
  genericCallback.searchParams.set("provider", integration.id);

  if (!window.electron?.startOAuthFlow) {
    const webOrigin = import.meta.env.DEV ? "http://localhost:5173" : `https://${projectId}.firebaseapp.com`;
    const redirectUri = integration.webPath ? `${webOrigin}${integration.webPath}` : genericCallback.toString();
    openExternal(buildAuthorizationUrl(integration, connection.clientId, redirectUri, state));
    return "opened";
  }

  const result = await window.electron.startOAuthFlow({
    provider: integration.ipcAlias ?? integration.id,
    clientId: connection.clientId,
    scope: integration.scope,
    state,
  });
  if (!result.success) throw new Error(oauthStartErrorMessage(result.error));
  if (!result.code || result.state !== state || auth?.currentUser?.uid !== user.uid) {
    throw new Error("The authorization does not match the active connection");
  }
  const { legacyUrl } = await exchangeStorageOAuth(integration.id, result.code, result.state, OAUTH_CALLBACK_URI);
  if (legacyUrl) throw new Error("The backend no longer supports storage account connections");
  return "completed";
}
