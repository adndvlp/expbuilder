import { ParamsOverrideCondition } from "../../../types";
import { generateParamsOverrideCode } from "./paramsOverrideGenerator";
import { generateBranchCustomParametersCode } from "./branchCustomParamsGenerator";
import type { HtmlResponseRuntime } from "../services/htmlResponseRuntime";

export function generateOnStartCode(options: {
  paramsOverride?: ParamsOverrideCondition[];
  mediaOverridesVariable?: string;
  isInLoop?: boolean;
  getVarName: (baseName: string) => string;
  customOnStart?: string;
  htmlResponses?: HtmlResponseRuntime;
}): string {
  const { paramsOverride, customOnStart, mediaOverridesVariable, htmlResponses } = options;

  const paramsOverrideCode = generateParamsOverrideCode(paramsOverride, mediaOverridesVariable);
  const branchCustomParamsCode = generateBranchCustomParametersCode();
  const trimmedCustom = customOnStart?.trim() || "";

  /* v8 ignore start -- branch custom parameter generation always returns a loop or window-scoped block. */
  if (!paramsOverrideCode && !branchCustomParamsCode && !trimmedCustom) {
    return "";
  }
  /* v8 ignore stop */

  const customBlock = trimmedCustom
    ? `\n      // --- User Custom Code ---\n      ${trimmedCustom}`
    : "";

  const fieldsVariable = htmlResponses?.buttonFieldsVariable;
  const rememberButton = fieldsVariable ? "const expBuilderOriginalButton = trial.button_html;" : "";
  const responseStart = htmlResponses ? `
      window.ExpBuilderHtmlResponses?.start(jsPsych, trial, {
        plugin: ${JSON.stringify(htmlResponses.plugin)},
        htmlKeys: ${JSON.stringify(htmlResponses.htmlKeys)},
        ${fieldsVariable ? `buttonFields: trial.button_html === expBuilderOriginalButton
          ? jsPsych.evaluateTimelineVariable(${JSON.stringify(fieldsVariable)}) : undefined,` : ""}
      });` : "";
  return `on_start: function(trial) {
      ${rememberButton}${paramsOverrideCode}
      // Then apply custom parameters from branching conditions (higher priority)${branchCustomParamsCode}${customBlock}${responseStart}
    },`;
}
