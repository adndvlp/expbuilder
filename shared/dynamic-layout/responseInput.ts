export type DateOrNumberInput = "date" | "number";

export const componentHtmlFields: Readonly<Record<string, string>> = {
  HtmlComponent: "stimulus",
  InputResponseComponent: "text",
  SketchpadComponent: "prompt",
};

export function isDateOrNumberInput(type: unknown): type is DateOrNumberInput {
  return type === "date" || type === "number";
}

export function isResponseInputKey(event: KeyboardEvent): boolean {
  const input = event.target;
  return isMarkedHtmlResponseEvent(event) || (
    input instanceof HTMLInputElement &&
    input.classList.contains("jspsych-input-response") &&
    isDateOrNumberInput(input.type)
  );
}

export function isMarkedHtmlResponseEvent(event: Event): boolean {
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return false;
  const input = target instanceof HTMLInputElement
    ? target
    : target.closest("label")?.control;
  return input?.getAttribute("data-expbuilder-response") === "1";
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year === 0 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function readLimit(type: DateOrNumberInput, raw: unknown) {
  if (raw == null) return "";
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const value = String(raw).trim();
  if (value === "") return "";
  if (type === "date") return isCalendarDate(value) ? value : undefined;
  return /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) &&
    Number.isFinite(Number(value))
    ? value
    : undefined;
}

export function readResponseInputBounds(
  type: DateOrNumberInput,
  rawMin: unknown,
  rawMax: unknown,
) {
  const min = readLimit(type, rawMin);
  const max = readLimit(type, rawMax);
  if (min === undefined || max === undefined) {
    return {
      error:
        type === "date"
          ? "Enter valid date limits in YYYY-MM-DD format."
          : "Enter finite numbers for the limits.",
    };
  }
  if (min && max && (type === "number" ? Number(min) > Number(max) : min > max)) {
    return { error: "Minimum must be less than or equal to maximum." };
  }
  return { min, max };
}

export function configureResponseInput(
  input: HTMLInputElement,
  type: DateOrNumberInput,
  options: { min?: unknown; max?: unknown; label?: unknown; required: boolean },
  index: number,
  count: number,
) {
  const bounds = readResponseInputBounds(type, options.min, options.max);
  if (bounds.min) input.min = bounds.min;
  if (bounds.max) input.max = bounds.max;
  if (type === "number") input.step = "any";
  input.required = options.required;

  const label = input.ownerDocument.createElement("label");
  label.style.display = "block";
  const customLabel = typeof options.label === "string" ? options.label.trim() : "";
  const title = customLabel || (type === "date" ? "Date" : "Number");
  label.append(count === 1 ? title : `${title} ${index + 1}`, input);
  return { element: label, error: bounds.error };
}
