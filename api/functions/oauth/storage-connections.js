import { db } from "../app.js";
import { canPublishWithStorage, listStorageProviders } from "../experiment/storage-provider-registry.js";
import { getOAuthIntegration } from "./integrations.js";

export function storageCredentialRef(uid, providerId) {
  return db.collection("users").doc(uid).collection("storage_credentials").doc(providerId);
}

export async function listStorageConnections(uid) {
  const account = (await db.collection("users").doc(uid).get()).data() ?? {};
  const providers = await Promise.all(listStorageProviders().map(async (provider) => {
    const integration = getOAuthIntegration(provider.id);
    const clientId = integration && process.env[`${integration.envPrefix}_CLIENT_ID`];
    const configured = Boolean(clientId && process.env[`${integration.envPrefix}_CLIENT_SECRET`]);
    const credentials = provider.credentials;
    const tokens = credentials.tokensFieldName
      ? account[credentials.tokensFieldName]
      : (await storageCredentialRef(uid, provider.id).get()).data();
    const connected = credentials.isConnected?.(account, tokens)
      ?? Boolean(tokens?.access_token || tokens?.refresh_token);
    return {
      id: provider.id,
      name: integration?.name ?? provider.name,
      configured,
      connected,
      publishable: canPublishWithStorage(provider),
      actions: [
        ...(configured && credentials.oauthCallback ? ["oauth"] : []),
        ...(integration?.manualToken ? ["manual-token"] : []),
        ...(connected ? ["disconnect"] : []),
      ],
      ...(configured && { clientId }),
    };
  }));
  return { providers, githubConnected: Boolean(account.githubTokens?.access_token) };
}

export async function disconnectStorageConnection(uid, provider) {
  const { tokensFieldName, disconnectFields } = provider.credentials;
  if (!tokensFieldName) {
    await storageCredentialRef(uid, provider.id).delete();
    return;
  }
  await db.collection("users").doc(uid).set(
    disconnectFields ?? { [tokensFieldName]: null },
    { merge: true },
  );
}
