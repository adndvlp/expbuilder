import fetch from "../../../../../utils/fetch-with-timeout.js";
import { PROVIDER_ENDPOINTS as endpoints } from "../../../../../utils/provider-endpoints.js";
import { getOsfComponentId } from "./reference.js";

export async function lookupFileUrl(token, folder, fileName) {
  const componentId = getOsfComponentId(folder);
  if (!componentId) return null;
  const filesRes = await fetch(
    `${endpoints.osf.apiBase}/v2/nodes/${componentId}/files/osfstorage/`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!filesRes.ok) return null;
  const filesData = await filesRes.json();
  const found = filesData.data?.find((f) => f.attributes.name === fileName);
  return found?.links?.download || null;
}
