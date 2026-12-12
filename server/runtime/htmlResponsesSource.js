import { collectHtmlResponses, createHtmlResponseCapture } from "./htmlResponseCapture.js";
import { createPluginHtmlResponses } from "./pluginHtmlResponses.js";
import { bindSurveyHtmlResponses } from "./surveyHtmlResponses.js";

export function getHtmlResponsesSource() {
  return `window.ExpBuilderHtmlResponses = (${createPluginHtmlResponses})(
    ${createHtmlResponseCapture},
    ${collectHtmlResponses},
    ${bindSurveyHtmlResponses}
  );`;
}
