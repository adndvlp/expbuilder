import { getApiBaseUrl } from "../../../lib/apiBaseUrl";
import {
  mapFileToUrl,
  type MediaFolder,
  type UploadedFile,
} from "./mapFileToUrl";

const ABSOLUTE_URL_PATTERN = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const MEDIA_PATH_PATTERN = /^(?:img|aud|vid|others)\//;

type MediaPreviewUrlOptions = {
  apiUrl?: string;
  experimentID?: string;
  uploadedFiles?: readonly UploadedFile[];
  mediaType?: MediaFolder;
};

export function resolveMediaPreviewUrl(
  value: string,
  {
    apiUrl = getApiBaseUrl() || "",
    experimentID,
    uploadedFiles = [],
    mediaType,
  }: MediaPreviewUrlOptions = {},
): string {
  if (!value) return "";

  const mappedValue = uploadedFiles.length > 0
    ? mapFileToUrl(value, uploadedFiles, { mediaType })
    : value;
  if (typeof mappedValue !== "string" || !mappedValue) return "";
  if (ABSOLUTE_URL_PATTERN.test(mappedValue.trim())) return mappedValue;

  const relativePath = mappedValue.replace(/^\/+/, "");
  const mediaRelativePath = relativePath.replace(/^(?:\.\/)+/, "");
  const scopedPath =
    experimentID && MEDIA_PATH_PATTERN.test(mediaRelativePath)
      ? `${encodeURIComponent(experimentID)}/${mediaRelativePath}`
      : relativePath;
  const normalizedApiUrl = apiUrl.replace(/\/+$/, "");

  return normalizedApiUrl
    ? `${normalizedApiUrl}/${scopedPath}`
    : `/${scopedPath}`;
}
