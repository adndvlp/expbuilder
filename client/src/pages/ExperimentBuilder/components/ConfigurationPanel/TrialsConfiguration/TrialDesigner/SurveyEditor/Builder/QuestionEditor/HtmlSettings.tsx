import { useId, useState } from "react";
import { BiEdit } from "react-icons/bi";
import GrapesHtmlEditor from "../../../GrapesEditors/GrapesHtmlEditor";
import type { Question, UploadedFile } from "../types";

type Props = {
  html: Question["html"];
  surveyLocale?: string;
  onUpdate: (updates: Partial<Question>) => void;
  uploadedFiles?: UploadedFile[];
};

function HtmlSettings({ html, surveyLocale, onUpdate, uploadedFiles }: Props) {
  const sourceId = useId();
  const [selectedLocale, setSelectedLocale] = useState<string>();
  const [editingLocale, setEditingLocale] = useState<string>();
  const variants = html && typeof html === "object" ? html : undefined;
  const locales = [
    "default",
    ...Object.keys(variants ?? {}).filter(
      (locale) => locale !== "default" && typeof variants?.[locale] === "string",
    ),
  ];
  const locale =
    [selectedLocale, surveyLocale, surveyLocale?.split("-")[0]].find(
      (candidate) => candidate !== undefined && locales.includes(candidate),
    ) ?? "default";
  const readSource = (key: string) =>
    typeof html === "string" ? html : (variants?.[key] ?? "");

  return (
    <div style={{ marginBottom: "12px" }}>
      <label
        htmlFor={sourceId}
        style={{
          display: "block",
          marginBottom: "6px",
          fontWeight: 500,
          fontSize: "13px",
          color: "var(--text-dark)",
        }}
      >
        HTML Content
      </label>
      {locales.length > 1 && (
        <label>
          HTML language{" "}
          <select
            value={locale}
            onChange={(event) => setSelectedLocale(event.target.value)}
          >
            {locales.map((key) => (
              <option key={key} value={key}>
                {key === "default" ? "Default" : key}
              </option>
            ))}
          </select>
        </label>
      )}
      <div style={{ display: "flex", gap: "8px", alignItems: "start" }}>
        <textarea
          id={sourceId}
          value={readSource(locale)}
          placeholder="<p>Your HTML content...</p>"
          rows={4}
          style={{
            flex: 1,
            padding: "8px 12px",
            border: "1px solid #d1d5db",
            borderRadius: "6px",
            fontSize: "14px",
            backgroundColor: "var(--neutral-light)",
            color: "var(--text-dark)",
            fontFamily: "monospace",
            resize: "vertical",
          }}
          readOnly
        />
        <button
          type="button"
          onClick={() => setEditingLocale(locale)}
          style={{
            padding: "8px 16px",
            background:
              "linear-gradient(135deg, var(--gold), var(--dark-gold))",
            color: "var(--text-light)",
            border: "none",
            borderRadius: "6px",
            cursor: "pointer",
            fontSize: "14px",
            fontWeight: 500,
            display: "flex",
            alignItems: "center",
            gap: "6px",
            whiteSpace: "nowrap",
          }}
        >
          <BiEdit size={16} />
          Visual Editor
        </button>
      </div>
      {editingLocale !== undefined && (
        <GrapesHtmlEditor
          isOpen
          value={readSource(editingLocale)}
          onClose={() => setEditingLocale(undefined)}
          onChange={(source) =>
            onUpdate({
              html: variants ? { ...variants, [editingLocale]: source } : source,
            })
          }
          title="Design HTML Content"
          uploadedFiles={uploadedFiles}
        />
      )}
    </div>
  );
}

export default HtmlSettings;
