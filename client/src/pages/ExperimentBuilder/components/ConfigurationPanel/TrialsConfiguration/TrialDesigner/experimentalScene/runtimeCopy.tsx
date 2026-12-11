import React from "react";
import { createRoot } from "react-dom/client";
import { Model } from "survey-core";
import { resolveSurveyImageColumns } from "../../utils/surveyImageLinks";
import type { CsvRow } from "../../Csv/useCsvData";
import type { UploadedFile } from "../../../../../utils/codegen/types";
import {
  getComponentMediaField,
  readMediaBinding,
  resolveBoundMedia,
} from "../../../../../utils/codegen/mediaFields";
import type { MediaFolder } from "../../../../../utils/mapFileToUrl";
import { resolveHtmlImages } from "../../../../../utils/htmlImageReferences";
import { Survey } from "survey-react-ui";
import {
  resolveSurveyDefinition,
  resolveSurveyLayout,
  type SurveyLayoutConfig,
} from "../../../../../../../../../shared/dynamic-layout/survey";
import "survey-core/survey-core.min.css";
import imagePlaceholder from "../../../../../../../assets/image.png";
import type { PreviewViewport, TrialComponent } from "../types";
import { getLikertPreviewValues, isLikertEnabled } from "../sliderLikertConfig";
import { renderPreviewButtonComponent } from "./runtimePreviewButtons";
import {
  renderPreviewFileUploadComponent,
  renderPreviewInputComponent,
  renderPreviewSliderComponent,
  renderPreviewSurveyContainer,
} from "./runtimePreviewForm";
import {
  renderPreviewHtmlComponent,
  renderPreviewImageComponent,
  renderPreviewVideoComponent,
} from "./runtimePreviewMedia";
import { renderPreviewSketchpadComponent } from "./runtimePreviewSketchpad";
import {
  resolvePreviewParam,
  type RenderContext,
} from "./runtimePreviewShared";
import { renderPreviewTextComponent } from "./runtimePreviewText";

type RuntimeCopy = {
  element: HTMLElement;
  destroy: () => void;
  updateSurveyLayout?: (config: SurveyLayoutConfig) => void;
};

type AssetResolver = (value: string, mediaType?: MediaFolder) => string;
type ComponentCsvPreview = {
  row?: CsvRow;
  uploadedFiles: readonly UploadedFile[];
};

function resolveComponentConfig(
  component: TrialComponent,
  previewViewport: PreviewViewport,
  resolveAsset: AssetResolver,
  csvPreview?: ComponentCsvPreview,
) {
  const config: Record<string, any> = {};

  Object.entries(component.config || {}).forEach(([key, entry]) => {
    if (entry && typeof entry === "object" && entry.source === "none") return;
    const media = getComponentMediaField(component.type, key);
    if (!media) {
      config[key] =
        component.type === "HtmlComponent" && key === "stimulus"
          ? resolveHtmlImages(
              readMediaBinding(entry, csvPreview?.row),
              csvPreview?.uploadedFiles ?? [],
              undefined,
              (url) => resolveAsset(url, "img"),
            )
          : resolvePreviewParam(entry, undefined);
      return;
    }
    const value = readMediaBinding(entry, csvPreview?.row);
    const resolved = resolveBoundMedia(
      value,
      csvPreview?.uploadedFiles ?? [],
      media,
    );
    const assetUrl = (source: unknown) =>
      typeof source === "string" && source.trim()
        ? resolveAsset(source, media.mediaType)
        : "";
    config[key] = Array.isArray(resolved)
      ? resolved.map(assetUrl).filter(Boolean)
      : assetUrl(resolved);
    if (
      component.type === "ImageComponent" &&
      entry?.source === "csv" &&
      !config[key]
    ) {
      config[key] = imagePlaceholder;
    }
  });

  config.name = config.name || component.id;
  config.type = component.type;
  config.coordinates = { x: 0, y: 0 };
  config.zIndex = 0;
  config.rotation = 0;
  config.__canvas_width = previewViewport.width;
  for (const [field, pixelParam, relativeParam] of [
    ["textFontSize", "font_size", "_font_size_runtime_vw"],
    ["buttonFontSize", "button_font_size", "_button_font_size_runtime_vw"],
    ["inputFontSize", "input_font_size", "_input_font_size_runtime_vw"],
  ] as const) {
    const size = component[field];
    if (size != null) {
      config[pixelParam] = size;
      config[relativeParam] = (size / previewViewport.width) * 100;
    }
  }

  const exportsBoxSize =
    component.type !== "SurveyComponent" &&
    component.type !== "SketchpadComponent" &&
    component.type !== "FileUploadResponseComponent";

  if (exportsBoxSize && component.width > 0 && config.width == null) {
    config.width = (component.width / previewViewport.width) * 100;
  }
  if (exportsBoxSize && component.height > 0 && config.height == null) {
    config.height = (component.height / previewViewport.width) * 100;
  }

  if (component.type === "InputResponseComponent") {
    const fontSize = Number(
      component.inputFontSize ?? config.input_font_size ?? 16,
    );
    const width = component.inputWidth ?? 10 * fontSize * 0.55;
    const height = component.inputHeight ?? fontSize * 1.5;
    config.width = (width / previewViewport.width) * 100;
    config.height = (height / previewViewport.width) * 100;
  }

  config.__preview_width =
    config.width != null
      ? (Number(config.width) / 100) * previewViewport.width
      : undefined;
  config.__preview_height =
    config.height != null
      ? (Number(config.height) / 100) * previewViewport.width
      : undefined;

  return config;
}

