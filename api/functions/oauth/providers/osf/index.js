import { PROVIDER_ENDPOINTS as endpoints } from "../../../utils/provider-endpoints.js";
import { getValidOsfToken } from "./valid-token.js";

export default {
  id: "osf",
  tokensFieldName: "osfTokens",
  resolveToken: getValidOsfToken,
  config: {
    clientId: process.env.OSF_CLIENT_ID,
    clientSecret: process.env.OSF_CLIENT_SECRET,
    tokenUrl: `${endpoints.osf.tokenUrl}`,
  },
};
