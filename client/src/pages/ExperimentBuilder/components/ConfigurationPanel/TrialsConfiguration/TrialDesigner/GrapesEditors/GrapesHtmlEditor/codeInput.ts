import type { CssNode, Declaration, WalkContext } from "css-tree";
import parseCss from "css-tree/parser";
import walkCss from "css-tree/walker";
import {
  defaultTreeAdapter as tree,
  parse,
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import {
  writeHtmlBuilderFragment,
  type HtmlBuilderSource,
} from "../../../../../../utils/htmlBuilderFragment/format";
import {
  applyEdits,
  type TextEdit,
} from "../../../../../../utils/htmlImageReferences/imageAttributes";

function checkDeclarations(
  css: string,
  context: "stylesheet" | "declarationList",
  startLine = 1,
) {
  if (typeof globalThis.CSS?.supports !== "function") return;
  walkCss(parseCss(css, { context, positions: true }), {
    visit: "Declaration",
    enter(this: WalkContext, node: Declaration) {
      if (context === "stylesheet" && !this.rule) return;
      const value = node.value.loc;
      if (
        !value ||
        globalThis.CSS.supports(
          node.property,
          css.slice(value.start.offset, value.end.offset),
        )
      )
        return;
      const line = startLine + (node.loc?.start.line ?? 1) - 1;
      throw new Error(
        `HTML Builder CSS (line ${line}): invalid or unsupported value for ${node.property}`,
      );
    },
  });
}

export function prepareCodeInput({
  html,
  css,
}: HtmlBuilderSource): HtmlBuilderSource {
  const document = parse(html, { sourceCodeLocationInfo: true });
  const root = document.childNodes.find(tree.isElementNode);
  if (
    document.childNodes.some(tree.isDocumentTypeNode) ||
    root?.sourceCodeLocation ||
    root?.childNodes.some(
      (node) => tree.isElementNode(node) && node.sourceCodeLocation,
    )
  ) {
    throw new Error(
      "HTML Builder HTML: paste a fragment rather than a complete document",
    );
  }
  const fragment = parseFragment(html, {
    sourceCodeLocationInfo: true,
    onParseError(error) {
      throw new Error(
        `HTML Builder HTML (line ${error.startLine}, column ${error.startCol}): ${error.code}`,
      );
    },
  });
  const sheets: string[] = [];
  const edits: TextEdit[] = [];
  function visit(node: DefaultTreeAdapterTypes.ChildNode) {
    if (!tree.isElementNode(node)) return;
    if (node.tagName === "style") {
      const location = node.sourceCodeLocation;
      const invalidAttribute = node.attrs.find(
        ({ name, value }) =>
          name !== "media" &&
          !(name === "type" && value.toLowerCase() === "text/css"),
      );
      if (invalidAttribute || !location?.startTag || !location.endTag) {
        throw new Error(
          `HTML Builder HTML (line ${location?.startLine ?? 1}): unsupported style block`,
        );
      }
      const sheet = html.slice(
        location.startTag.endOffset,
        location.endTag.startOffset,
      );
      const media = node.attrs
        .find(({ name }) => name === "media")
        ?.value.trim();
      sheets.push(media ? `@media ${media} {\n${sheet}\n}` : sheet);
      edits.push({
        start: location.startOffset,
        end: location.endOffset,
        value: "",
      });
      return;
    }
    const reserved = node.attrs.find(({ name }) =>
      name.startsWith("data-gjs-"),
    );
    if (reserved) {
      const line = node.sourceCodeLocation?.attrs?.[reserved.name]?.startLine;
      throw new Error(
        `HTML Builder HTML (line ${line ?? 1}): ${reserved.name} is reserved by the editor`,
      );
    }
    const inline = node.attrs.find(({ name }) => name === "style");
    if (inline)
      checkDeclarations(
        inline.value,
        "declarationList",
        node.sourceCodeLocation?.attrs?.style?.startLine,
      );
    node.childNodes.forEach(visit);
  }
  fragment.childNodes.forEach(visit);
  const source = {
    html: applyEdits(html, edits),
    css: [...sheets, css].join("\n"),
  };
  writeHtmlBuilderFragment(source);
  checkDeclarations(source.css, "stylesheet");
  return source;
}

function detachedHtml(html: string): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}

export function checkInsertConflicts(
  existing: string,
  snippet: HtmlBuilderSource,
) {
  const existingIds = new Set(
    Array.from(
      detachedHtml(existing).querySelectorAll("[id]"),
      (element) => element.id,
    ),
  );
  for (const element of detachedHtml(snippet.html).querySelectorAll("[id]")) {
    if (existingIds.has(element.id))
      throw new Error(
        `HTML Builder HTML: duplicate ID ${JSON.stringify(element.id)}`,
      );
    existingIds.add(element.id);
  }

  const existingNodes = detachedHtml(existing);
  if (!existingNodes.querySelector("*")) return;
  walkCss(parseCss(snippet.css, { positions: true }), {
    visit: "Rule",
    enter(node) {
      if (node.prelude.type !== "SelectorList") return;
      node.prelude.children.forEach((selector) => {
        if (selector.type !== "Selector") return;
        const parts = selector.children.toArray();
        const raw = (part: CssNode) =>
          snippet.css.slice(part.loc!.start.offset, part.loc!.end.offset);
        const subject = [];
        for (const part of parts.reverse()) {
          if (part.type === "Combinator") break;
          if (
            [
              "TypeSelector",
              "ClassSelector",
              "IdSelector",
              "AttributeSelector",
            ].includes(part.type)
          )
            subject.unshift(raw(part));
        }
        const text = raw(selector);
        // Check the subject without hover, media or ancestor constraints. An
        // insertion must remain independent when those conditions later change.
        let matches = true;
        try {
          matches = !!existingNodes.querySelector(subject.join("") || "*");
        } catch {
          /* A selector we cannot check may affect existing content. */
        }
        if (matches) {
          throw new Error(
            `HTML Builder CSS (line ${selector.loc?.start.line ?? 1}): ${text} may affect the existing design. Use Edit code to change the whole design.`,
          );
        }
      });
    },
  });
}