function renderPreviewSurveyComponent(
  container: HTMLElement,
  config: any,
  previewViewport: PreviewViewport,
  resolveAsset: AssetResolver,
  csvPreview?: ComponentCsvPreview,
): RuntimeCopy {
  const { definition, theme } = resolveSurveyDefinition(config.survey_json);
  const survey = new Model(
    resolveSurveyImageColumns(
      JSON.parse(JSON.stringify(definition)),
      csvPreview?.row,
      csvPreview?.uploadedFiles ?? [],
      resolveAsset,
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
    updateSurveyLayout(next) {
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

/**
 * ponytail: frontend-only visual copy of DynamicPlugin renderers.
 * Keep this switch in sync only when a backend component's visible output changes.
 */
export function renderRuntimeCopy(
  container: HTMLElement,
  component: TrialComponent,
  previewViewport: PreviewViewport,
  resolveAsset: AssetResolver = (value) => value,
  csvPreview?: ComponentCsvPreview,
): RuntimeCopy {
  const config = resolveComponentConfig(
    component,
    previewViewport,
    resolveAsset,
    csvPreview,
  );
  const context: RenderContext = { coordinateMode: "none", previewViewport };
  if (
    component.type === "SliderResponseComponent" &&
    isLikertEnabled(component.config)
  ) {
    Object.assign(
      config,
      getLikertPreviewValues(component.config, csvPreview?.row),
    );
  }

  if (component.type === "SurveyComponent") {
    return renderPreviewSurveyComponent(
      container,
      config,
      previewViewport,
      resolveAsset,
      csvPreview,
    );
  }

  if (component.type === "SketchpadComponent") {
    const rendered = renderPreviewSketchpadComponent(
      container,
      config,
      context,
    );
    return {
      element: rendered.element,
      destroy: rendered.destroy,
    };
  }

  const element =
    component.type === "ImageComponent"
      ? renderPreviewImageComponent(container, config, context)
      : component.type === "VideoComponent"
        ? renderPreviewVideoComponent(container, config, context)
        : component.type === "HtmlComponent"
          ? renderPreviewHtmlComponent(container, config, context)
          : component.type === "TextComponent"
            ? renderPreviewTextComponent(container, config, context)
            : component.type === "ButtonResponseComponent"
              ? renderPreviewButtonComponent(container, config, context, {
                  choices: readMediaBinding(
                    component.config?.choices,
                    csvPreview?.row,
                  ),
                  catalog: csvPreview?.uploadedFiles ?? [],
                  resolveAsset: (url) => resolveAsset(url, "img"),
                })
              : component.type === "InputResponseComponent"
                ? renderPreviewInputComponent(container, config, context)
                : component.type === "SliderResponseComponent"
                  ? renderPreviewSliderComponent(container, config, context)
                  : component.type === "FileUploadResponseComponent"
                    ? renderPreviewFileUploadComponent(
                        container,
                        config,
                        context,
                      )
                    : null;

  if (!element) {
    throw new Error(`No frontend runtime copy for ${component.type}`);
  }

  return {
    element,
    destroy() {
      element.remove();
    },
  };
}
