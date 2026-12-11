import {
  getComponentMediaField,
  readMediaBinding,
  resolveBoundMedia,
} from "../../../../../utils/codegen/mediaFields";
import type { MediaFolder } from "../../../../../utils/mapFileToUrl";
import { prepareHtmlForRender } from "../../../../../utils/htmlBuilderFragment/prepare";
import type { SurveyLayoutConfig } from "../../../../../../../../../shared/dynamic-layout/survey";
import imagePlaceholder from "../../../../../../../assets/image.png";
import type { PreviewViewport, TrialComponent } from "../types";
import { getLikertPreviewValues, isLikertEnabled } from "../sliderLikertConfig";
import { renderPreviewButtonComponent } from "./runtimePreviewButtons";
import {
  renderPreviewFileUploadComponent,
  renderPreviewInputComponent,
  renderPreviewSliderComponent,
} from "./runtimePreviewForm";
import {
  renderPreviewHtmlComponent,
  renderPreviewImageComponent,
  renderPreviewVideoComponent,
} from "./runtimePreviewMedia";
import { renderPreviewSketchpadComponent } from "./runtimePreviewSketchpad";
import {
  resolvePreviewParam,
  type ComponentCsvPreview,
  type RenderContext,
} from "./runtimePreviewShared";
import { renderPreviewSurveyComponent } from "./runtimePreviewSurvey";
import { renderPreviewTextComponent } from "./runtimePreviewText";

type RuntimeCopy = {
  element: HTMLElement;
  destroy: () => void;
  updateSurveyLayout?: (config: SurveyLayoutConfig) => void;
};

type AssetResolver = (value: string, mediaType?: MediaFolder) => string;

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
          ? prepareHtmlForRender(
              readMediaBinding(entry, csvPreview?.row),
              csvPreview?.uploadedFiles ?? [],
              undefined,
              (url) => resolveAsset(url, "img"),
              [component.id, key],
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
      component.id,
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
