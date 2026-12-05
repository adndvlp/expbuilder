import fetch from "../../../../../utils/fetch-with-timeout.js";
import { PROVIDER_ENDPOINTS as endpoints } from "../../../../../utils/provider-endpoints.js";

export async function lookupFileUrl(token, folder, fileName) {
  try {
    const filePath = `${folder}/${fileName}`;
    const listRes = await fetch(
      `${endpoints.dropbox.apiBase}/2/sharing/list_shared_links`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          path: filePath,
          direct_only: true,
        }),
      },
    );

    if (listRes.ok) {
      const listData = await listRes.json();
      const existingUrl = listData.links?.[0]?.url || null;
      if (existingUrl) return existingUrl;
    }

    const createRes = await fetch(
      `${endpoints.dropbox.apiBase}/2/sharing/create_shared_link_with_settings`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ path: filePath }),
      },
    );
    const createData = await createRes.json();
    if (createRes.status === 200) return createData.url;
    if (
      createRes.status === 409 &&
      createData?.shared_link_already_exists?.metadata?.url
    ) {
      return createData.shared_link_already_exists.metadata.url;
    }
  } catch (dropboxErr) {
    console.error("Error getting Dropbox sharing link in CASO 2:", dropboxErr);
  }

  return null;
}
