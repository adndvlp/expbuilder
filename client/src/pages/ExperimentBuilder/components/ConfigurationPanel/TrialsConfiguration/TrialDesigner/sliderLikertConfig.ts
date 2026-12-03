import {
  getLikertDefaultStart,
  isLikertRange,
} from "../../../../../../../../shared/dynamic-layout/likert";
import type { CsvRow } from "../Csv/useCsvData";
import { typedValue } from "./componentConfigUpdates";
import { resolvePreviewParam } from "./experimentalScene/runtimePreviewShared";
import type { TrialComponent } from "./types";

type Config = TrialComponent["config"];

export function isLikertEnabled(config: Config) {
  return resolvePreviewParam<unknown>(config.likert_mode, false) === true;
}

export function getLikertModeConfig(config: Config, enabled: boolean): Config {
  const defaultRange = { min: 0, max: 100, slider_start: 50 };
  const usesDefaultRange = Object.entries(defaultRange).every(
    ([key, fallback]) =>
      config[key]?.source !== "csv" &&
      readSliderNumber(config, key, fallback) === fallback,
  );
  return {
    ...config,
    likert_mode: typedValue(enabled),
    ...(enabled && usesDefaultRange
      ? { min: typedValue(1), max: typedValue(5), slider_start: typedValue(3) }
      : {}),
  };
}

function readSliderNumber(
  config: Config,
  key: string,
  fallback: number,
  row?: CsvRow,
) {
  const entry = config[key];
  if (entry?.source === "none") return fallback;
  if (entry?.source === "csv") {
    const column = String(entry.value);
    return row && Object.prototype.hasOwnProperty.call(row, column)
      ? Number(row[column] ?? fallback)
      : NaN;
  }
  return Number(resolvePreviewParam(entry, fallback));
}

export function getLikertPreviewValues(config: Config, row?: CsvRow) {
  const min = readSliderNumber(config, "min", 0, row);
  const max = readSliderNumber(config, "max", 100, row);
  const configuredWidth = readSliderNumber(config, "slider_width", 300, row);
  const defaultStart = isLikertRange(min, max)
    ? getLikertDefaultStart(min, max)
    : 50;
  return {
    min,
    max,
    slider_start: readSliderNumber(config, "slider_start", defaultStart, row),
    slider_width:
      Number.isFinite(configuredWidth) && configuredWidth > 0
        ? configuredWidth
        : 300,
  };
}
