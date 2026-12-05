import { getApiBaseUrl } from "../../../../../../lib/apiBaseUrl";
import type { UploadedFile } from "../../../../utils/codegen/types";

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

export function mapSurveyImageLinks(
  surveyJson: Record<string, unknown>,
  resolveLink: (link: string) => string = (link) => link,
  resolveColumn?: (column: string) => string,
): Record<string, unknown> {
  const mapLink = (link: unknown) => {
    if (typeof link !== "string") return link;
    const normalized = normalizeSurveyImageLink(link);
    return mediaPath.test(normalized) ? resolveLink(normalized) : normalized;
  };

  const visit = (node: unknown): unknown => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    const copy = { ...node } as Record<string, unknown>;
    if (resolveColumn) {
      const column = copy.imageLinkColumn;
      delete copy.imageLinkColumn;
      if (typeof column === "string" && column.trim()) {
        copy.imageLink = resolveColumn(column);
      }
    }

    const link = copy.imageLink;
    if (link && typeof link === "object" && !Array.isArray(link)) {
      copy.imageLink = Object.fromEntries(
        Object.entries(link).map(([locale, url]) => [locale, mapLink(url)]),
      );
    } else if (typeof link === "string") {
      copy.imageLink = mapLink(link);
    }
    for (const key of ["pages", "elements", "templateElements", "choices"]) {
      const children = copy[key];
      if (Array.isArray(children)) copy[key] = children.map(visit);
    }
    return copy;
  };

  return visit(surveyJson) as Record<string, unknown>;
}

function normalizeCsvMediaPath(link: string): string {
  return normalizeSurveyImageLink(link).replace(
    /^(?:\.\/|\/)(?=(?:img|vid)\/)/,
    "",
  );
}

function resolveCsvImageLink(
  value: unknown,
  uploadedFiles: readonly UploadedFile[],
): string {
  if (typeof value !== "string" || !value.trim()) return "";

  const link = normalizeCsvMediaPath(value.trim());
  if (httpUrl.test(link)) {
    try {
      return new URL(link).href;
    } catch {
      return "";
    }
  }

  for (const file of uploadedFiles) {
    const url = normalizeCsvMediaPath(file.url ?? "");
    const folder = url.match(mediaPath)?.[0];
    if (!folder) continue;

    if (
      link === url ||
      (file.name && (link === file.name || link === folder + file.name))
    ) {
      return url;
    }
  }
  return "";
}

export function resolveSurveyImageColumns(
  surveyJson: unknown,
  row: Record<string, unknown> | undefined,
  uploadedFiles: readonly UploadedFile[],
  resolveLink?: (link: string) => string,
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

  const resolved = mapSurveyImageLinks(
    definition as Record<string, unknown>,
    resolveLink,
    (column) => {
      const value =
        row && Object.prototype.hasOwnProperty.call(row, column)
          ? row[column]
          : undefined;
      return resolveCsvImageLink(value, uploadedFiles);
    },
  );
  return serialized ? JSON.stringify(resolved) : resolved;
}
