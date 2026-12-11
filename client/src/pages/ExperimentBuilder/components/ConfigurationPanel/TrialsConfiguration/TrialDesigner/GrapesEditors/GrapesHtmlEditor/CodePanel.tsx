import { useState } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/editor/browser/coreCommands.js";
import "monaco-editor/languages/definitions/html/register.js";
import "monaco-editor/languages/definitions/css/register.js";
import { getEditorOptions } from "../../../../../CodeEditorModal/editorOptions";
import type { HtmlBuilderSource } from "../../../../../../utils/htmlBuilderFragment/format";
import type { CodeMode } from "./codeTransaction";

loader.config({ monaco });

type Props = {
  source: HtmlBuilderSource;
  onApply: (source: HtmlBuilderSource, mode: CodeMode) => void;
  onCancel: () => void;
};

const modes = { edit: "Edit code", insert: "Insert snippet" } as const;
const languages = ["html", "css"] as const;

export default function CodePanel({ source, onApply, onCancel }: Props) {
  const [mode, setMode] = useState<CodeMode>("edit");
  const [drafts, setDrafts] = useState({
    edit: source,
    insert: { html: "", css: "" },
  });
  const [error, setError] = useState<string>();

  function submit() {
    try {
      onApply(drafts[mode], mode);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <section
      className="expbuilder-html-code"
      role="dialog"
      aria-modal="true"
      aria-label="HTML and CSS code"
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="expbuilder-html-code__modes">
        {(Object.keys(modes) as CodeMode[]).map((option) => (
          <button
            type="button"
            key={option}
            aria-pressed={mode === option}
            onClick={() => {
              setMode(option);
              setError(undefined);
            }}
          >
            {modes[option]}
          </button>
        ))}
      </div>
      <div className="expbuilder-html-code__fields">
        {languages.map((language) => (
          <div key={language} className="expbuilder-html-code__field">
            <h3>{language.toUpperCase()}</h3>
            <Editor
              key={`${mode}-${language}`}
              height="100%"
              defaultLanguage={language}
              theme="vs-dark"
              value={drafts[mode][language]}
              options={{
                ...getEditorOptions(false),
                ariaLabel: language.toUpperCase(),
                wordBasedSuggestions: "off",
                occurrencesHighlight: "off",
              }}
              onMount={(editor) => {
                if (language === "html") editor.focus();
              }}
              onChange={(value) => {
                setDrafts((before) => ({
                  ...before,
                  [mode]: { ...before[mode], [language]: value ?? "" },
                }));
                setError(undefined);
              }}
            />
          </div>
        ))}
      </div>
      {error && (
        <p className="expbuilder-html-code__error" role="alert">
          {error}
        </p>
      )}
      <div className="expbuilder-html-editor__actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="expbuilder-html-editor__primary"
          onClick={submit}
        >
          Apply to canvas
        </button>
      </div>
    </section>
  );
}
