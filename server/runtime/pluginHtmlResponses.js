// Keep the listeners on the trial's display. A plugin can replace its
// descendants between pages, including immediately before it finishes.
export function createPluginHtmlResponses(createCapture, collect, bindSurvey) {
  const sessions = new WeakMap();
  const marker = 'input[data-expbuilder-response="1"]';
  const advance = {
    "plugin-instructions": "#jspsych-instructions-next",
    "plugin-audio-slider-response": "#jspsych-audio-slider-response-next",
    "plugin-canvas-slider-response": "#jspsych-canvas-slider-response-next",
    "plugin-html-slider-response": "#jspsych-html-slider-response-next",
    "plugin-image-slider-response": "#jspsych-image-slider-response-next",
    "plugin-image-slider-response": "#jspsych-image-slider-response-next",
    "plugin-video-slider-response": "#jspsych-video-slider-response-next",
    "plugin-cloze": "#finish_cloze_button",
    "plugin-sketchpad": "#sketchpad-end",
    "plugin-fullscreen": "#jspsych-fullscreen-btn",
    "plugin-free-sort": "#jspsych-free-sort-done-btn",
    "plugin-virtual-chinrest": "#end_resize_phase, #redo_blindspot, #proceed",
    "plugin-html-audio-response": "#finish-trial",
    "plugin-html-video-response": "#finish-trial",
    "plugin-initialize-camera": "#btn-select-camera",
    "plugin-initialize-microphone": "#btn-select-mic",
    "plugin-mirror-camera": "#btn-continue",
    "plugin-resize": "#jspsych-resize-btn",
  };
  const hasFields = (value) => Array.isArray(value)
    ? value.some(hasFields)
    : typeof value === "string" && value.includes("data-expbuilder-response");

  function protectPercentInMarkup(document, html) {
    let token = "expbuilder_percent_token";
    while (html.includes(token)) token += "_";
    const template = document.createElement("template");
    template.innerHTML = html;
    function replace(container, from, to) {
      for (const element of container.querySelectorAll("*")) {
        for (const { name, value } of [...element.attributes]) {
          if (value.includes(from)) element.setAttribute(name, value.replaceAll(from, to));
        }
        if (element.tagName === "STYLE" && element.textContent.includes(from))
          element.textContent = element.textContent.replaceAll(from, to);
      }
    }
    replace(template.content, "%", token);
    return { html: template.innerHTML, restore: (display) => replace(display, token, "%") };
  }

  function start(jsPsych, trial, { plugin, htmlKeys, buttonFields }) {
    const display = jsPsych.getDisplayElement();
    sessions.get(jsPsych)?.dispose();
    if (plugin === "plugin-survey") {
      const userConfigure = trial.survey_function;
      const session = {};
      trial.survey_function = function (model, ...args) {
        userConfigure?.call(this, model, ...args);
        const binding = bindSurvey(model, display.ownerDocument, createCapture);
        session.dispose = () => binding.destroy();
      };
      sessions.set(jsPsych, { dispose: () => session.dispose?.() });
      return;
    }

    if (!hasFields(buttonFields) && !htmlKeys.some((key) => hasFields(trial[key]))) return;
    const document = display.ownerDocument;
    const usesPercentTokens = plugin === "plugin-cloze" ? "text"
      : plugin === "plugin-free-sort" ? "counter_text_unfinished" : undefined;
    const source = usesPercentTokens && trial[usesPercentTokens];
    const percentMarkup = typeof source === "string" && hasFields(source) && source.includes("%")
      ? protectPercentInMarkup(document, source) : undefined;
    if (percentMarkup) trial[usesPercentTokens] = percentMarkup.html;
    const capture = createCapture(display, {
      onError: (error) => display.ownerDocument.defaultView.ExpBuilderRuntime?.reportError?.(error),
    });
    const groupId = `jspsych-${plugin.replace(/^plugin-/, "")}-btngroup`;
    const choiceGroup = () => document.getElementById(groupId);
    const buttonPlugin = plugin.endsWith("-button-response");
    const formPlugin = plugin === "plugin-survey-html-form";
    let fieldHost;
    const hoisted = new Map();
    let explicitlyAdvanced = false;

    function mountButtonFields() {
      if (!buttonFields) return;
      const group = choiceGroup();
      if (!group || !display.contains(group) || fieldHost?.previousElementSibling === group) return;
      fieldHost?.remove();
      fieldHost = document.createElement("div");
      fieldHost.dataset.expbuilderButtonFields = "1";
      fieldHost.innerHTML = buttonFields;
      group.after(fieldHost);
      capture.refresh();
    }

    function mountFields() {
      percentMarkup?.restore(display);
      mountButtonFields();
      // Some native plugins interpolate HTML parameters inside their own
      // button labels. Keep both controls independently interactive.
      for (const input of display.querySelectorAll(`button ${marker}`)) {
        const button = input.closest("button");
        if (!button.getClientRects().length ||
            document.defaultView.getComputedStyle(button).visibility !== "visible") continue;
        const label = input.labels?.[0];
        const fragment = hoisted.get(button) ?? document.createElement("div");
        if (label && button.contains(label)) fragment.append(label);
        if (!fragment.contains(input)) fragment.append(input);
        if (!hoisted.has(button)) {
          hoisted.set(button, fragment);
          button.after(fragment);
        }
      }
      for (const [button, fragment] of hoisted) {
        if (!display.contains(button)) {
          fragment.remove();
          hoisted.delete(button);
        } else {
          const hidden = !button.getClientRects().length ||
            document.defaultView.getComputedStyle(button).visibility !== "visible";
          if (fragment.hidden !== hidden) fragment.hidden = hidden;
        }
      }
      capture.refresh();
    }
    const observer = new document.defaultView.MutationObserver(mountFields);
    observer.observe(display, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["hidden", "style", "class"],
    });

    function preventIfInvalid(event, all = false) {
      if (capture.validate({ onlyVisible: !all })) {
        explicitlyAdvanced = true;
        return;
      }
      // Previously visited pages can have been removed by a plugin. They are
      // still checked on finish and are editable on the additional screen.
      if (all && capture.validate()) {
        explicitlyAdvanced = true;
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function click(event) {
      const target = event.target;
      if (!target?.closest) return;
      if (buttonPlugin && choiceGroup()?.contains(target) && target.closest("button, [data-choice]")) {
        preventIfInvalid(event, true);
      } else if (advance[plugin] && target.closest(advance[plugin])) {
        preventIfInvalid(event, plugin !== "plugin-instructions");
      }
    }

    function submit(event) {
      if (event.target?.id !== `jspsych-${plugin.replace(/^plugin-/, "")}` &&
          event.target?.id !== `jspsych-${plugin.replace(/^plugin-/, "")}-form`) return;
      preventIfInvalid(event);
    }

    function keydown(event) {
      if (event.composedPath()[0]?.matches?.(marker))
        event.stopImmediatePropagation();
    }

    display.addEventListener("click", click, true);
    display.addEventListener("submit", submit, true);
    display.addEventListener("keydown", keydown, true);
    const detach = () => {
      observer?.disconnect();
      display.removeEventListener("click", click, true);
      display.removeEventListener("submit", submit, true);
      display.removeEventListener("keydown", keydown, true);
    };
    sessions.set(jsPsych, {
      loaded: mountFields,
      dispose: () => { detach(); capture.destroy(); },
      finish: (data) => {
        detach();
        for (const key of htmlKeys) {
          const value = percentMarkup && key === usesPercentTokens ? source : trial[key];
          const pieces = Array.isArray(value) ? value : [value];
          pieces.forEach((html) => capture.include(html, (_name, input) =>
            input.getAttribute("data-expbuilder-deferred") === "1",
          ));
        }
        const result = collect(capture, display, { defer: !explicitlyAdvanced });
        const addResults = (result) => {
          if (!result) return;
          const extra = { ...result.values };
          if (formPlugin) {
            const native = new Map(result.fields.filter(({ form }) => form === "jspsych-survey-html-form")
              .map(({ name }) => [name, result.values[name]]));
            for (const name of native.keys()) delete extra[name];
            if (Array.isArray(data.response)) {
              data.response = data.response.map((entry) =>
                native.has(entry.name) ? { ...entry, value: native.get(entry.name) } : entry,
              );
            } else if (data.response && typeof data.response === "object") {
              Object.assign(data.response, Object.fromEntries(native));
            }
          }
          if (Object.keys(extra).length) data.html_responses = extra;
          if (result.rt !== undefined) data.html_response_rt = result.rt;
        };
        if (result instanceof Promise) return result.then(addResults);
        addResults(result);
      },
    });
  }

  return {
    start,
    loaded: (jsPsych) => sessions.get(jsPsych)?.loaded?.(),
    finish(jsPsych, data) {
      const session = sessions.get(jsPsych);
      sessions.delete(jsPsych);
      if (session?.finish) return session.finish(data);
      session?.dispose();
    },
  };
}
