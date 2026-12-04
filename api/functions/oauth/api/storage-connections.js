import { onRequest } from "firebase-functions/v2/https";
import { getStorageProvider } from "../../experiment/storage-provider-registry.js";
import { requireAuth } from "../../utils/auth.js";
import { validateOAuthState } from "../state-service.js";
import { disconnectStorageConnection, listStorageConnections, storageCredentialRef } from "../storage-connections.js";

export const getStorageProviders = onRequest({ cors: true }, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "GET") return res.status(405).json({ success: false, message: "Method not allowed" });

  const uid = await requireAuth(req, res, { requireMatchingUid: false });
  if (!uid) return;
  try {
    return res.status(200).json({ success: true, ...await listStorageConnections(uid) });
  } catch (error) {
    console.error("Could not list storage providers:", error?.code ?? error?.name);
    return res.status(503).json({ success: false, message: "Storage connections are temporarily unavailable" });
  }
});

export const disconnectStorageProvider = onRequest({ cors: true }, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return res.status(405).json({ success: false, message: "Method not allowed" });

  const uid = await requireAuth(req, res);
  if (!uid) return;
  const provider = getStorageProvider(req.body?.provider);
  if (!provider?.credentials) return res.status(400).json({ success: false, message: "Unknown storage provider" });
  try {
    await disconnectStorageConnection(uid, provider);
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Could not disconnect storage provider:", error?.code ?? error?.name);
    return res.status(503).json({ success: false, message: "Could not disconnect the storage account" });
  }
});

export const storageOAuthCallback = onRequest({ cors: true }, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "GET") return res.status(405).json({ success: false, message: "Method not allowed" });

  const provider = getStorageProvider(req.query?.provider);
  if (!provider?.credentials?.oauthCallback) return res.status(400).json({ success: false, message: "Unknown OAuth provider" });
  try {
    const state = await validateOAuthState(req.query.state, provider.id);
    if (!state.ok) return res.status(400).json({ success: false, message: "Invalid OAuth state" });
    if (req.query.response === "json" || req.query.redirect_uri === "http://localhost:8888/callback") {
      req.storageOAuthResponse = "json";
    }
    const callback = await provider.credentials.oauthCallback();
    return await callback(req, res, {
      uid: state.uid,
      credentials: storageCredentialRef(state.uid, provider.id),
    });
  } catch (error) {
    console.error("Could not complete storage authorization:", error?.code ?? error?.name);
    return res.status(500).json({ success: false, message: "Could not complete storage authorization" });
  }
});
