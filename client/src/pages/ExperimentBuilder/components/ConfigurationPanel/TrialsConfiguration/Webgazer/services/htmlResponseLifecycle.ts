import { generateOnLoadCode } from "../../TrialCode/TrialCodeGenerators/onLoadGenerator";
import { htmlResponseFinishCode } from "../../TrialCode/TrialCodeGenerators/onFinishGenerator";

function hasMarkedFields(value: unknown): boolean {
  return typeof value === "string" ? value.includes("data-expbuilder-response")
    : Array.isArray(value) && value.some(hasMarkedFields);
}

export function webgazerInstructionResponses(rows: Record<string, unknown>[], key: string) {
  if (!rows.some((row) => hasMarkedFields(row[key]))) return "";
  return `
    on_start: function(trial) {
      window.ExpBuilderHtmlResponses?.start(jsPsych, trial, {
        plugin: "plugin-html-button-response", htmlKeys: ["stimulus"],
      });
    },
    ${generateOnLoadCode(undefined, true)}
    ${htmlResponseFinishCode()}`;
}
