import { useId, useRef, useState, type CSSProperties } from "react";
import {
  readResponseInputBounds,
  type DateOrNumberInput,
} from "../../../../../../../../shared/dynamic-layout/responseInput";

type Limits = Partial<Record<"min" | "max", string>>;

type Props = {
  type: DateOrNumberInput;
  min?: string | number;
  max?: string | number;
  onCommit: (limits: Limits) => void;
  inputStyle: CSSProperties;
  labelStyle?: CSSProperties;
};

export default function ResponseInputBounds({
  type,
  min,
  max,
  onCommit,
  inputStyle,
  labelStyle,
}: Props) {
  const errorId = useId();
  const minimumInput = useRef<HTMLInputElement>(null);
  const maximumInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Limits>({});
  const [error, setError] = useState<string>();
  const minimum = draft.min ?? String(min ?? "");
  const maximum = draft.max ?? String(max ?? "");

  function commit() {
    const badInput = minimumInput.current?.validity.badInput ||
      maximumInput.current?.validity.badInput;
    if (!Object.keys(draft).length && !badInput) return;
    const bounds = readResponseInputBounds(type, minimum, maximum);
    if (badInput || bounds.error) {
      setError(bounds.error ?? "Enter a valid limit.");
      return;
    }
    onCommit({
      ...("min" in draft && { min: bounds.min }),
      ...("max" in draft && { max: bounds.max }),
    });
    setDraft({});
    setError(undefined);
  }

  return (
    <>
      {([
        ["min", "Minimum", minimum, minimumInput],
        ["max", "Maximum", maximum, maximumInput],
      ] as const).map(([key, title, value, ref]) => (
        <label key={key} style={labelStyle}>
          {title}
          <input
            ref={ref}
            type={type}
            step={type === "number" ? "any" : undefined}
            style={inputStyle}
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraft((current) => ({ ...current, [key]: value }));
              setError(undefined);
            }}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </label>
      ))}
      {error && <p id={errorId} role="alert">{error}</p>}
    </>
  );
}
