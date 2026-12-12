import { useId } from "react";
import { FiChevronDown, FiChevronUp } from "react-icons/fi";
import type { ChoiceField, Question, UploadedFile } from "../types";
import Choices from "./Choices";
import RatingScale from "./RatingScale";
import ActionButtons from "./ActionButtons";
import ImageSettings from "./ImageSettings";
import HtmlSettings from "./HtmlSettings";
import QuestionMetadata from "./QuestionMetadata";
import { getQuestionType } from "./questionTypes";

type QuestionEditorProps = {
  question: Question;
  index: number;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onUpdate: (updates: Partial<Question>) => void;
  onDelete: () => void;
  onMove: (direction: "up" | "down") => void;
  onAddChoice: () => void;
  onUpdateChoice: (
    choiceIndex: number,
    field: ChoiceField,
    value: string,
  ) => void;
  onRemoveChoice: (choiceIndex: number) => void;
  onAddRateValue: () => void;
  onUpdateRateValue: (rateIndex: number, value: string) => void;
  onRemoveRateValue: (rateIndex: number) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  uploadedFiles?: UploadedFile[];
  csvColumns?: string[];
  surveyLocale?: string;
};

function QuestionEditor({
  question,
  index,
  isExpanded,
  onToggleExpand,
  onUpdate,
  onDelete,
  onMove,
  onAddChoice,
  onUpdateChoice,
  onRemoveChoice,
  onAddRateValue,
  onUpdateRateValue,
  onRemoveRateValue,
  canMoveUp,
  canMoveDown,
  uploadedFiles = [],
  csvColumns = [],
  surveyLocale,
}: QuestionEditorProps) {
  const titleId = useId();
  const needsChoices = [
    "radiogroup",
    "checkbox",
    "dropdown",
    "imagepicker",
  ].includes(question.type);
  const isRating = question.type === "rating";
  const isImage = question.type === "image";
  const isHtml = question.type === "html";
  const localizedTitle =
    typeof question.title === "object" ? question.title : undefined;
  const titleLocale = [surveyLocale, surveyLocale?.split("-")[0]].find(
    (locale) => locale && typeof localizedTitle?.[locale] === "string",
  ) ?? "default";
  const title = typeof question.title === "string"
    ? question.title
    : localizedTitle?.[titleLocale] ?? "";

  return (
    <div
      style={{
        border: "1px solid #d1d5db",
        borderRadius: "8px",
        background: "var(--neutral-light)",
      }}
    >
      {/* Question Header */}
      <div
        style={{
          padding: "12px 16px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          cursor: "pointer",
          background: isExpanded
            ? "var(--neutral-mid)"
            : "var(--neutral-light)",
          color: "var(--text-dark)",
        }}
        onClick={onToggleExpand}
      >
        <div style={{ flex: 1 }}>
          <div
            style={{ fontWeight: 600, fontSize: "14px", marginBottom: "4px" }}
          >
            {title || `Question ${index + 1}`}
          </div>
          <div
            style={{
              fontSize: "12px",
              color: "var(--text-dark)",
              opacity: 0.7,
            }}
          >
            Type: {getQuestionType(question).label}
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          {isExpanded ? <FiChevronUp size={20} /> : <FiChevronDown size={20} />}
        </div>
      </div>

      {/* Question Body (expanded) */}
      {isExpanded && (
        <div style={{ padding: "16px", borderTop: "1px solid #e5e7eb" }}>
          <QuestionMetadata
            question={question}
            onUpdate={onUpdate}
          />

          {/* Question Title (solo para tipos que no son image ni html) */}
          {!isImage && !isHtml && (
            <div style={{ marginBottom: "12px" }}>
              <label
                htmlFor={titleId}
                style={{
                  display: "block",
                  marginBottom: "6px",
                  fontWeight: 500,
                  fontSize: "13px",
                  color: "var(--text-dark)",
                }}
              >
                Question Text
              </label>
              <input
                id={titleId}
                type="text"
                value={title}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  onUpdate({
                    title: localizedTitle
                      ? { ...localizedTitle, [titleLocale]: value }
                      : value,
                  });
                }}
                placeholder="Enter your question"
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  border: "1px solid #d1d5db",
                  borderRadius: "6px",
                  fontSize: "14px",
                  backgroundColor: "var(--neutral-light)",
                  color: "var(--text-dark)",
                }}
              />
            </div>
          )}

          {/* Image Settings */}
          {isImage && (
            <ImageSettings
              question={question}
              onUpdate={onUpdate}
              uploadedFiles={uploadedFiles}
              csvColumns={csvColumns}
            />
          )}

          {/* HTML Settings */}
          {isHtml && (
            <HtmlSettings
              key={question.name}
              html={question.html}
              surveyLocale={surveyLocale}
              onUpdate={onUpdate}
              uploadedFiles={uploadedFiles}
            />
          )}

          {/* Choices (for radiogroup, checkbox, dropdown, imagepicker) */}
          {needsChoices && (
            <Choices
              question={question}
              onAddChoice={onAddChoice}
              onUpdateChoice={onUpdateChoice}
              onRemoveChoice={onRemoveChoice}
              index={index}
              uploadedFiles={uploadedFiles}
              csvColumns={csvColumns}
            />
          )}

          {/* Rating Scale Settings */}
          {isRating && (
            <RatingScale
              question={question}
              onUpdate={onUpdate}
              onAddRateValue={onAddRateValue}
              onUpdateRateValue={onUpdateRateValue}
              onRemoveRateValue={onRemoveRateValue}
            />
          )}

          {/* Rows for comment type */}
          {question.type === "comment" && (
            <div style={{ marginBottom: "12px" }}>
              <label
                style={{
                  display: "block",
                  marginBottom: "6px",
                  fontWeight: 500,
                  fontSize: "13px",
                  color: "var(--text-dark)",
                }}
              >
                Rows
              </label>
              <input
                type="number"
                value={question.rows || 4}
                onChange={(e) => onUpdate({ rows: parseInt(e.target.value) })}
                min={1}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  border: "1px solid #d1d5db",
                  borderRadius: "6px",
                  fontSize: "14px",
                  backgroundColor: "var(--neutral-light)",
                  color: "var(--text-dark)",
                }}
              />
            </div>
          )}

          {/* Required checkbox */}
          <div style={{ marginBottom: "16px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                cursor: "pointer",
                fontSize: "14px",
                color: "var(--text-dark)",
              }}
            >
              <input
                type="checkbox"
                checked={question.isRequired || false}
                onChange={(e) => onUpdate({ isRequired: e.target.checked })}
                style={{ width: "16px", height: "16px", cursor: "pointer" }}
              />
              Required question
            </label>
          </div>

          {/* Action Buttons */}
          <ActionButtons
            onMove={onMove}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onDelete={onDelete}
          />
        </div>
      )}

    </div>
  );
}

export default QuestionEditor;
