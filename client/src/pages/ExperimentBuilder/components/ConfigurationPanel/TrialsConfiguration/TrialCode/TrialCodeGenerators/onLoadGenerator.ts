export function generateOnLoadCode(customOnLoad?: string, htmlResponses = false): string {
  const trimmed = customOnLoad?.trim() || "";
  if (!trimmed && !htmlResponses) return "";
  return `on_load: function() {
      ${htmlResponses ? "window.ExpBuilderHtmlResponses?.loaded(jsPsych);" : ""}
      ${trimmed}
    },`;
}
