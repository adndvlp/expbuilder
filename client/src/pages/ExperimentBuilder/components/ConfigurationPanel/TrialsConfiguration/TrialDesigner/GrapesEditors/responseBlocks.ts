import type { Component, Editor } from "grapesjs";
import { isDateOrNumberInput } from "../../../../../../../../../shared/dynamic-layout/responseInput";
import { responseAttribute } from "../../../../../utils/htmlBuilderFragment/responseFields";

const componentType = "expbuilder-response-input";
const labelTrait = "expbuilder-response-label";
const wrapperClass = "expbuilder-response-field";
const variants = { date: "Date (calendar)", number: "Number" };

const descendants = (root: Component): Component[] =>
  root.components().models.flatMap((child) => [child, ...descendants(child)]);
const responseInputs = (root: Component) =>
  [root, ...root.findType(componentType)].filter(
    (input) => input.getAttributes()[responseAttribute] === "1",
  );

function findLabel(root: Component, input: Component, id = input.getAttributes().id) {
  const named = id && descendants(root).find((label) =>
    label.get("tagName") === "label" && label.getAttributes().for === id,
  );
  if (named) return named;
  for (let parent = input.parent(); parent; parent = parent.parent()) {
    if (parent.get("tagName") === "label" && !parent.getAttributes().for)
      return parent;
  }
}

function available(used: Set<string>, base: string) {
  let result = base;
  for (let i = 2; used.has(result); i++) result = `${base}_${i}`;
  return result;
}

function textContent(value: string) {
  const span = document.createElement("span");
  span.textContent = value;
  return { type: "textnode", content: span.innerHTML };
}

function assignIdentity(
  editor: Editor,
  input: Component,
  label?: Component,
  fresh = false,
  labelText?: string,
) {
  const root = editor.getWrapper()!;
  const { name, id, type: rawType } = input.getAttributes();
  const type = String(rawType).toLowerCase();
  if (!isDateOrNumberInput(type)) return;
  const names = new Set(responseInputs(root).filter((field) => field !== input)
    .map((field) => field.getAttributes().name));
  const ids = new Set(descendants(root).filter((field) => field !== input)
    .map((field) => field.getAttributes().id));
  const responseName = available(names, name?.trim() || type);
  const baseId = `response-${responseName.replace(/\s+/g, "-")}`;
  const inputId = available(ids, !fresh && id && !/\s/.test(id) ? id : baseId);
  input.setId(inputId);
  input.addAttributes({ [responseAttribute]: "1", name: responseName });
  if (label) {
    label.addAttributes({ for: inputId });
  } else {
    input.parent()?.append({
      tagName: "label",
      attributes: { for: inputId },
      components: [textContent(labelText || variants[type])],
    }, { at: input.index() });
  }
}

function initializeBlock(editor: Editor, block: Component) {
  const input = responseInputs(block)[0];
  if (!input) return;
  const label = descendants(block).find((child) => child.get("tagName") === "label");
  editor.UndoManager.skip(() => assignIdentity(editor, input, label, true));
  return input;
}

export function registerResponseComponents(editor: Editor) {
  editor.Traits.addType(labelTrait, {
    eventCapture: ["change"],
    createInput() {
      const input = document.createElement("input");
      input.setAttribute("aria-label", "Field label");
      return input;
    },
    onUpdate({ component, elInput }) {
      elInput.value = findLabel(editor.getWrapper()!, component)?.getEl()?.textContent?.trim() ?? "";
    },
    onChange() {
      const input = this.getComponent();
      const label = findLabel(editor.getWrapper()!, input);
      if (!label) return;
      for (const child of [...label.components().models]) {
        if (child !== input && !child.findType(componentType).includes(input)) child.remove();
      }
      label.append(textContent(this.getInputElem().value), { at: 0 });
    },
  });
  editor.Components.addType(componentType, {
    isComponent(element) {
      if (element.tagName !== "INPUT") return false;
      const type = element.getAttribute("type")?.toLowerCase();
      return isDateOrNumberInput(type) ? { type: componentType, name: variants[type] } : false;
    },
    model: {
      defaults: {
        tagName: "input",
        void: true,
        droppable: false,
        delegate: {
          copy: (input: Component) =>
            input.closest(`.${wrapperClass}`) ?? input,
        },
        traits: [
          {
            type: "button",
            name: "capture-response",
            text: "Capture Answer",
            command: () => {
              const input = editor.Traits.getComponent();
              if (!input) return;
              assignIdentity(editor, input, findLabel(editor.getWrapper()!, input));
              const attrs = input.getAttributes();
              if (String(attrs.type).toLowerCase() === "number" && !attrs.step)
                input.addAttributes({ step: "any" });
              editor.Traits.select(input);
            },
          },
          { type: labelTrait, name: "response-label", label: "Field Label" },
          { name: "name", label: "Response Name" },
          { name: "min", label: "Minimum" },
          { name: "max", label: "Maximum" },
          { type: "checkbox", name: "required", label: "Required" },
          {
            type: "checkbox",
            name: "data-expbuilder-deferred",
            label: "Collect if not displayed",
            valueTrue: "1",
            valueFalse: "0",
          },
        ],
      },
    },
  });
  const clones = new Set<Component>();
  editor.on("component:clone", (clone: Component) => {
    if (!clones.size) queueMicrotask(() => {
      const root = editor.getWrapper();
      if (!root) return clones.clear();
      editor.UndoManager.skip(() => {
        for (const entry of clones) {
          if (clones.has(entry.parent()!)) continue;
          for (const input of responseInputs(entry)) {
            if (!responseInputs(root).includes(input)) continue;
            const name = input.getAttributes().name;
            const original = responseInputs(root).find((field) =>
              !clones.has(field) && field.getAttributes().name === name,
            );
            const previousId = original?.getAttributes().id;
            const labelText = original && findLabel(root, original)?.getEl()?.textContent;
            assignIdentity(editor, input, findLabel(entry, input, previousId), true, labelText ?? undefined);
          }
        }
      });
      clones.clear();
    });
    clones.add(clone);
  });
  editor.on("block:drag:stop", (component: Component | Component[] | undefined, block) => {
    const dropped = Array.isArray(component) ? component[0] : component;
    if (dropped && String(block?.getId()).startsWith("expbuilder-response-"))
      initializeBlock(editor, dropped);
  });
}

export function registerResponseBlocks(editor: Editor) {
  for (const [type, label] of Object.entries(variants)) {
    const content = `<div class="${wrapperClass}"><label for="response-${type}">${label}</label> <input type="${type}" id="response-${type}" name="${type}" ${responseAttribute}="1"${type === "number" ? ' step="any"' : ""}></div>`;
    editor.BlockManager.add(`expbuilder-response-${type}`, {
      label,
      category: "Response Fields",
      select: true,
      content,
      onClick: () => {
        const block = editor.addComponents(content)[0];
        if (block) editor.select(initializeBlock(editor, block) ?? block);
      },
    });
  }
}
