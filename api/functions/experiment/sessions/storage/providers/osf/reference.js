import { PROVIDER_ENDPOINTS as endpoints } from "../../../../../utils/provider-endpoints.js";

const componentIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const componentPaths = [
  /^\/v1\/resources\/([A-Za-z0-9_-]+)\/providers\/osfstorage\/?$/,
  /^\/v2\/nodes\/([A-Za-z0-9_-]+)\/files\/osfstorage\/?$/,
];

export function getOsfStorageUrl(reference, base = `${endpoints.osf.apiBase}/`) {
  if (typeof reference !== "string" || !reference.trim()) return null;
  try {
    const url = new URL(reference, base);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const configuredOrigin = new URL(endpoints.osf.apiBase).origin;
    if (url.origin === configuredOrigin) return url;
    if (url.protocol === "https:" && !url.port && url.hostname.endsWith(".osf.io")) return url;
  } catch {
    return null;
  }
  return null;
}

export function getOsfComponentId(reference) {
  if (typeof reference !== "string") return null;
  if (componentIdPattern.test(reference)) return reference;
  const url = getOsfStorageUrl(reference);
  if (!url) return null;

  for (const pattern of componentPaths) {
    const id = pattern.exec(url.pathname)?.[1];
    if (id && componentIdPattern.test(id)) return id;
  }
  return null;
}
