import type { MediaLocation } from "../codegen/mediaFields";
import type { UploadedFile } from "../codegen/types";
import { resolveHtmlImages } from "../htmlImageReferences";
import {
  projectHtmlBuilderFragment,
  type HtmlFragmentIdentity,
} from "./format";

export function prepareHtmlForRender(
  value: unknown,
  files: readonly UploadedFile[],
  location?: MediaLocation,
  previewUrl?: (url: string) => string,
  identity: HtmlFragmentIdentity = [],
): unknown {
  if (Array.isArray(value)) {
    return value.map((html, index) =>
      prepareHtmlForRender(html, files, location, previewUrl, [
        ...identity,
        index,
      ]),
    );
  }
  if (typeof value !== "string") return value;
  let projected: string;
  try {
    projected = projectHtmlBuilderFragment(value, identity);
  } catch (error) {
    if (!location || !(error instanceof Error)) throw error;
    const field = [
      location.trial,
      location.field,
      location.row && `row ${location.row}`,
      location.column,
    ];
    throw new Error(`${field.filter(Boolean).join(" / ")}: ${error.message}`);
  }
  return resolveHtmlImages(projected, files, location, previewUrl);
}
