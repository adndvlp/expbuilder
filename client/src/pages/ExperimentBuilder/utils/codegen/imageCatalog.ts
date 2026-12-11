import {
  getMediaFolder,
  type UploadedFile,
} from "../../../../../../shared/media/mediaReferences";

export function generateImageCatalogCode(
  files: readonly Partial<UploadedFile>[],
): string {
  const images = files.flatMap((file) =>
    file.url && getMediaFolder(file) === "img"
      ? [{ name: file.name, url: file.url, type: "img" }]
      : [],
  );
  if (!images.length) return "";
  const serialized = JSON.stringify(images).replace(/</g, "\\u003c");
  return `globalThis.ExpBuilderImageCatalog = ${serialized};`;
}
