import type { ViewportSize } from "./geometry";
import { DESIGN_SIZE } from "./scene";

export const DEFAULT_SURVEY_MIN_WIDTH = "min(100cqw, 800px)";
export const SURVEY_MIN_SIZE = Object.freeze({ width: 280, height: 160 });
export const SURVEY_CONTENT_SCALE = Object.freeze({
  min: 80,
  max: 120,
  default: 100,
});

export type SurveyLayoutConfig = {
  survey_width?: unknown;
  survey_height?: unknown;
  min_width?: unknown;
};

type SurveyThemeConfig = {
  contentScale?: unknown;
  themeVariables?: unknown;
};

function resolveDimension(value: unknown, minimum: number, maximum: number) {
  const length = typeof value === "string" ? Number(value) : value;
  if (typeof length !== "number" || !Number.isFinite(length) || length <= 0) {
    return null;
  }
  return Math.min(maximum, Math.max(minimum, Math.round(length)));
}

export function resolveSurveyLayout(
  { survey_width, survey_height, min_width }: SurveyLayoutConfig = {},
  sceneSize: ViewportSize = DESIGN_SIZE,
) {
  const width = resolveDimension(
    survey_width,
    SURVEY_MIN_SIZE.width,
    sceneSize.width,
  );
  const height = resolveDimension(
    survey_height,
    SURVEY_MIN_SIZE.height,
    sceneSize.height,
  );
  const legacyMinWidth =
    typeof min_width === "string" && min_width.trim()
      ? min_width
      : DEFAULT_SURVEY_MIN_WIDTH;
  const hasExplicitSize = width !== null || height !== null;

  return {
    width,
    height,
    containerStyle: {
      width: width === null ? "" : `${width}px`,
      height: height === null ? "" : `${height}px`,
      maxHeight: height === null ? "90cqh" : "",
      boxSizing: hasExplicitSize ? "border-box" : "",
      overflowX: hasExplicitSize ? "auto" : "hidden",
      overflowY: "auto",
    },
    hostStyle: {
      width: width === null ? "" : "100%",
      // El host transmite la altura fija de la caja a la raíz de SurveyJS:
      // la cadena de alturas debe ser resoluble en el DOM (ver §5.1 del SDD
      // trialdesigner-survey-sizing). Al volver a Auto se limpian las tres
      // propiedades para recuperar el comportamiento natural/histórico.
      height: height === null ? "" : "100%",
      minWidth: width === null ? legacyMinWidth : "0px",
      minHeight: height === null ? "" : "0px",
      boxSizing: height === null ? "" : "border-box",
      overflowX: hasExplicitSize ? "visible" : "auto",
      overflowY: hasExplicitSize ? "visible" : "auto",
    },
  };
}

export function resolveSurveyContentScale(value: unknown): number {
  const { min, max } = SURVEY_CONTENT_SCALE;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : SURVEY_CONTENT_SCALE.default;
}

function scaledLength(
  base: string | undefined,
  defaultPixels: number,
  scale: number,
) {
  const length = base?.trim();
  return length
    ? `calc(${length === "0" ? "0px" : length} * ${scale / 100})`
    : `${(defaultPixels * scale) / 100}px`;
}

export function resolveSurveyThemeVariables({
  contentScale,
  themeVariables,
}: SurveyThemeConfig = {}): Record<string, string> {
  const variables =
    themeVariables &&
    typeof themeVariables === "object" &&
    !Array.isArray(themeVariables)
      ? Object.fromEntries(
          Object.entries(themeVariables).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        )
      : {};
  const scale = resolveSurveyContentScale(contentScale);
  if (scale === SURVEY_CONTENT_SCALE.default) return variables;

  return {
    ...variables,
    "--sjs-font-size": scaledLength(variables["--sjs-font-size"], 16, scale),
    "--sjs-base-unit": scaledLength(variables["--sjs-base-unit"], 8, scale),
  };
}

export function resolveSurveyDefinition(input: unknown) {
  const parsed: unknown = typeof input === "string" ? JSON.parse(input) : input;
  const config =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  const { contentScale, themeVariables, ...definition } = config;
  const cssVariables = resolveSurveyThemeVariables({
    contentScale,
    themeVariables,
  });
  const theme = Object.keys(cssVariables).length
    ? {
        cssVariables,
        themeName: "plain",
        colorPalette: "light" as const,
        isPanelless: false,
      }
    : null;
  return { definition, theme };
}
