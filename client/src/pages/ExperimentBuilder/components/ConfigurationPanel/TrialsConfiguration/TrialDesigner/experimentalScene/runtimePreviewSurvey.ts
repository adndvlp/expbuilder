import React from "react";
import { createRoot } from "react-dom/client";
import { Model } from "survey-core";
import { Survey } from "survey-react-ui";
import "survey-core/survey-core.min.css";
import {
  resolveSurveyDefinition,
  resolveSurveyLayout,
  type SurveyLayoutConfig,
} from "../../../../../../../../../shared/dynamic-layout/survey";
import { resolveSurveyImageColumns } from "../../utils/surveyImageLinks";
import type { PreviewViewport } from "../types";
import { renderPreviewSurveyContainer } from "./runtimePreviewForm";
import type { ComponentCsvPreview } from "./runtimePreviewShared";

export function renderPreviewSurveyComponent(
  container: HTMLElement,
  config: any,
  previewViewport: PreviewViewport,
  resolveAsset: (value: string) => string,
  componentId: string,
  csvPreview?: ComponentCsvPreview,
) {
  const { definition, theme } = resolveSurveyDefinition(config.survey_json);
  const survey = new Model(
    resolveSurveyImageColumns(
      JSON.parse(JSON.stringify(definition)),
      csvPreview?.row,
      csvPreview?.uploadedFiles ?? [],
      resolveAsset,
      undefined,
      undefined,
      [componentId, "survey_json"],
    ),
  );
  const autoWidthMode = survey.widthMode;
  if (resolveSurveyLayout(config, previewViewport).width !== null) {
    survey.widthMode = "responsive";
  }
  const initialWidthMode = survey.widthMode;

  if (typeof config.survey_function === "function") {
    config.survey_function(survey);
  }
  const widthModeOverridden = survey.widthMode !== initialWidthMode;
  if (theme && typeof survey.applyTheme === "function")
    survey.applyTheme(theme);
  if (
    typeof config.validation_function === "function" &&
    typeof survey.onValidateQuestion?.add === "function"
  ) {
    survey.onValidateQuestion.add(config.validation_function);
  }

  const rendered = renderPreviewSurveyContainer(container, config, {
    coordinateMode: "none",
    previewViewport,
  });
  const root = createRoot(rendered.surveyHost);
  root.render(React.createElement(Survey, { model: survey }));

  return {
    element: rendered.element,
    updateSurveyLayout(next: SurveyLayoutConfig) {
      const { width } = rendered.updateLayout(next);
      if (!widthModeOverridden) {
        const mode = width === null ? autoWidthMode : "responsive";
        if (mode !== survey.widthMode) survey.widthMode = mode;
      }
    },
    destroy() {
      root.unmount();
      rendered.element.remove();
    },
  };
}
