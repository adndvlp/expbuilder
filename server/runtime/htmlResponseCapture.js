// This factory is also embedded in generated experiment artifacts.
export function createHtmlResponseCapture(root, options = {}) {
  const selector = 'input[data-expbuilder-response="1"]';
  const document = root.ownerDocument ?? root;
  const view = document.defaultView;
  const fields = new Map();
  const roots = new Set();
  const active = new Map();
  const reserved = new Set([...Object.getOwnPropertyNames(Object.prototype), "prototype"]);
  const observedAttributes = ["hidden", "style", "class", "disabled", "required", "min", "max", "step", "name", "type", "data-expbuilder-response"];
  let disposed = false;
  let firstError;

  function describe(input) {
    const labels = Array.from(input.labels ?? []);
    if (!labels.length && input.id) {
      for (const label of input.getRootNode().querySelectorAll("label[for]")) {
        if (label.htmlFor === input.id) labels.push(label);
      }
    }
    if (!labels.length && input.closest("label")) labels.push(input.closest("label"));
    return {
      name: input.name,
      type: input.type,
      label: labels.map((label) => label.textContent?.trim())
        .filter(Boolean).join(" ") || input.getAttribute("aria-label") || input.name,
      min: input.min,
      max: input.max,
      step: input.step,
      required: input.required,
      form: input.form?.id ?? null,
    };
  }

  function read(input) {
    const raw = input.value;
    if (input.validity.badInput) return { raw, error: input.validationMessage || "Enter a valid value." };
    if (!raw) return input.required
      ? { raw, error: input.validationMessage || "Enter a value." }
      : { raw, value: null };
    if (!input.validity.valid)
      return { raw, error: input.validationMessage || "Enter a valid value." };
    if (input.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(raw))
      return { raw, value: raw };
    if (input.type === "number" && Number.isFinite(input.valueAsNumber))
      return { raw, value: input.valueAsNumber };
    return { raw, error: "Enter a valid date or number." };
  }

  function candidate(input) {
    return input instanceof view.HTMLInputElement &&
      input.matches(selector) && !input.matches(":disabled") &&
      !input.closest("[inert]") && (!options.exclude || !input.closest(options.exclude));
  }

  function visible(input) {
    return input.isConnected && input.getClientRects().length > 0 &&
      view.getComputedStyle(input).visibility === "visible";
  }

  function responseName(input) {
    const name = input.name;
    if (!name || name.trim() !== name || reserved.has(name))
      throw new Error(`Invalid HTML response name: ${JSON.stringify(name)}.`);
    if (input.type !== "number" && input.type !== "date")
      throw new Error(`HTML response "${name}" must be a date or number.`);
    return name;
  }

  function update(field, input, notify = true) {
    const before = field.value;
    const beforeRaw = field.raw;
    const beforeError = field.error;
    const current = read(input);
    Object.assign(field, input.isConnected ? describe(input) : {}, current, {
      error: current.error,
      value: current.value,
      node: input,
    });
    if (notify && (before !== field.value || beforeRaw !== field.raw || beforeError !== field.error))
      options.onValue?.(field);
  }

  function refresh() {
    if (disposed) return;
    options.prepareRoot?.(root);
    active.clear();
    const seenRoots = new Set();
    const observed = [];
    const walk = (container) => {
      seenRoots.add(container);
      for (const element of container.querySelectorAll("*")) {
        if (options.exclude && element.closest(options.exclude)) continue;
        if (element.shadowRoot) walk(element.shadowRoot);
        if (candidate(element) && visible(element)) observed.push(element);
      }
    };
    walk(root);
    syncRoots(seenRoots);
    for (const input of observed) {
      const name = responseName(input);
      if (active.has(name)) throw new Error(`Duplicate HTML response "${name}".`);
      if (input.form?.id === "jspsych-survey-html-form" &&
          [...input.form.elements].some((other) =>
            other !== input && other.name === name && !other.disabled,
          )) throw new Error(`Form field "${name}" conflicts with a marked HTML response.`);
      active.set(name, input);
    }
    for (const [name, input] of active) {
      const existing = fields.get(name);
      const scope = input.closest("[data-expbuilder-html-scope]")?.getAttribute("data-expbuilder-html-scope") ?? "";
      const identity = scope + "#" + input.id;
      if (existing?.identity && existing.identity !== identity && !options.scopeByName)
        throw new Error(`HTML response "${name}" was also used in another fragment of this trial.`);
      if (existing?.type && existing.type !== input.type)
        throw new Error(`HTML response "${name}" changed input type.`);
      if (existing && existing.node !== input && existing.raw !== undefined)
        input.value = existing.raw;
      const field = existing ?? {};
      field.identity = identity;
      fields.set(name, field);
      update(field, input);
    }
  }

  function observe() {
    try {
      refresh();
      firstError = undefined;
    } catch (error) {
      if (!firstError) options.onError?.(error);
      firstError ??= error;
    }
  }

  const observer = new view.MutationObserver(observe);
  function syncRoots(current) {
    let changed = roots.size !== current.size;
    for (const currentRoot of roots) {
      if (current.has(currentRoot)) continue;
      currentRoot.removeEventListener("input", change, true);
      currentRoot.removeEventListener("change", change, true);
      roots.delete(currentRoot);
      changed = true;
    }
    if (changed || [...current].some((item) => !roots.has(item))) {
      observer.disconnect();
      for (const currentRoot of current) {
        observer.observe(currentRoot, { subtree: true, childList: true, attributes: true, attributeFilter: observedAttributes });
        if (roots.has(currentRoot)) continue;
        currentRoot.addEventListener("input", change, true);
        currentRoot.addEventListener("change", change, true);
        roots.add(currentRoot);
      }
    }
  }

  function change(event) {
    const input = event.composedPath()[0];
    if (!candidate(input)) return;
    observe();
    if (active.get(input.name) !== input) return;
    if (input.validity.valid) input.removeAttribute("aria-invalid");
  }

  function makeInput(field) {
    const input = document.createElement("input");
    input.type = field.type;
    input.name = field.name;
    input.min = field.min;
    input.max = field.max;
    input.step = field.step;
    input.required = field.required;
    input.value = field.raw ?? "";
    return input;
  }

  function snapshots() {
    refresh();
    for (const field of fields.values()) {
      // Some synchronous plugins clear their DOM before on_finish runs.
      if (field.node && !field.node.isConnected) update(field, field.node, false);
    }
    return [...fields.values()];
  }

  function validate({ onlyVisible = true, show = true } = {}) {
    refresh();
    let first;
    for (const field of fields.values()) {
      if (onlyVisible && !active.has(field.name)) continue;
      const node = active.get(field.name);
      if (node) {
        if (field.error) node.setAttribute("aria-invalid", "true");
        else node.removeAttribute("aria-invalid");
      }
      if (field.error && !first) first = field;
    }
    if (first && show && active.has(first.name)) {
      const input = active.get(first.name);
      input.focus();
      input.reportValidity();
    }
    return !first;
  }

  function destroy() {
    disposed = true;
    observer.disconnect();
    syncRoots(new Set());
    active.clear();
  }

  function seed(name, value) {
    const field = fields.get(name);
    if (field?.node) {
      field.node.value = value == null ? "" : String(value);
      update(field, field.node, false);
    }
  }

  function scanHtml(html, visit) {
    if (typeof html !== "string" || !html.includes("data-expbuilder-response")) return;
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const input of template.content.querySelectorAll(selector)) {
      if (!candidate(input)) continue;
      responseName(input);
      visit(input);
    }
  }

  function include(html, filter = () => true) {
    scanHtml(html, (input) => {
      if (!filter(input.name, input) || fields.has(input.name)) return;
      fields.set(input.name, { ...describe(input), ...read(input), deferred: true });
    });
  }

  if (options.observe !== false) observe();
  return { refresh, snapshots, validate, seed, include, scanHtml, makeInput, read, destroy };
}

