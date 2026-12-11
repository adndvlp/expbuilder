export type UploadedFile = {
  name: string;
  url: string;
  type: string;
};

export type MediaFolder = "img" | "aud" | "vid" | "others";
type MediaReferenceOptions = { mediaType?: MediaFolder };
type MediaReferenceResolution =
  | { status: "resolved" | "literal"; url: string }
  | { status: "missing" | "ambiguous"; reference: string };

const absoluteUrl = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const mediaFolder = /^(img|aud|vid|others)\//;
const folderByType = new Map<string, MediaFolder>([
  ["image", "img"],
  ["img", "img"],
  ["audio", "aud"],
  ["aud", "aud"],
  ["video", "vid"],
  ["vid", "vid"],
  ["others", "others"],
]);

function relativePath(value: string): string {
  return value.replace(/^(?:\.\/|\/)+/, "");
}

export function getMediaFolder(
  file: Partial<UploadedFile>,
): string | undefined {
  return (
    mediaFolder.exec(relativePath(file.url ?? ""))?.[1] ??
    folderByType.get(file.type?.toLowerCase().split("/")[0] ?? "")
  );
}

function matchingUrls(
  value: string,
  files: readonly Partial<UploadedFile>[],
  mediaType?: MediaFolder,
): string[] {
  const path = relativePath(value);
  const segments = path.split("/");
  const name = segments[segments.length - 1];
  const pathFolder = mediaFolder.exec(path)?.[1];
  const parentFolder = segments[segments.length - 2];
  const folder = pathFolder ?? mediaFolder.exec(`${parentFolder}/`)?.[1];
  if (
    !name ||
    segments.includes("..") ||
    (folder && mediaType && folder !== mediaType)
  ) {
    return [];
  }

  const expectedFolder = mediaType ?? folder;
  const candidates = files.filter(
    (file): file is typeof file & { url: string } => {
      return (
        !!file.url &&
        (!expectedFolder || getMediaFolder(file) === expectedFolder)
      );
    },
  );

  if (segments.length > 1) {
    const exactPath = candidates.filter(
      (file) => relativePath(file.url) === path,
    );
    if (exactPath.length) return exactPath.map((file) => file.url);
    if (pathFolder && segments.length > 2) return [];
  }

  const named = candidates.filter(
    (file) => file.name === name || relativePath(file.url) === name,
  );
  if (named.length) return named.map((file) => file.url);

  try {
    const decodedName = decodeURIComponent(name);
    return candidates
      .filter((file) => file.name === decodedName)
      .map((file) => file.url);
  } catch {
    return [];
  }
}

export function resolveMediaReference(
  reference: string,
  files: readonly Partial<UploadedFile>[],
  { mediaType }: MediaReferenceOptions = {},
): MediaReferenceResolution {
  const trimmed = reference.trim();
  if (!trimmed || absoluteUrl.test(trimmed)) {
    return { status: "literal", url: reference };
  }

  let matches = matchingUrls(reference, files, mediaType);
  if (!matches.length && trimmed !== reference) {
    matches = matchingUrls(trimmed, files, mediaType);
  }
  const urls = [...new Set(matches)];
  if (urls.length === 1) return { status: "resolved", url: urls[0] };
  return { status: urls.length > 1 ? "ambiguous" : "missing", reference };
}
