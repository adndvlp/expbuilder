import { resolveMediaReference, type UploadedFile } from "./mediaReferences";

export type ImageCatalog = readonly Partial<UploadedFile>[];
export type ButtonChoice = { value: string; imageUrl: string | null };

export function buttonChoiceValues(choices: unknown): string[] {
  return (Array.isArray(choices) ? choices : [choices ?? "Button"]).map(String);
}

function looksLikeImage(value: string): boolean {
  if (/^data:image\//i.test(value.trim())) return true;
  const path = value.trim().split(/[?#]/, 1)[0];
  return /\.(?:jpg|jpeg|png|gif|bmp|svg|webp)$/i.test(path);
}

export function resolveButtonImage(value: string, catalog: ImageCatalog) {
  const options = { mediaType: "img" } as const;
  const match = resolveMediaReference(value, catalog, options);
  if (match.status === "resolved" || match.status === "ambiguous") return match;
  if (!looksLikeImage(value)) return undefined;
  if (match.status === "literal") return match;

  // Check the complete filename first, since ? and # can be part of a name.
  const suffix = value.search(/[?#]/);
  if (suffix < 0) return match;
  const base = resolveMediaReference(value.slice(0, suffix), catalog, options);
  return base.status === "resolved"
    ? { status: "resolved" as const, url: base.url + value.slice(suffix) }
    : base;
}

export function resolveButtonChoices(
  choices: unknown,
  catalog: ImageCatalog,
): ButtonChoice[] {
  return buttonChoiceValues(choices).map((value) => {
    const image = resolveButtonImage(value, catalog);
    return {
      value,
      imageUrl:
        !image || image.status === "ambiguous"
          ? null
          : "url" in image
            ? image.url
            : value,
    };
  });
}

type RuntimeGlobals = typeof globalThis & {
  ExpBuilderImageCatalog?: ImageCatalog;
};

export function resolveRuntimeButtonChoices(choices: unknown): ButtonChoice[] {
  return resolveButtonChoices(
    choices,
    (globalThis as RuntimeGlobals).ExpBuilderImageCatalog ?? [],
  );
}
