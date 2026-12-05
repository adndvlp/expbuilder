import { useId, useState } from "react";
import { DESIGN_SIZE } from "../../../../../../../../../shared/dynamic-layout/scene";
import {
  resolveSurveyLayout,
  SURVEY_MIN_SIZE,
} from "../../../../../../../../../shared/dynamic-layout/survey";
import { typedValue } from "../componentConfigUpdates";
import { resolvePreviewParam } from "../experimentalScene/runtimePreviewShared";
import type { TrialComponent } from "../types";

type Config = TrialComponent["config"];

export const SURVEY_SIZE_KEYS = ["survey_width", "survey_height"] as const;

type DimensionProps = {
  label: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (value: number | null) => void;
};

function SurveyDimension({ label, value, min, max, onChange }: DimensionProps) {
  const id = useId();
  const initial = value === null ? "" : String(value);
  const [draft, setDraft] = useState(initial);
  const [invalid, setInvalid] = useState(false);

  const commit = () => {
    if (draft === initial) return;
    const dimension = Number(draft);
    if (!Number.isInteger(dimension) || dimension < min || dimension > max) {
      setInvalid(true);
      return;
    }
    onChange(dimension);
  };

  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div
        style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}
      >
        <input
          id={id}
          type="number"
          value={draft}
          placeholder="Auto"
          min={min}
          max={max}
          step={1}
          aria-invalid={invalid}
          aria-describedby={`${id}-units`}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape" && draft !== initial) {
              event.stopPropagation();
              setDraft(initial);
              setInvalid(false);
            }
          }}
          style={inputStyle}
        />
        <span id={`${id}-units`}>px</span>
        <button
          type="button"
          aria-label={`Set ${label} to Auto`}
          onClick={() => {
            setDraft("");
            setInvalid(false);
            onChange(null);
          }}
        >
          Auto
        </button>
      </div>
      {invalid && (
        <div role="alert" style={{ color: "#fca5a5" }}>
          Enter a whole number from {min} to {max}.
        </div>
      )}
    </div>
  );
}

export default function SurveySizeFields({
  config,
  onChange,
}: {
  config: Config;
  onChange: (update: (current: Config) => Config) => void;
}) {
  const { width, height } = resolveSurveyLayout({
    survey_width: resolvePreviewParam<unknown>(config.survey_width, null),
    survey_height: resolvePreviewParam<unknown>(config.survey_height, null),
  });
  return (
    <fieldset style={fieldsetStyle}>
      <legend>Size</legend>
      {SURVEY_SIZE_KEYS.map((key) => {
        const axis = key === "survey_width" ? "width" : "height";
        const value = axis === "width" ? width : height;
        return (
          <SurveyDimension
            key={`${key}-${value}`}
            label={axis === "width" ? "Width" : "Height"}
            value={value}
            min={SURVEY_MIN_SIZE[axis]}
            max={DESIGN_SIZE[axis]}
            onChange={(dimension) => {
              if (dimension === null && !(key in config)) return;
              onChange((current) => {
                const next = { ...current };
                if (dimension === null) delete next[key];
                else next[key] = typedValue(dimension);
                return next;
              });
            }}
          />
        );
      })}
    </fieldset>
  );
}

const fieldsetStyle = {
  display: "grid",
  gap: 8,
  margin: "12px 16px",
  padding: "8px 12px",
  border: "1px solid #516171",
  borderRadius: 6,
};
const inputStyle = {
  width: "100%",
  minWidth: 0,
  padding: "6px 8px",
  color: "#e5edf3",
  background: "#27313b",
  border: "1px solid #516171",
  borderRadius: 4,
};
