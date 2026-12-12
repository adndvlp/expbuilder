import { getApiBaseUrl } from "../../../../../../lib/apiBaseUrl";
import type { UploadedFile } from "../../../../utils/codegen/types";
import {
  resolveMediaReference,
  type MediaFolder,
} from "../../../../utils/mapFileToUrl";
import {
  MediaReferenceError,
  type MediaLocation,
} from "../../../../utils/codegen/mediaFields";
import { prepareHtmlForRender } from "../../../../utils/htmlBuilderFragment/prepare";
import { validateLocalizedResponseFields } from "../../../../utils/htmlBuilderFragment/responseFields";
import { validateSurveyResponseNames } from "../../../../utils/htmlBuilderFragment/surveyResponseNames";
import type { HtmlFragmentIdentity } from "../../../../utils/htmlBuilderFragment/format";

const legacyLoopbackUrl =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//i;
const httpUrl = /^https?:\/\//i;
const mediaPath = /^(?:img|vid)\//;

export function normalizeSurveyImageLink(link: unknown): string {
  if (typeof link !== "string") return "";
  if (!httpUrl.test(link)) return link;

  const legacyPath = link.replace(legacyLoopbackUrl, "");
  if (mediaPath.test(legacyPath)) return legacyPath;

  const apiPrefix = `${getApiBaseUrl()}/`;
  const path = link.startsWith(apiPrefix) ? link.slice(apiPrefix.length) : link;
  return mediaPath.test(path) ? path : link;
}

function normalizeCsvMediaPath(link: string): string {
  return normalizeSurveyImageLink(link).replace(
    /^(?:\.\/|\/)(?=(?:img|vid)\/)/,
    "",
  );
}

export function resolveSurveyImageColumns(
  surveyJson: unknown,
  row: Record<string, unknown> | undefined,
  uploadedFiles: readonly UploadedFile[],
  resolveLink?: (link: string) => string,
  location?: MediaLocation,
  csvRow?: number,
  htmlScope: HtmlFragmentIdentity = [],
): unknown {
  const serialized = typeof surveyJson === "string";
  let definition = surveyJson;
  if (serialized) {
    try {
      definition = JSON.parse(surveyJson);
    } catch {
      return surveyJson;
    }
  }
  if (
    !definition ||
    typeof definition !== "object" ||
    Array.isArray(definition)
  ) {
    return surveyJson;
  }

  const surveyFiles = uploadedFiles.flatMap((file) => {
    const url = normalizeCsvMediaPath(file.url ?? "");
    return mediaPath.test(url) ? [{ ...file, url }] : [];
  });
  const visit = (
    node: unknown,
    question = "",
    optional = false,
    expectedType?: MediaFolder,
    path: HtmlFragmentIdentity = htmlScope,
  ): unknown => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    const copy = { ...node } as Record<string, unknown>;
    const name = typeof copy.name === "string" ? copy.name : question;
    const mediaType =
      copy.contentMode === "video"
        ? "vid"
        : copy.contentMode === "image"
          ? "img"
          : expectedType;
    const column =
      typeof copy.imageLinkColumn === "string" && copy.imageLinkColumn.trim()
        ? copy.imageLinkColumn
        : undefined;
    delete copy.imageLinkColumn;

    const mapLink = (value: unknown): unknown => {
      if (typeof value !== "string" || !value.trim())
        return column ? "" : value;
      const normalized = normalizeCsvMediaPath(value);
      const legacyPath = normalizeCsvMediaPath(value.trim());
      const link =
        legacyPath !== value.trim() && normalized === value
          ? legacyPath
          : normalized;
      const resolution = resolveMediaReference(link, surveyFiles, {
        mediaType,
      });
      if (resolution.status === "resolved")
        return resolveLink?.(resolution.url) ?? resolution.url;
      if ("url" in resolution) {
        if (column && httpUrl.test(value.trim())) {
          try {
            new URL(value.trim());
          } catch {
            return "";
          }
        }
        return resolution.url;
      }
      if (location && !optional) {
        throw new MediaReferenceError(value, resolution.status, {
          ...location,
          field: [location.field, name, "imageLink"].filter(Boolean).join("."),
          ...(column ? { column, row: csvRow } : {}),
        });
      }
      return column || (location && optional)
        ? ""
        : mediaPath.test(link)
          ? (resolveLink?.(link) ?? link)
          : link;
    };

    if (column) {
      copy.imageLink = mapLink(
        row && Object.prototype.hasOwnProperty.call(row, column)
          ? row[column]
          : undefined,
      );
    } else if (
      copy.imageLink &&
      typeof copy.imageLink === "object" &&
      !Array.isArray(copy.imageLink)
    ) {
      copy.imageLink = Object.fromEntries(
        Object.entries(copy.imageLink).map(([locale, link]) => [
          locale,
          mapLink(link),
        ]),
      );
    } else if (typeof copy.imageLink === "string") {
      copy.imageLink = mapLink(copy.imageLink);
    }

    if ("html" in copy) {
      const htmlLocation = location
        ? {
            ...location,
            field: [location.field, name, "html"].filter(Boolean).join("."),
          }
        : undefined;
      const resolveHtml = (html: unknown, locale: string) =>
        prepareHtmlForRender(html, uploadedFiles, htmlLocation, resolveLink, [...path, name, "html", locale]);
      const html = copy.html;
      if (html && typeof html === "object" && !Array.isArray(html)) {
        validateLocalizedResponseFields(
          html as Record<string, unknown>, htmlLocation?.field ?? `Survey / ${name}`,
        );
        copy.html = Object.fromEntries(Object.entries(html).map(
          ([locale, value]) => [locale, resolveHtml(value, locale)],
        ));
      } else copy.html = resolveHtml(html, "default");
    }

    for (const key of [
      "pages",
      "elements",
      "templateElements",
      "detailElements",
      "choices",
    ]) {
      const children = copy[key];
      if (Array.isArray(children)) {
        copy[key] = children.map((child, index) =>
          visit(child, name, key === "choices", mediaType, [...path, key, index]),
        );
      }
    }
    return copy;
  };

  validateSurveyResponseNames(
    definition as Record<string, unknown>,
    [location?.trial, location?.field ?? "Survey", location?.row && `row ${location.row}`]
      .filter(Boolean).join(" / "),
  );
  const resolved = visit(definition);
  return serialized ? JSON.stringify(resolved) : resolved;
}
