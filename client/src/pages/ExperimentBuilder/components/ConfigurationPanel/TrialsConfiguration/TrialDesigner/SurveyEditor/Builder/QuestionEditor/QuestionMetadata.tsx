import { useId } from "react";
import ResponseInputBounds from "../../../../components/ResponseInputBounds";
import type { Question } from "../types";
import {
  changeQuestionType,
  getBoundedInputType,
  getQuestionType,
  questionTypes,
} from "./questionTypes";

type Props = {
  question: Question;
  onUpdate: (updates: Partial<Question>) => void;
};

const labelStyle = {
  display: "block",
  marginBottom: "6px",
  fontWeight: 500,
  fontSize: "13px",
  color: "var(--text-dark)",
};

const inputStyle = {
  width: "100%",
  padding: "8px 12px",
  border: "1px solid #d1d5db",
  borderRadius: "6px",
  fontSize: "14px",
  backgroundColor: "var(--neutral-light)",
  color: "var(--text-dark)",
};

function QuestionMetadata({ question, onUpdate }: Props) {
  const typeId = useId();
  const nameId = useId();
  const selected = getQuestionType(question);
  const boundedType = getBoundedInputType(question);

  return (
    <>
      {/* Question Type */}
      <div style={{ marginBottom: "12px" }}>
        <label htmlFor={typeId} style={labelStyle}>
          Question Type
        </label>
        <select
          id={typeId}
          value={selected.value}
          onChange={(event) =>
            onUpdate(changeQuestionType(question, event.currentTarget.value))
          }
          style={inputStyle}
        >
          {"imported" in selected && (
            <option value={selected.value} disabled>
              {selected.label}
            </option>
          )}
          {questionTypes.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
      </div>

      {/* Question Name (ID) */}
      <div style={{ marginBottom: "12px" }}>
        <label htmlFor={nameId} style={labelStyle}>
          Question Name (ID)
        </label>
        <input
          id={nameId}
          type="text"
          value={question.name}
          onChange={(e) => onUpdate({ name: e.target.value })}
          placeholder="question_id"
          style={inputStyle}
        />
      </div>
      {boundedType && (
        <div style={{ display: "grid", gap: "6px", marginBottom: "12px" }}>
          <ResponseInputBounds
            key={`${question.name}:${boundedType}`}
            type={boundedType}
            min={question.min}
            max={question.max}
            labelStyle={labelStyle}
            inputStyle={{ ...inputStyle, display: "block" }}
            onCommit={(limits) => {
              const updates: Partial<Question> = {};
              for (const bound of ["min", "max"] as const) {
                if (!(bound in limits)) continue;
                const value = limits[bound];
                updates[bound] = value && boundedType === "number"
                  ? Number(value)
                  : value || undefined;
              }
              onUpdate(updates);
            }}
          />
        </div>
      )}
    </>
  );
}

export default QuestionMetadata;
