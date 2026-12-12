import { responseAttribute, ResponseFieldError, validateResponseFields } from "./responseFields";

type Node = Record<string, unknown>;
const record = (node: unknown): node is Node =>
  Boolean(node) && typeof node === "object" && !Array.isArray(node);
const children = (node: Node, key: string): Node[] => {
  const list = node[key];
  return Array.isArray(list) ? list.filter(record) : [];
};

// Each repeating panel or detail row has its own response data object. Native
// names may be shared by Survey questions. Only reject collisions with HTML fields.
export function validateSurveyResponseNames(survey: Node, location: string) {
  function checkScope(nodes: Node[], scope: string) {
    const names = new Map<string, string>();
    const htmlQuestions: Node[] = [];
    const visit = (node: Node) => {
      const { name, type, valueName } = node;
      if (typeof type === "string" && type !== "panel" && typeof name === "string") {
        for (const key of [name, valueName]) {
          if (typeof key === "string" && key) names.set(key, `question "${name}"`);
        }
      }
      if (type === "html") htmlQuestions.push(node);
      for (const child of children(node, "elements")) visit(child);
      for (const key of ["templateElements", "detailElements"]) {
        const list = children(node, key);
        if (list.length) checkScope(list, `${scope} / ${name ?? key}`);
      }
    };
    nodes.forEach(visit);
    for (const question of htmlQuestions) {
      const variants = typeof question.html === "string" ? [question.html] :
        record(question.html) ? Object.values(question.html) : [];
      const html = variants.find((item): item is string =>
        typeof item === "string" && item.includes(responseAttribute),
      );
      if (!html) continue;
      const owner = `HTML in question "${question.name}"`;
      for (const field of validateResponseFields(html, `${scope} / ${owner}`)) {
        const previous = names.get(field.name);
        if (previous)
          throw new ResponseFieldError(`${scope}: response "${field.name}" in ${owner} conflicts with ${previous}.`);
        names.set(field.name, owner);
      }
    }
  }
  const pages = children(survey, "pages");
  const elements = pages.length ? pages.flatMap((page) => children(page, "elements")) :
    children(survey, "elements");
  checkScope(elements, location);
}
