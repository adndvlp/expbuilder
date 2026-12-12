import { useState } from "react";
import type { DateOrNumberInput } from "../../../../../../../../../shared/dynamic-layout/responseInput";
import ResponseInputBounds from "../../components/ResponseInputBounds";
import type { ColumnMappingEntry, ParameterMapperProps } from "../types";
import { selectStyle } from "../inspector/styles";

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
  const [labelDraft, setLabelDraft] = useState<string>();
  const read = (key: string) => {
    const entry = columnMapping[key];
    return entry?.source === "typed" ? String(entry.value ?? "") : "";
  };
  const label = read("input_label");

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
      <ResponseInputBounds
        key={type}
        type={type}
        min={read("input_min")}
        max={read("input_max")}
        inputStyle={{ ...selectStyle, display: "block", width: "100%" }}
        onCommit={(limits) => {
          setColumnMapping((current) => {
            const updated = { ...current };
            for (const bound of ["min", "max"] as const) {
              if (!(bound in limits)) continue;
              const key = `input_${bound}`;
              const value = limits[bound];
              if (value) updated[key] = { source: "typed", value };
              else delete updated[key];
            }
            return updated;
          });
        }}
      />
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
