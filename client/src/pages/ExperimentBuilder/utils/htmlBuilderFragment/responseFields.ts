import {
  defaultTreeAdapter as tree,
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import {
  isDateOrNumberInput,
  readResponseInputBounds,
} from "../../../../../../shared/dynamic-layout/responseInput";
import { readHtmlBuilderFragment } from "./format";

export const responseAttribute = "data-expbuilder-response";

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.ChildNode;
const reserved = new Set([...Object.getOwnPropertyNames(Object.prototype), "prototype"]);

export class ResponseFieldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResponseFieldError";
  }
}

const attribute = (node: Element, name: string) =>
  node.attrs.find((item) => item.name === name)?.value;

export function htmlElements(children: Node[]): Element[] {
  return children.filter(tree.isElementNode).flatMap((node) => [
    node,
    ...htmlElements(node.childNodes),
  ]);
}

export function validateResponseFields(value: string, location = "HTML Builder") {
  if (!value.includes(responseAttribute)) return [];
  const html = readHtmlBuilderFragment(value)?.html ?? value;
  const elements = htmlElements(
    parseFragment(html, { sourceCodeLocationInfo: true }).childNodes,
  );
  const fields = elements.filter((node) => attribute(node, responseAttribute) === "1");
  if (!fields.length) return [];

  const names = new Map<string, number>();
  const idCounts = new Map<string, number>();
  const labels = new Map<string, Element>();
  for (const element of elements) {
    const id = attribute(element, "id");
    const target = attribute(element, "for");
    if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    if (element.tagName === "label" && target) labels.set(target, element);
  }

  return fields.map((field) => {
    const line = field.sourceCodeLocation?.startLine ?? 1;
    const name = attribute(field, "name") ?? "";
    const type = attribute(field, "type")?.toLowerCase();
    const id = attribute(field, "id");
    const fail = (message: string): never => {
      throw new ResponseFieldError(
        `${location}, line ${line}${name ? ` (${JSON.stringify(name)})` : ""}: ${message}`,
      );
    };
    if (field.tagName !== "input" || !isDateOrNumberInput(type))
      return fail("Response fields must be date or number inputs.");
    if (!name || name.trim() !== name || reserved.has(name))
      fail("Enter a non-empty response name without leading or trailing spaces or reserved keys.");
    const firstLine = names.get(name);
    if (firstLine !== undefined)
      fail(`Duplicate response name. First used on line ${firstLine}.`);
    names.set(name, line);
    if (!id || /\s/.test(id) || idCounts.get(id) !== 1)
      fail("Give the response input a unique HTML ID.");
    let label = id ? labels.get(id) : undefined;
    for (let parent = field.parentNode; parent && tree.isElementNode(parent); parent = parent.parentNode) {
      if (parent.tagName === "button") fail("Place response fields outside buttons.");
      if (!label && parent.tagName === "label" && !attribute(parent, "for"))
        label = parent;
    }
    const hasText = (nodes: Node[]): boolean => nodes.some((node) =>
      tree.isTextNode(node) ? !!node.value.trim() :
        tree.isElementNode(node) && hasText(node.childNodes),
    );
    if (!label || !hasText(label.childNodes))
      fail("Associate a visible label with the response input.");
    const bounds = readResponseInputBounds(
      type,
      attribute(field, "min"),
      attribute(field, "max"),
    );
    if (bounds.error) fail(bounds.error);
    return { field, label: label!, name, type, line };
  });
}
