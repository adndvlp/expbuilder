import grapesjs, { type Editor } from "grapesjs";
import { writeHtmlBuilderFragment, type HtmlBuilderSource } from "../../../../../../utils/htmlBuilderFragment/format";
import { checkInsertConflicts, prepareCodeInput } from "./codeInput";
import { registerResponseComponents } from "../responseBlocks";
import { validateResponseFields } from "../../../../../../utils/htmlBuilderFragment/responseFields";

export type CodeMode = "edit" | "insert";
type AcceptedCode = { source: HtmlBuilderSource; baseline: HtmlBuilderSource };
const sourceKey = "expBuilderHtmlCode";

export const htmlParserOptions = {
  allowScripts: false,
  allowUnsafeAttr: false,
  allowUnsafeAttrValue: false,
  keepEmptyTextNodes: true,
};

export function canvasSource(
  editor: Editor,
  keepAllCss: boolean,
): HtmlBuilderSource {
  const html = editor.getHtml().replace(/^<body(?:\s[^>]*)?>|<\/body>$/gi, "");
  if (!keepAllCss) return { html, css: editor.getCss() ?? "" };
  // GrapesJS otherwise emits inline declarations again as synthetic ID rules.
  const config = editor.getConfig();
  const avoidInlineStyle = config.avoidInlineStyle;
  config.avoidInlineStyle = true;
  try {
    return {
      html,
      css:
        editor.getCss({ avoidProtected: true, keepUnusedStyles: true }) ?? "",
    };
  } finally {
    config.avoidInlineStyle = avoidInlineStyle;
  }
}

export function getAcceptedCode(
  editor: Editor,
): AcceptedCode | null | undefined {
  return editor.getWrapper()?.get(sourceKey);
}

export function readCode(
  editor: Editor,
  accepted = getAcceptedCode(editor),
): HtmlBuilderSource {
  const current = canvasSource(editor, true);
  if (!accepted) return current;
  return {
    html:
      current.html === accepted.baseline.html
        ? accepted.source.html
        : current.html,
    css:
      current.css === accepted.baseline.css ? accepted.source.css : current.css,
  };
}

export function trackCode(editor: Editor, source?: HtmlBuilderSource) {
  editor
    .getWrapper()
    ?.set(
      sourceKey,
      source ? { source, baseline: canvasSource(editor, true) } : null,
      { silent: true },
    );
}

function markupSignature(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const signature = (node: Node): unknown => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (!(node instanceof Element)) return undefined;
    const attributes = Array.from(node.attributes, ({ name, value }) => {
      if (name !== "style") return [name, value];
      const inline = document.createElement("span").style;
      inline.cssText = value;
      return [name, inline.cssText];
    }).sort(([left], [right]) => left.localeCompare(right));
    const content = node instanceof HTMLTemplateElement ? node.content : node;
    return [node.localName, node.namespaceURI, attributes, children(content)];
  };
  const children = (node: Node) =>
    Array.from(node.childNodes, signature).filter(
      (child) => child !== undefined,
    );
  return JSON.stringify(children(template.content));
}

function cascadeSignature(css: string): string {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const properties = new Map<
    string,
    { selector: string; value: string; priority: string }[]
  >();
  const order: string[] = [];
  function visit(rules: CSSRuleList, context: string[]) {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        for (const name of rule.style) {
          const declaration = {
            selector: JSON.stringify([context, rule.selectorText]),
            value: rule.style.getPropertyValue(name),
            priority: rule.style.getPropertyPriority(name),
          };
          const property = properties.get(name) ?? [];
          const previous = property.findIndex(
            ({ selector }) => selector === declaration.selector,
          );
          if (
            previous < 0 ||
            !property[previous].priority ||
            declaration.priority
          ) {
            if (previous >= 0) property.splice(previous, 1);
            property.push(declaration);
            properties.set(name, property);
          }
          order.push(JSON.stringify([name, declaration]));
        }
      } else if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
        visit(rule.cssRules, [
          ...context,
          rule.cssText.slice(0, rule.cssText.indexOf("{")).trim(),
        ]);
      }
    }
  }
  visit(sheet.cssRules, []);
  // Rules for independent properties may be re-ordered by GrapesJS. For a
  // given property, changing the order of matching declarations can change the cascade.
  return JSON.stringify(
    properties.has("all")
      ? order
      : [...properties.entries()].sort(([a], [b]) => a.localeCompare(b)),
  );
}

