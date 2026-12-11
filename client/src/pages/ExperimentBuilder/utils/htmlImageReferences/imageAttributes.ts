import parse from "css-tree/parser";
import { string as cssString } from "css-tree/utils";
import walk from "css-tree/walker";

export type TextEdit = { start: number; end: number; value: string };
export type ResolveImage = (reference: string, field: string) => string;

export function applyEdits(source: string, edits: TextEdit[]): string {
  if (!edits.length) return source;
  edits.sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let offset = 0;
  for (const { start, end, value } of edits) {
    parts.push(source.slice(offset, start), value);
    offset = end;
  }
  parts.push(source.slice(offset));
  return parts.join("");
}

function rewriteSrcset(
  value: string,
  field: string,
  resolve: ResolveImage,
): string {
  const edits: TextEdit[] = [];
  // Follow the HTML tokenizer: commas inside the URL token can belong to the URL.
  const separator = /[\t\n\f\r ,]*/y;
  const url = /[^\t\n\f\r ]+/y;
  const descriptors = /(?:\([^)]*\)|[^,(])*(?:,|$)/y;
  let offset = 0;
  while (offset < value.length) {
    separator.lastIndex = offset;
    separator.exec(value);
    const start = separator.lastIndex;
    url.lastIndex = start;
    const token = url.exec(value)?.[0];
    if (!token) break;
    const reference = token.replace(/,+$/, "");
    const end = start + reference.length;
    const resolved = resolve(reference, field);
    if (resolved !== reference) edits.push({ start, end, value: resolved });

    offset = start + token.length;
    if (reference !== token) continue;
    descriptors.lastIndex = offset;
    descriptors.exec(value);
    offset = descriptors.lastIndex || value.length;
  }
  return applyEdits(value, edits);
}

export function rewriteBackgroundImages(
  css: string,
  context: "stylesheet" | "declarationList",
  resolve: ResolveImage,
): string {
  if (!/url\(/i.test(css)) return css;
  let tree;
  try {
    tree = parse(css, { context, positions: true });
  } catch {
    return css;
  }

  const edits: TextEdit[] = [];
  walk(tree, {
    visit: "Declaration",
    enter(declaration) {
      const property = declaration.property.toLowerCase();
      if (property !== "background" && property !== "background-image") return;
      walk(declaration.value, {
        visit: "Url",
        enter(node) {
          if (!node.loc) return;
          const value = resolve(node.value, property);
          if (value === node.value) return;
          const quoted = cssString.encode(value).replace(/</g, "\\3c ");
          edits.push({
            start: node.loc.start.offset,
            end: node.loc.end.offset,
            value: `url(${quoted})`,
          });
        },
      });
    },
  });
  return applyEdits(css, edits);
}

export function rewriteImageAttribute(
  tag: string,
  parentTag: string | undefined,
  attribute: string,
  value: string,
  resolve: ResolveImage,
): string {
  if (attribute === "style")
    return rewriteBackgroundImages(value, "declarationList", resolve);
  if (attribute === "src" && tag === "img") return resolve(value, "img[src]");
  if (
    attribute === "srcset" &&
    (tag === "img" || (tag === "source" && parentTag === "picture"))
  ) {
    return rewriteSrcset(value, `${tag}[srcset]`, resolve);
  }
  return value;
}
