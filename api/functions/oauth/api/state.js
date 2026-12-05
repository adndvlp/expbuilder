import { onRequest } from "firebase-functions/v2/https";
import { createOAuthState } from "../state-service.js";
import { requireAuth } from "../../utils/auth.js";
import { getOAuthIntegration, listOAuthIntegrations } from "../integrations.js";
import { getStorageProvider } from "../../experiment/storage-provider-registry.js";

/**
 * T-5: HTTP endpoint that mints a signed OAuth `state` for the
 * authenticated user. Clients call this BEFORE redirecting to an OAuth
 * provider, then put the returned `state` value into the provider URL.
 *
 * Request (POST):
 *   { provider: "dropbox" | "googledrive" | "github" | "osf" }
 *   Authorization: Bearer <Firebase ID token>
 *
 * Response:
 *   { state: "<base64url-encoded HMAC-signed token>" }
 *
 * The state is bound to (uid, provider, timestamp, nonce). Callbacks
 * validate the HMAC + 10-minute freshness window before trusting the uid.
 */
export const createOAuthStateEndpoint = onRequest(
  { cors: true },
  async (req, res) => {
    if (req.method === "OPTIONS") {
      res.status(204).send("");
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({ success: false, message: "Method not allowed" });
      return;
    }

    const uid = await requireAuth(req, res, { requireMatchingUid: false });
    if (!uid) return;

    const requested = req.body?.provider;
    const storage = getStorageProvider(requested);
    const integration = getOAuthIntegration(storage?.id ?? requested);
    if (!integration || (integration.kind === "storage" && !storage)) {
      res.status(400).json({
        success: false,
        message: `provider must be one of: ${listOAuthIntegrations().map(({ id }) => id).join(", ")}`,
      });
      return;
    }

    try {
      const state = await createOAuthState(uid, integration.id);
      res.status(200).json({ success: true, state });
    } catch (err) {
      console.error("createOAuthState failed:", err);
      res.status(500).json({ success: false, message: "Internal server error" });
    }
  },
);