export function collectHtmlResponses(capture, display, { defer = false } = {}) {
  const fields = capture.snapshots();
  capture.destroy();
  if (!fields.length) return;
  const pending = fields.filter((field) =>
    field.error || field.deferred || (defer && field.value === null),
  );
  const values = () => Object.fromEntries(fields.map((field) => [field.name, field.value ?? null]));
  if (!pending.length) return { values: values(), fields };

  const document = display.ownerDocument;
  const section = document.createElement("section");
  section.dataset.expbuilderResponseScreen = "true";
  section.setAttribute("aria-label", "Additional responses");
  const heading = document.createElement("h2");
  heading.textContent = "Complete your responses";
  const form = document.createElement("form");
  const inputs = pending.map((field) => {
    const label = document.createElement("label");
    label.style.cssText = "display:block;margin:0.75rem 0";
    const input = capture.makeInput(field);
    input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
    label.append(field.label, " ", input);
    form.append(label);
    return { field, input };
  });
  const next = document.createElement("button");
  next.type = "submit";
  next.className = "jspsych-btn";
  next.textContent = "Continue";
  form.append(next);
  section.append(heading, form);
  display.replaceChildren(section);
  const started = document.defaultView.performance.now();
  inputs[0]?.input.focus();
  return new Promise((resolve) => {
    form.addEventListener("invalid", (event) => {
      event.target.setAttribute("aria-invalid", "true");
    }, true);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      for (const { field, input } of inputs) {
        const answer = capture.read(input);
        if (answer.error) {
          input.setAttribute("aria-invalid", "true");
          input.focus();
          return;
        }
        field.value = answer.value;
      }
      const rt = Math.round(document.defaultView.performance.now() - started);
      section.remove();
      resolve({ values: values(), fields, rt });
    });
  });
}
