import type { CssNode, Selector, WalkContext } from "css-tree";
import parse from "css-tree/parser";
import { ident } from "css-tree/utils";
import walk from "css-tree/walker";
import {
  applyEdits,
  type TextEdit,
} from "../htmlImageReferences/imageAttributes";

const conditionalRules = new Set(["media", "supports"]);
const combinators = new Set([" ", ">", "+", "~"]);
const selectorName = (name: string) => ident.decode(name).toLowerCase();

function cssError(message: string, node?: CssNode): never {
  const start = node?.loc?.start;
  throw new Error(
    `HTML Builder CSS${start ? ` (line ${start.line}, column ${start.column})` : ""}: ${message}`,
  );
}

function scopeSelector(selector: Selector, anchor: string): TextEdit[] {
  const parts = selector.children.toArray();
  const boundary = parts.findIndex((part) => part.type === "Combinator");
  const firstCompound = parts.slice(0, boundary < 0 ? parts.length : boundary);
  const edits: TextEdit[] = [];
  if (!firstCompound.length) cssError("Expected a complete selector", selector);

  walk(selector, (node) => {
    if (node.type === "Raw" || node.type === "NestingSelector") {
      cssError("Unsupported selector", node);
    }
    if (node.type === "Combinator" && !combinators.has(node.name)) {
      cssError(`Unsupported combinator ${node.name}`, node);
    }
    if (
      node.type === "TypeSelector" &&
      /(?:^|\|)(?:html|body)$/.test(selectorName(node.name))
    ) {
      cssError(
        `Use :root in place of the ${node.name} document selector`,
        node,
      );
    }
    if (
      node.type !== "PseudoClassSelector" &&
      node.type !== "PseudoElementSelector"
    )
      return;
    const name = selectorName(node.name);
    if (["host", "host-context", "slotted"].includes(name)) {
      cssError(`Unsupported selector ${name}`, node);
    }
    if (
      node.type !== "PseudoClassSelector" ||
      !["root", "scope"].includes(name)
    )
      return;
    const next = parts[boundary];
    if (
      !firstCompound.includes(node) ||
      node.children ||
      (next?.type === "Combinator" && ![" ", ">"].includes(next.name))
    ) {
      cssError(
        `:${name} must select the fragment root or one of its descendants`,
        node,
      );
    }
    const offsets = node.loc!;
    edits.push({
      start: offsets.start.offset,
      end: offsets.end.offset,
      value: anchor,
    });
  });

  const start = selector.loc!.start.offset;
  // :where() contributes no specificity. The attribute replacing :root has
  // the same specificity as the original pseudo-class.
  return edits.length
    ? edits
    : [{ start, end: start, value: `:where(${anchor}) ` }];
}

export function scopeHtmlBuilderCss(css: string, anchor: string): string {
  const tree = parse(css, {
    positions: true,
    onParseError(error) {
      cssError(
        `${error.message} at line ${error.line}, column ${error.column}`,
      );
    },
  });
  const edits: TextEdit[] = [];
  walk(tree, {
    enter(this: WalkContext, node: CssNode) {
      if (
        node.type === "Atrule" &&
        !conditionalRules.has(selectorName(node.name))
      ) {
        cssError(`Unsupported @${node.name} rule`, node);
      }
      if (node.type !== "Rule") return;
      if (this.rule) cssError("Nested style rules are unsupported", node);
      if (node.prelude.type !== "SelectorList")
        cssError("Expected a selector", node.prelude);
      node.prelude.children.forEach((selector) => {
        if (selector.type !== "Selector")
          cssError("Expected a selector", selector);
        edits.push(...scopeSelector(selector, anchor));
      });
    },
  });
  return applyEdits(css, edits);
}
