import fetch from "../../../utils/fetch-with-timeout.js";
import { PROVIDER_ENDPOINTS as endpoints } from "../../../utils/provider-endpoints.js";
import { refreshOSFToken } from "./refresh.js";

export async function getValidOsfToken({ userRef, userData, tokensFieldName }) {
  const tokensObject = userData[tokensFieldName];

  if (tokensObject && tokensObject.access_token) {
    const currentTime = Date.now();
    const expiresAt = tokensObject.expires_at || 0;

    if (expiresAt > currentTime + 5 * 60 * 1000) {
      console.log("Using existing valid OSF OAuth token");
      return { success: true, access_token: tokensObject.access_token, wasRefreshed: false };
    }

    if (tokensObject.refresh_token) {
      console.log("OSF OAuth token expired or about to expire, refreshing...");
      try {
        const refreshResult = await refreshOSFToken(tokensObject.refresh_token);
        const updatedTokens = {
          ...tokensObject,
          access_token: refreshResult.access_token,
          expires_at: refreshResult.expires_at,
        };

        await userRef.update({ [tokensFieldName]: updatedTokens });
        console.log("OSF OAuth token refreshed successfully");
        return { success: true, access_token: refreshResult.access_token, wasRefreshed: true };
      } catch (refreshError) {
        console.error("Failed to refresh OSF OAuth token:", refreshError);
      }
    }
  }

  if (userData.osfToken && userData.osfTokenValid) {
    try {
      const checkResp = await fetch(`${endpoints.osf.apiBase}/v2/users/me/`, {
        method: "GET",
        headers: { Authorization: `Bearer ${userData.osfToken}` },
      });
      if (checkResp.ok) {
        console.log("Using manual OSF token as fallback (validated)");
        return { success: true, access_token: userData.osfToken, wasRefreshed: false };
      }
      await userRef.update({ osfTokenValid: false });
      console.warn(
        "Manual OSF token rejected by API; marked invalid in Firestore",
      );
    } catch (checkError) {
      console.warn(
        "Could not validate manual OSF token (network error):",
        checkError.message,
      );
    }
  }

  console.error("User does not have valid OSF token (OAuth or manual)");
  return {
    success: false,
    error: "User has not connected OSF or token is invalid",
  };
}
