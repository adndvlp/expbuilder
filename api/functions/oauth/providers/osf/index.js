import { PROVIDER_ENDPOINTS as endpoints } from "../../../utils/provider-endpoints.js";
import { getValidOsfToken } from "./valid-token.js";

export const osfDisconnectFields = {
  osfTokens: null,
  osfToken: null,
  osfTokenValid: false,
  osfUserId: null,
  osfUserName: null,
  osfProjectId: null,
};

export default {
  id: "osf",
  tokensFieldName: "osfTokens",
  resolveToken: getValidOsfToken,
  oauthCallback: async () => (await import("./callback.js")).osfOAuthCallback,
  isConnected: (account, tokens) => Boolean(tokens?.access_token || (account.osfToken && account.osfTokenValid)),
  disconnectFields: osfDisconnectFields,
  config: {
    clientId: process.env.OSF_CLIENT_ID,
    clientSecret: process.env.OSF_CLIENT_SECRET,
    tokenUrl: `${endpoints.osf.tokenUrl}`,
  },
};
