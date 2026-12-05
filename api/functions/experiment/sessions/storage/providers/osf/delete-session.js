import fetch from "../../../../../utils/fetch-with-timeout.js";
import { PROVIDER_ENDPOINTS as endpoints } from "../../../../../utils/provider-endpoints.js";
import { getOsfComponentId, getOsfStorageUrl } from "./reference.js";

function failure(errorText, errorCode) {
  return { success: false, errorText, errorCode };
}

async function findCsv(filesLink, headers, fileName, resourceId) {
  const visited = new Set();
  let next = getOsfStorageUrl(filesLink);
  if (!next) return failure("OSF response missing a valid files link", 502);

  let target;
  let foundAnotherFileWithName = false;
  while (next) {
    if (visited.has(next.href) || visited.size >= 1000) {
      return failure("OSF folder listing is incomplete", 502);
    }
    visited.add(next.href);

    const response = await fetch(next.href, { method: "GET", headers, redirect: "error" });
    if (!response.ok) return failure("Error listing files", response.status);
    const page = await response.json();
    if (!Array.isArray(page?.data)) return failure("Invalid OSF folder listing", 502);

    for (const file of page.data) {
      const exactName = file?.attributes?.name === fileName;
      if (resourceId && exactName && file.id !== resourceId) foundAnotherFileWithName = true;
      const matches = resourceId ? file?.id === resourceId : exactName;
      if (!matches) continue;
      if (file.attributes?.kind !== "file" || typeof file.id !== "string" || !file.id.trim()) {
        return failure("Could not verify the OSF CSV identity", 409);
      }
      if (target) return failure("Multiple files match the OSF session CSV", 409);
      target = file;
    }

    if (resourceId && target) break;
    const nextLink = page.links?.next;
    if (!nextLink) break;
    next = getOsfStorageUrl(typeof nextLink === "string" ? nextLink : nextLink.href, next.href);
    if (!next) return failure("Invalid OSF folder pagination link", 502);
  }

  if (!target) {
    const error = foundAnotherFileWithName
      ? failure("OSF CSV identity differs from its export receipt", 409)
      : failure("Session not found", 404);
    // Only a complete listing of the verified component can establish absence.
    return { ...error, resourceMissing: Boolean(resourceId) };
  }

  const deleteUrl = getOsfStorageUrl(target.links?.delete);
  if (!deleteUrl) return failure("OSF file missing a valid delete link", 502);
  return { success: true, resourceId: target.id, deleteUrl: deleteUrl.href };
}

export async function locateSessionCsv(
  token,
  folderIdentifier,
  experimentID,
  sessionId,
  resourceId,
) {
  const fileName = `${experimentID}_${sessionId}.csv`;
  const componentId = getOsfComponentId(folderIdentifier);
  if (!componentId) return failure("Invalid OSF component reference", 409);
  const headers = { Authorization: `Bearer ${token}` };
  const nodeResponse = await fetch(
    `${endpoints.osf.apiBase}/v2/nodes/${componentId}/files/`,
    { method: "GET", headers, redirect: "error" },
  );

  if (!nodeResponse.ok) return failure("Error accessing OSF component", nodeResponse.status);

  const nodeData = await nodeResponse.json();
  const storageProvider = Array.isArray(nodeData?.data)
    ? nodeData.data.find((p) => p?.attributes?.name === "osfstorage")
    : null;
  if (!storageProvider) return { success: false, errorText: "Storage provider not found" };

  const filesLink = storageProvider.relationships?.files?.links?.related?.href;
  return findCsv(filesLink, headers, fileName, resourceId);
}

export async function deleteSession(token, folderIdentifier, experimentID, sessionId, resourceId) {
  const target = await locateSessionCsv(token, folderIdentifier, experimentID, sessionId, resourceId);
  if (!target.success) return target;
  return deleteLocatedSessionCsv(token, target);
}

export async function deleteLocatedSessionCsv(token, target) {
  const deleteResponse = await fetch(target.deleteUrl, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
  });

  if (!deleteResponse.ok) return failure("Error deleting file", deleteResponse.status);
  if (![200, 204].includes(deleteResponse.status)) return failure("OSF did not confirm deletion of the CSV", deleteResponse.status);

  return { success: true, message: "Session deleted successfully" };
}
