import { getApiBaseUrl } from "../../../../../../lib/apiBaseUrl";

const legacyLoopbackUrl =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//i;
const mediaPath = /^(?:img|vid)\//;

export function normalizeSurveyImageLink(link: unknown): string {
  if (typeof link !== "string") return "";
  if (!/^https?:\/\//i.test(link)) return link;

  const legacyPath = link.replace(legacyLoopbackUrl, "");
  if (mediaPath.test(legacyPath)) return legacyPath;

  const apiPrefix = `${getApiBaseUrl()}/`;
  const path = link.startsWith(apiPrefix) ? link.slice(apiPrefix.length) : link;
  return mediaPath.test(path) ? path : link;
}

export function mapSurveyImageLinks(
  surveyJson: Record<string, unknown>,
  resolveLink: (link: string) => string = (link) => link,
): Record<string, unknown> {
  const mapLink = (link: unknown) => {
    if (typeof link !== "string") return link;
    const normalized = normalizeSurveyImageLink(link);
    return mediaPath.test(normalized) ? resolveLink(normalized) : normalized;
  };

  const visit = (node: unknown): unknown => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    const copy = { ...node } as Record<string, unknown>;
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
