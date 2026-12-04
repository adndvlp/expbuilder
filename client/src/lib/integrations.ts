import manifest from "../../../api/functions/oauth/integrations.json";

interface OAuthIntegration {
  id: string;
  key: string;
  name: string;
  kind: string;
  envPrefix: string;
  consoleUrl: string;
  authorizationUrl: string;
  scope: string;
  authorizationParams: Record<string, string>;
  webParams?: Record<string, string>;
  ipcAlias?: string;
  callback?: string;
  webPath?: string;
}

export const integrations: readonly OAuthIntegration[] = manifest as OAuthIntegration[];
export const OAUTH_CALLBACK_URI = "http://localhost:8888/callback";

export function getIntegration(key: string) {
  return integrations.find((entry) => entry.id === key || entry.key === key || (entry.ipcAlias && entry.ipcAlias === key));
}

export function buildAuthorizationUrl(
  integration: OAuthIntegration,
  clientId: string,
  redirectUri: string,
  state: string,
) {
  const url = new URL(integration.authorizationUrl);
  url.search = new URLSearchParams({
    ...integration.authorizationParams,
    ...integration.webParams,
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: integration.scope,
    state,
  }).toString();
  return url.toString();
}
