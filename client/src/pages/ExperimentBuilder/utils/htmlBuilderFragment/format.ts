import {
  defaultTreeAdapter as tree,
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import { scopeHtmlBuilderCss } from "./scopeCss";

const versionAttribute = "data-expbuilder-html";
const stylesheetAttribute = "data-expbuilder-html-styles";
const scopeAttribute = "data-expbuilder-html-scope";
const version = "1";

export type HtmlBuilderSource = { html: string; css: string };
export type HtmlFragmentIdentity = readonly (string | number)[];
type HtmlNode = DefaultTreeAdapterTypes.ChildNode;

function isWhiteSpace(node: HtmlNode): boolean {
  return tree.isTextNode(node) && !node.value.trim();
}

function findRoots(value: string) {
  if (!value.includes(versionAttribute)) return [];
  return parseFragment(value, {
    sourceCodeLocationInfo: true,
  }).childNodes.filter((node) => !isWhiteSpace(node));
}

export function hasHtmlBuilderFormat(value: string): boolean {
  if (!value.includes(versionAttribute)) return false;
  return findRoots(value).some(
    (node) =>
      tree.isElementNode(node) &&
      node.attrs.some(
        ({ name }) => name === versionAttribute || name === scopeAttribute,
      ),
  );
}

function assertFragmentBody(node: HtmlNode) {
  if (!tree.isElementNode(node)) return;
  if (
    [
      "style",
      "link",
      "script",
      "iframe",
      "object",
      "embed",
      "base",
      "meta",
    ].includes(node.tagName)
  ) {
    throw new Error(`HTML Builder HTML: unsupported <${node.tagName}> element`);
  }
  for (const { name, value } of node.attrs) {
    if (
      [versionAttribute, stylesheetAttribute, scopeAttribute].includes(name)
    ) {
      throw new Error("HTML Builder HTML: reserved fragment attribute");
    }
    if (
      /^on/i.test(name) ||
      name === "srcdoc" ||
      (["href", "src", "action", "formaction"].includes(name) &&
        /^(?:javascript|vbscript):/i.test(value.replace(/[\x00-\x20]/g, "")))
    ) {
      throw new Error(`HTML Builder HTML: unsupported ${name} attribute`);
    }
  }
  const children =
    node.tagName === "template" && "content" in node
      ? tree.getTemplateContent(node as DefaultTreeAdapterTypes.Template)
          .childNodes
      : node.childNodes;
  children.forEach(assertFragmentBody);
}

export function readHtmlBuilderFragment(value: string): HtmlBuilderSource | undefined {
  const roots = findRoots(value);
  const root = roots.find(
    (node) =>
      tree.isElementNode(node) &&
      node.attrs.some(({ name }) => name === versionAttribute),
  );
  if (!root || !tree.isElementNode(root)) return undefined;
  if (
    root.attrs.find(({ name }) => name === versionAttribute)?.value !== version
  ) {
    throw new Error("HTML Builder HTML: unsupported fragment version");
  }

  const [style, ...content] = root.childNodes;
  const rootEnd = root.sourceCodeLocation?.endTag?.startOffset;
  if (
    roots.length !== 1 ||
    root.tagName !== "div" ||
    root.attrs.length !== 1 ||
    rootEnd === undefined ||
    !style ||
    !tree.isElementNode(style) ||
    style.tagName !== "style" ||
    style.attrs.length !== 1 ||
    style.attrs[0].name !== stylesheetAttribute ||
    !style.sourceCodeLocation?.startTag ||
    !style.sourceCodeLocation.endTag
  ) {
    throw new Error(
      "HTML Builder HTML: invalid fragment or missing stylesheet",
    );
  }
  content.forEach(assertFragmentBody);
  return {
    html: value.slice(style.sourceCodeLocation.endTag.endOffset, rootEnd),
    css: value.slice(
      style.sourceCodeLocation.startTag.endOffset,
      style.sourceCodeLocation.endTag.startOffset,
    ),
  };
}

export function writeHtmlBuilderFragment({ html, css }: HtmlBuilderSource): string {
  if (/<\/style(?=[\t\n\f\r />])/i.test(css)) {
    throw new Error(
      "HTML Builder CSS: the stylesheet contains an HTML closing tag",
    );
  }
  const value = `<div ${versionAttribute}="${version}"><style ${stylesheetAttribute}>${css}</style>${html}</div>`;
  const source = readHtmlBuilderFragment(value);
  if (source?.html !== html || source.css !== css) {
    throw new Error(
      "HTML Builder HTML: the content must fit inside a single fragment",
    );
  }
  scopeHtmlBuilderCss(css, `[${scopeAttribute}]`);
  return value;
}

function scopeId(identity: HtmlFragmentIdentity, value: string): string {
  // FNV-1a over UTF-16 bytes gives a stable token in the client and Node.
  const input = JSON.stringify([identity, value]);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < input.length; index++) {
    const code = input.charCodeAt(index);
    hash = BigInt.asUintN(64, (hash ^ BigInt(code & 0xff)) * 0x100000001b3n);
    hash = BigInt.asUintN(64, (hash ^ BigInt(code >>> 8)) * 0x100000001b3n);
  }
  return hash.toString(16);
}

export function projectHtmlBuilderFragment(
  value: string,
  identity: HtmlFragmentIdentity,
): string {
  const source = readHtmlBuilderFragment(value);
  if (!source) return value;
  const scope = `${scopeAttribute}="${scopeId(identity, value)}"`;
  const css = scopeHtmlBuilderCss(source.css, `[${scope}]`);
  return `<div ${scope}><style>${css}</style>${source.html}</div>`;
}
