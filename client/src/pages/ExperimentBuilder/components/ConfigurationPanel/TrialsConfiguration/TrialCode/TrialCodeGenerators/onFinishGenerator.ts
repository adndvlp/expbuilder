import { BranchCondition } from "../../../types";
import { generateBranchConditionsCode } from "./branchConditionsGenerator";

export function htmlResponseFinishCode(finish = "") {
  return `on_finish: function(data) {
    const complete = () => {${finish}
    };
    const pending = window.ExpBuilderHtmlResponses?.finish(jsPsych, data);
    return pending ? pending.then(complete) : complete();
  },`;
}

export function generateOnFinishCode(options: {
  branches?: (string | number)[];
  branchConditions?: BranchCondition[];
  defaultNextTrialId?: string | number | null;
  isInLoop?: boolean;
  isMergePoint?: boolean;
  getVarName: (baseName: string) => string;
  customOnFinish?: string;
  htmlResponses?: boolean;
}): string {
  const customBlock = options.customOnFinish?.trim() ?? "";
  const finish = `
    ${customBlock}
    ${generateBranchConditionsCode({ ...options, branches: options.branches ?? [] })}`;
  if (options.htmlResponses) return htmlResponseFinishCode(finish);
  return `on_finish: function(data) {${finish}
  },`;
}
