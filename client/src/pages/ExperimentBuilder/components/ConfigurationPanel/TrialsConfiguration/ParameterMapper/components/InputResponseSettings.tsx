import { useId, useRef, useState } from "react";
import {
  readResponseInputBounds,
  type DateOrNumberInput,
} from "../../../../../../../../../shared/dynamic-layout/responseInput";
import type { ColumnMappingEntry, ParameterMapperProps } from "../types";
import { selectStyle } from "../inspector/styles";

type Bound = "input_min" | "input_max";
type Props = {
  type: DateOrNumberInput;
  columnMapping: Record<string, ColumnMappingEntry>;
  setColumnMapping: ParameterMapperProps["setColumnMapping"];
};

export default function InputResponseSettings({
  type,
  columnMapping,
  setColumnMapping,
}: Props) {
  const errorId = useId();
  const minimumInput = useRef<HTMLInputElement>(null);
  const maximumInput = useRef<HTMLInputElement>(null);
  const [boundsDraft, setBoundsDraft] = useState<Partial<Record<Bound, string>>>({});
  const [labelDraft, setLabelDraft] = useState<string>();
  const [error, setError] = useState<string>();
  const read = (key: string) => {
    const entry = columnMapping[key];
    return entry?.source === "typed" ? String(entry.value ?? "") : "";
  };
  const minimum = boundsDraft.input_min ?? read("input_min");
  const maximum = boundsDraft.input_max ?? read("input_max");
  const label = read("input_label");

  function commitBounds() {
    const badInput = minimumInput.current?.validity.badInput ||
      maximumInput.current?.validity.badInput;
    if (!Object.keys(boundsDraft).length && !badInput) return;
    const bounds = readResponseInputBounds(type, minimum, maximum);
    if (badInput || bounds.error) {
      setError(bounds.error ?? "Enter a valid limit.");
      return;
    }
    setColumnMapping((current) => {
      const updated = { ...current };
      for (const [key, value] of [
        ["input_min", bounds.min],
        ["input_max", bounds.max],
      ] as const) {
        if (!(key in boundsDraft)) continue;
        if (value) updated[key] = { source: "typed", value };
        else delete updated[key];
      }
      return updated;
    });
    setBoundsDraft({});
    setError(undefined);
  }

  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      <label>
        Field Label
        <input
          type="text"
          placeholder={type === "date" ? "Date" : "Number"}
          style={{ ...selectStyle, display: "block", width: "100%" }}
          value={labelDraft ?? label}
          onChange={(event) => setLabelDraft(event.target.value)}
          onBlur={() => {
            const value = labelDraft?.trim() ?? label;
            if (value !== label)
              setColumnMapping((current) => ({
                ...current,
                input_label: { source: "typed", value },
              }));
            setLabelDraft(undefined);
          }}
        />
      </label>
      {([
        ["input_min", "Minimum", minimum, minimumInput],
        ["input_max", "Maximum", maximum, maximumInput],
      ] as const).map(([key, title, value, ref]) => (
        <label key={key}>
          {title}
          <input
            ref={ref}
            type={type}
            step={type === "number" ? "any" : undefined}
            style={{ ...selectStyle, display: "block", width: "100%" }}
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setBoundsDraft((draft) => ({ ...draft, [key]: value }));
              setError(undefined);
            }}
            onBlur={commitBounds}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </label>
      ))}
      {error && <p id={errorId} role="alert">{error}</p>}
      <label>
        <input
          type="checkbox"
          checked={columnMapping.allow_blanks?.value === false}
          onChange={(event) => {
            const value = !event.currentTarget.checked;
            setColumnMapping((current) => ({
              ...current,
              allow_blanks: { source: "typed", value },
            }));
          }}
        />{" "}
        Required
      </label>
    </div>
  );
}
