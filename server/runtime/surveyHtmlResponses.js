// SurveyJS provides a separate data scope for each repeating panel row.
export function bindSurveyHtmlResponses(survey, document, createCapture) {
  if (!JSON.stringify(survey.toJSON()).includes("data-expbuilder-response"))
    return { destroy() {} };
  const bindings = new Map();
  const scanner = createCapture(document.createElement("div"), { observe: false });
  const marker = "data-expbuilder-response";
  let disposed = false;
  let movingToError = false;
  let writing = false;
  let clearQueued = false;

  function ownerQuestions() {
    return survey.getAllQuestions(false, false, true);
  }

  function isHtml(question) {
    return question.getType() === "html" && question.html?.includes(marker);
  }

  function ownScope(question) {
    return question.data ?? survey;
  }

  function questionsAndFields() {
    const questions = ownerQuestions();
    const names = new Map();
    const namesIn = (scope) => {
      if (!names.has(scope)) names.set(scope, new Map());
      return names.get(scope);
    };
    for (const question of questions) {
      const used = namesIn(ownScope(question));
      for (const key of [question.name, question.getValueName?.()]) {
        if (key) used.set(key, `question "${question.name}"`);
      }
    }
    return questions.filter(isHtml).map((question) => {
      const scope = ownScope(question);
      const used = namesIn(scope);
      const inputs = [];
      scanner.scanHtml(question.processedHtml, (input) => {
        const previous = used.get(input.name);
        if (previous) {
          throw new Error(`Survey question "${question.name}": response "${input.name}" conflicts with ${previous}.`);
        }
        used.set(input.name, `an HTML response in "${question.name}"`);
        inputs.push(input);
      });
      return { question, scope, inputs };
    });
  }

  function setValue(scope, name, value) {
    if (Object.is(scope.getValue(name), value) || (value == null && scope.getValue(name) == null))
      return;
    writing = true;
    try {
      scope.setValue(name, value);
    } finally {
      writing = false;
    }
  }

  function clearPolicy(question) {
    return question.clearIfInvisible && question.clearIfInvisible !== "default"
      ? question.clearIfInvisible : survey.clearInvisibleValues;
  }

  function shown(question) {
    return question.isVisible && question.page?.isVisible !== false;
  }

  function clearHidden(completing = false) {
    const owners = questionsAndFields();
    const current = new Set(owners.map(({ question }) => question));
    for (const [question, binding] of bindings) {
      if (current.has(question)) continue;
      binding.capture.destroy();
      bindings.delete(question);
    }
    for (const { question, scope, inputs } of owners) {
      if (shown(question)) continue;
      const policy = clearPolicy(question);
      if (policy !== "onHiddenContainer" &&
          !(policy === "onHidden" && !question.visible) &&
          !(completing && policy === "onComplete")) continue;
      for (const input of inputs) {
        setValue(scope, input.name, undefined);
        bindings.get(question)?.capture.seed(input.name, null);
      }
    }
  }

  function queueClear() {
    if (writing || clearQueued) return;
    clearQueued = true;
    queueMicrotask(() => {
      clearQueued = false;
      if (!disposed) clearHidden();
    });
  }

  function scopeRepeatedInputs(root, prefix) {
    const ids = new Map();
    for (const input of root.querySelectorAll('input[data-expbuilder-response="1"][id]')) {
      const original = input.dataset.expbuilderResponseId ?? input.id;
      const id = prefix + "-" + original;
      ids.set(original, id);
      if (input.id === id) continue;
      input.dataset.expbuilderResponseId = original;
      input.id = id;
    }
    for (const label of root.querySelectorAll("label[for]")) {
      const id = ids.get(label.htmlFor);
      if (id) label.htmlFor = id;
    }
    const escape = document.defaultView.CSS.escape;
    for (const style of root.querySelectorAll("style")) {
      let css = style.textContent;
      for (const [original, id] of ids) {
        const oldId = escape(original).replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
        css = css.replace(new RegExp("#" + oldId + "(?![\\w\\\\-])", "g"), "#" + escape(id));
      }
      if (css !== style.textContent) style.textContent = css;
    }
  }

  function afterRender(_sender, { question, htmlElement }) {
    if (!isHtml(question)) return;
    questionsAndFields();
    const before = bindings.get(question);
    if (before?.element === htmlElement) {
      before.capture.refresh();
      return;
    }
    before?.capture.destroy();
    htmlElement.dataset.expbuilderSurveyResponses = "1";
    const scope = ownScope(question);
    const capture = createCapture(htmlElement, {
      observe: false,
      scopeByName: true,
      prepareRoot: question.parentQuestion
        ? (root) => scopeRepeatedInputs(root, question.inputId ?? question.id)
        : undefined,
      onValue: ({ name, value, error }) => {
        if (!initializing && shown(question))
          setValue(scope, name, error ? undefined : value);
      },
    });
    let initializing = true;
    bindings.set(question, { element: htmlElement, capture });
    capture.refresh();
    for (const field of capture.snapshots()) {
      const value = scope.getValue(field.name);
      if (value !== undefined) capture.seed(field.name, value);
      else if (field.value != null) setValue(scope, field.name, field.value);
    }
    initializing = false;
  }

  function check(owners) {
    for (const { question, scope, inputs } of owners) {
      if (!shown(question)) continue;
      const binding = bindings.get(question);
      const live = binding?.element.isConnected;
      // Detached pages use the model's stored values and the current
      // translation's constraints.
      if (live && !binding.capture.validate()) return question;
      const rendered = live
        ? new Set(binding.capture.snapshots().map(({ name }) => name))
        : undefined;
      for (const input of inputs) {
        if (rendered?.has(input.name)) continue;
        const answer = scope.getValue(input.name);
        if (answer !== undefined && answer !== null) input.value = String(answer);
        if (scanner.read(input).error) return question;
      }
    }
  }

  function belongsTo(question, ancestor) {
    for (let item = question; item; item = item.parent ?? item.parentQuestion) {
      if (item === ancestor) return true;
    }
    return false;
  }

  function pageChanging(_sender, event) {
    if (movingToError || !event.isGoingForward) return;
    const current = questionsAndFields().filter(({ question }) =>
      event.oldCurrentQuestion
        ? belongsTo(question, event.oldCurrentQuestion)
        : question.page === event.oldCurrentPage,
    );
    if (check(current)) event.allow = false;
  }

  function completing(_sender, event) {
    const owners = questionsAndFields();
    const invalid = check(owners);
    if (invalid) {
      event.allowComplete = false;
      queueMicrotask(() => {
        if (disposed) return;
        movingToError = true;
        try {
          survey.focusQuestionByInstance(invalid, true);
          bindings.get(invalid)?.capture.validate();
        } finally {
          movingToError = false;
        }
      });
    }
  }

  function complete() {
    clearHidden(true);
    const optional = {};
    const rows = new Map();
    for (const { question, scope, inputs } of questionsAndFields()) {
      if (!shown(question)) continue;
      for (const input of inputs) {
        if (input.required || scope.getValue(input.name) != null) continue;
        if (scope === survey) {
          optional[input.name] = null;
          continue;
        }
        const panel = question.parentQuestion;
        const index = panel?.panels?.indexOf(scope.panel) ?? -1;
        if (index < 0) continue;
        if (!rows.has(panel)) rows.set(panel, []);
        rows.get(panel).push([index, input.name]);
      }
    }
    for (const [panel, values] of [...rows].reverse()) {
      const next = (panel.value ?? []).map((row) => ({ ...row }));
      for (const [index, name] of values) {
        next[index] ??= {};
        next[index][name] = null;
      }
      panel.value = next;
    }
    if (Object.keys(optional).length) survey.mergeData(optional);
    queueMicrotask(destroy);
  }

  const events = [
    [survey.onAfterRenderQuestion, afterRender],
    [survey.onCurrentPageChanging, pageChanging],
    [survey.onCompleting, completing],
    [survey.onComplete, complete],
    [survey.onQuestionVisibleChanged, queueClear],
    [survey.onPanelVisibleChanged, queueClear],
    [survey.onPageVisibleChanged, queueClear],
    [survey.onDynamicPanelRemoved, queueClear],
  ];
  function destroy() {
    if (disposed) return;
    disposed = true;
    for (const [event, handler] of events) event?.remove(handler);
    for (const { capture } of bindings.values()) capture.destroy();
    scanner.destroy();
    bindings.clear();
  }
  for (const [event, handler] of events) event?.add(handler);
  return { destroy };
}
