import fetch from "../../../../../utils/fetch-with-timeout.js";
import { PROVIDER_ENDPOINTS as endpoints } from "../../../../../utils/provider-endpoints.js";
import { escapeDriveQueryValue } from "../../helpers.js";

export async function lookupFileUrl(token, folder, fileName) {
  const searchQuery = `name='${escapeDriveQueryValue(fileName)}' and '${escapeDriveQueryValue(folder)}' in parents and trashed=false`;
  const searchRes = await fetch(
    `${endpoints.googleDrive.apiBase}/drive/v3/files?q=${encodeURIComponent(searchQuery)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  const searchData = await searchRes.json();
  if (searchData.files && searchData.files.length > 0) {
    return `https://drive.google.com/uc?export=download&id=${searchData.files[0].id}`;
  }
  return null;
}
