import type { MediaLocation } from "../codegen/mediaFields";
import type { UploadedFile } from "../codegen/types";
import { resolveHtmlImages } from "../htmlImageReferences";
import { responseAttribute, ResponseFieldError, validateResponseFields } from "./responseFields";
import {
  projectHtmlBuilderFragment,
  hasHtmlBuilderFormat,
  writeHtmlBuilderFragment,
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
      prepareHtmlForRender(html, files, location && {
        ...location,
        field: `${location.field} [${index + 1}]`,
      }, previewUrl, [
        ...identity,
        index,
      ]),
    );
  }
  if (typeof value !== "string") return value;
  const field = location
    ? [location.trial, location.field, location.row && `row ${location.row}`, location.column]
    : identity.filter((part) => part !== 0);
  const label = field.filter(Boolean).join(" / ") || "HTML";
  let projected: string;
  try {
    const fields = validateResponseFields(value, label);
    const source = fields.length && !hasHtmlBuilderFormat(value)
      ? writeHtmlBuilderFragment({ html: value, css: "" })
      : value;
    projected = projectHtmlBuilderFragment(source, identity);
  } catch (error) {
    if (error instanceof ResponseFieldError) throw error;
    if (value.includes(responseAttribute))
      throw new ResponseFieldError(`${label}: ${error instanceof Error ? error.message : String(error)}`);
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
