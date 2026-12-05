import { db } from "../../../app.js";
import { getValidToken } from "../../../oauth/index.js";
import { getStorageProvider } from "../../storage-provider-registry.js";
import { resolveHistoricalStorageDestination } from "../storage/destination.js";

export async function lookupSessionFileUrl(experimentID, sessionId, session = {}) {
  try {
    const expDoc = await db.collection("experiments").doc(experimentID).get();
    if (!expDoc.exists) return null;

    const destination = resolveHistoricalStorageDestination(expDoc.data(), session);
    if (!destination) return null;
    const { provider, owner, folder } = destination;
    const lookup = getStorageProvider(provider)?.destination?.lookupFileUrl;
    if (!lookup) return null;

    const token = await getValidToken(provider, owner);
    if (!token.success) return null;
    return await lookup(token.access_token, folder, `${experimentID}_${sessionId}.csv`);
  } catch (error) {
    console.error("Error looking up file URL in CASO 2:", error);
    return null;
  }
}