type Change = {
  mode: CodeMode;
  draft: HtmlBuilderSource;
  source: HtmlBuilderSource;
  replaceMarkup: boolean;
};

function importChange(editor: Editor, change: Change) {
  const config = editor.getConfig();
  config.forceClass = false;
  config.avoidInlineStyle = false;
  if (change.mode === "edit") {
    editor.setStyle([]);
    if (change.replaceMarkup) editor.setComponents(change.draft.html);
  } else if (change.draft.html.trim()) {
    editor.addComponents(change.draft.html);
  }
  if (change.draft.css.trim()) editor.addStyle(change.draft.css);
}

export function applyCode(
  editor: Editor,
  input: HtmlBuilderSource,
  mode: CodeMode,
  emptyCanvas: boolean,
) {
  const draft = prepareCodeInput(input);
  const previous = readCode(editor);
  if (mode === "insert" && !draft.html.trim() && !draft.css.trim()) return;
  if (
    mode === "edit" &&
    getAcceptedCode(editor) &&
    draft.html === previous.html &&
    draft.css === previous.css
  )
    return;
  const insert = mode === "insert" && !emptyCanvas;
  if (insert) checkInsertConflicts(previous.html, draft);
  const change: Change = {
    mode: insert ? "insert" : "edit",
    draft,
    source: insert
      ? {
          html: previous.html + draft.html,
          css: [previous.css, draft.css].filter(Boolean).join("\n"),
        }
      : draft,
    replaceMarkup: emptyCanvas || draft.html !== previous.html,
  };
  if (insert) writeHtmlBuilderFragment(change.source);
  validateResponseFields(change.source.html);

  const snapshot = structuredClone(editor.getProjectData());
  const staging = grapesjs.init({
    headless: true,
    storageManager: false,
    projectData: structuredClone(snapshot),
    avoidInlineStyle: false,
    forceClass: false,
    parser: { optionsHtml: htmlParserOptions },
    plugins: [registerResponseComponents],
  });
  try {
    importChange(staging, change);
    const rendered = canvasSource(staging, true);
    validateResponseFields(rendered.html);
    if (
      markupSignature(change.source.html) !== markupSignature(rendered.html)
    ) {
      throw new Error(
        "HTML Builder HTML: GrapesJS would change the structure, attributes or text. Adjust the fragment before applying it.",
      );
    }
    if (
      cascadeSignature(change.source.css) !== cascadeSignature(rendered.css)
    ) {
      throw new Error(
        "HTML Builder CSS: GrapesJS would change the selectors, declarations or cascade. Adjust the stylesheet before applying it.",
      );
    }
  } finally {
    staging.destroy();
  }

  const selection = editor
    .getSelectedAll()
    .map((component) => component.getId());
  const config = editor.getConfig();
  const { forceClass, avoidInlineStyle } = config;
  try {
    // GrapesJS groups model changes made in the same synchronous operation.
    importChange(editor, change);
    editor.getWrapper()?.set(sourceKey, {
      source: change.source,
      baseline: canvasSource(editor, true),
    });
  } catch (error) {
    config.forceClass = forceClass;
    config.avoidInlineStyle = avoidInlineStyle;
    editor.loadProjectData(snapshot);
    editor.UndoManager.clear();
    editor.select(
      selection.flatMap(
        (id) => editor.getWrapper()?.find(`#${CSS.escape(id)}`) ?? [],
      ),
    );
    throw error;
  }
  editor.trigger("update");
}
