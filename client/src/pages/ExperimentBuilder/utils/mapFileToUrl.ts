import {
  resolveMediaReference,
  type UploadedFile,
} from "../../../../../shared/media/mediaReferences";

export { resolveMediaReference } from "../../../../../shared/media/mediaReferences";
export type {
  MediaFolder,
  UploadedFile,
} from "../../../../../shared/media/mediaReferences";

export function mapFileToUrl(
  value: any,
  uploadedFiles: readonly Partial<UploadedFile>[],
  options?: Parameters<typeof resolveMediaReference>[2],
): any {
  if (Array.isArray(value)) {
    return value.map((item) => mapFileToUrl(item, uploadedFiles, options));
  }
  if (typeof value !== "string") return value;

  const resolution = resolveMediaReference(value, uploadedFiles, options);
  return "url" in resolution ? resolution.url : value;
}
