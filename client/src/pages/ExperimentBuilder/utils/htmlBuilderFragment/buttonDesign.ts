import juice from "juice";
import {
  defaultTreeAdapter as tree,
  parseFragment,
  serialize,
  serializeOuter,
  type DefaultTreeAdapterTypes,
} from "parse5";
import { readHtmlBuilderFragment, writeHtmlBuilderFragment } from "./format";
import { htmlElements, ResponseFieldError, validateResponseFields } from "./responseFields";

export type ButtonDesign = {
  version: 1;
  source: string;
  fields: string;
};

const starter = '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;"><button style="padding:10px 20px;border-radius:6px;background:#3b82f6;color:white;border:none;font-weight:600;cursor:pointer;">Option 1</button><button style="padding:10px 20px;border-radius:6px;background:#10b981;color:white;border:none;font-weight:600;cursor:pointer;">Option 2</button><button style="padding:10px 20px;border-radius:6px;background:#f59e0b;color:white;border:none;font-weight:600;cursor:pointer;">Option 3</button></div>';

export function buttonEditorValue(entry?: { source: string; value: unknown; buttonDesign?: ButtonDesign }) {
  if (entry?.source === "typed" && entry.buttonDesign?.version === 1)
    return entry.buttonDesign.source;
  if (typeof entry?.value === "string") {
    const match = entry.value.match(/const templates = (\[.*?\]);/);
    if (match) {
      try {
        const templates = JSON.parse(match[1]);
        if (Array.isArray(templates))
          return `<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">${templates.join("")}</div>`;
      } catch (error) {
        console.error("Error parsing button templates:", error);
      }
    }
  }
  return starter;
}

function separateFields(html: string, css: string, location: string) {
  const fields = validateResponseFields(html, location);
  if (!fields.length) return;
  // Retain the field and label ancestors so layout and CSS selectors still apply.
  const roots = new Set(fields.flatMap(({ field, label }) => [field, label]));
  const retained = new Set<DefaultTreeAdapterTypes.Node>(roots);
  for (const node of roots) {
    for (let parent = node.parentNode; parent; parent = tree.getParentNode(parent)) {
      if (tree.isElementNode(parent) && parent.tagName === "button")
        throw new ResponseFieldError(`${location}: place response fields and their labels outside buttons.`);
      retained.add(parent);
    }
  }
  const fragment = fields[0].field;
  let root: DefaultTreeAdapterTypes.Node = fragment;
  for (let parent = tree.getParentNode(root); parent; parent = tree.getParentNode(root))
    root = parent;
  function prune(container: DefaultTreeAdapterTypes.ParentNode) {
    for (const child of [...container.childNodes]) {
      if (!retained.has(child)) tree.detachNode(child);
      else if (tree.isElementNode(child) && !roots.has(child)) prune(child);
    }
  }
  if (tree.isElementNode(root) || !("childNodes" in root)) return;
  prune(root);
  return writeHtmlBuilderFragment({ html: serialize(root), css });
}

export function compileButtonDesign(value: string, location = "Button template") {
  const source = readHtmlBuilderFragment(value);
  const html = source?.html ?? value;
  const fields = separateFields(html, source?.css ?? "", location);
  const fragment = parseFragment(source ? juice.inlineContent(html, source.css) : html);
  const buttons = htmlElements(fragment.childNodes).filter((node) => node.tagName === "button");
  if (!buttons.length) return undefined;
  const templates = buttons.map((button) => serializeOuter(button));
  function text(nodes: DefaultTreeAdapterTypes.ChildNode[]): string {
    return nodes.map((node) => tree.isTextNode(node) ? node.value :
      tree.isElementNode(node) ? text(node.childNodes) : "").join("");
  }
  return {
    choices: buttons.map((button) => text(button.childNodes).trim() || "Button"),
    template: `(choice, choice_index) => {
  const templates = ${JSON.stringify(templates)};
  return templates[choice_index] || templates[0];
}`,
    buttonDesign: fields && {
      version: 1 as const,
      source: source ? value : writeHtmlBuilderFragment({ html, css: "" }),
      fields,
    },
  };
}
