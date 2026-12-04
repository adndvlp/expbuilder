import { PROVIDER_ENDPOINTS as endpoints } from "../../../utils/provider-endpoints.js";
export default {
  id: "dropbox",
  tokensFieldName: "dropboxTokens",
  oauthCallback: async () => (await import("../../api/callbacks/dropbox.js")).dropboxOAuthCallback,
  config: {
    clientId: process.env.DROPBOX_CLIENT_ID,
    clientSecret: process.env.DROPBOX_CLIENT_SECRET,
    tokenUrl: `${endpoints.dropbox.tokenUrl}`,
  },
};
