import {
  defaultTreeAdapter,
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import {
  MediaReferenceError,
  type MediaLocation,
} from "../codegen/mediaFields";
import type { UploadedFile } from "../codegen/types";
import { resolveMediaReference } from "../mapFileToUrl";
import {
  applyEdits,
  rewriteBackgroundImages,
  rewriteImageAttribute,
  type ResolveImage,
  type TextEdit,
} from "./imageAttributes";

const externalUrl = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
const imageFilename = /\.(?:apng|avif|bmp|gif|ico|jpe?g|png|svg|tiff?|webp)$/i;
const templateExpression = /\{[^{}]*\}|<%|%>/;

export function isHtmlParameterType(type: unknown): boolean {
  return type === "html_string" || type === "html_string_array";
}

export function createHtmlImageResolver(
  files: readonly UploadedFile[],
  location?: MediaLocation,
  previewUrl?: (url: string) => string,
): ResolveImage {
  return (reference, field) => {
    const trimmed = reference.trim();
    if (!trimmed || externalUrl.test(trimmed)) return reference;
    const path = trimmed.replace(/^(?:\.\/|\/)+/, "");
    const scoped = path.startsWith("img/");
    const suffixOffset = trimmed.search(/[?#]/);
    const base = suffixOffset < 0 ? trimmed : trimmed.slice(0, suffixOffset);
    // A path outside the experiment's image folder belongs to the authored application.
    if (
      !scoped &&
      (base.startsWith("/") || base.replace(/^(?:\.\/)+/, "").includes("/"))
    )
      return reference;

    const exact = resolveMediaReference(reference, files, { mediaType: "img" });
    const useUrl = (url: string) => previewUrl?.(url) ?? url;
    if (exact.status === "resolved") return useUrl(exact.url);
    if (templateExpression.test(trimmed)) return reference;

    const match =
      exact.status === "missing" && suffixOffset > 0
        ? resolveMediaReference(base, files, { mediaType: "img" })
        : exact;
    if (match.status === "resolved")
      return useUrl(match.url) + trimmed.slice(suffixOffset);
    if (
      location &&
      !("url" in match) &&
      (scoped || imageFilename.test(base) || match.status === "ambiguous")
    ) {
      throw new MediaReferenceError(reference, match.status, {
        ...location,
        field: `${location.field} ${field}`,
      });
    }
    // An explicit image route still needs the experiment origin in the editor while the catalog loads.
    if (scoped && previewUrl && match.status !== "ambiguous")
      return previewUrl(trimmed);
    return reference;
  };
}

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlAttribute = DefaultTreeAdapterTypes.Element["attrs"][number];

function attributeEdit(
  html: string,
  start: number,
  end: number,
  value: string,
): TextEdit | undefined {
  const source = html.slice(start, end);
  const prefix = /^[^\t\n\f\r =]+[\t\n\f\r ]*=[\t\n\f\r ]*/.exec(source);
  if (!prefix) return undefined;
  const position = prefix[0].length;
  const quote = source[position] === "'" ? "'" : '"';
  const encoded = value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(new RegExp(quote, "g"), quote === "'" ? "&#39;" : "&quot;");
  return { start: start + position, end, value: `${quote}${encoded}${quote}` };
}

export function resolveHtmlImages(
  value: unknown,
  files: readonly UploadedFile[],
  location?: MediaLocation,
  previewUrl?: (url: string) => string,
): unknown {
  if (Array.isArray(value))
    return value.map((html) =>
      resolveHtmlImages(html, files, location, previewUrl),
    );
  if (typeof value !== "string" || !value.includes("<")) return value;
  const resolve = createHtmlImageResolver(files, location, previewUrl);
  const edits: TextEdit[] = [];
  const fragment = parseFragment(value, { sourceCodeLocationInfo: true });
  const visit = (node: HtmlNode) => {
    if (!defaultTreeAdapter.isElementNode(node)) return;
    const tag = node.tagName;
    const parent = node.parentNode;
    const parentTag =
      parent && defaultTreeAdapter.isElementNode(parent)
        ? parent.tagName
        : undefined;
    const location = node.sourceCodeLocation;
    const captureAttribute = ({ name, value: original }: HtmlAttribute) => {
      const offsets = location?.attrs?.[name];
      if (!offsets) return;
      const next = rewriteImageAttribute(
        tag,
        parentTag,
        name,
        original,
        resolve,
      );
      if (next === original) return;
      const edit = attributeEdit(
        value,
        offsets.startOffset,
        offsets.endOffset,
        next,
      );
      if (edit) edits.push(edit);
    };
    node.attrs.filter((attr) => !attr.namespace).forEach(captureAttribute);
    if (tag === "style" && location?.startTag) {
      const start = location.startTag.endOffset;
      const end = location.endTag?.startOffset ?? location.endOffset;
      const css = value.slice(start, end);
      const next = rewriteBackgroundImages(css, "stylesheet", resolve);
      if (next !== css) edits.push({ start, end, value: next });
    }
    const children =
      tag === "template" && "content" in node
        ? (node as DefaultTreeAdapterTypes.Template).content.childNodes
        : node.childNodes;
    children.forEach(visit);
  };
  fragment.childNodes.forEach(visit);
  return applyEdits(value, edits);
}
