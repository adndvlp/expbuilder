import {
  applyPreviewPosition,
  resolvePreviewParam,
  type RenderContext,
} from "./runtimePreviewShared";
import {
  resolveSurveyLayout,
  type SurveyLayoutConfig,
} from "../../../../../../../../../shared/dynamic-layout/survey";
import {
  ensureSurveySizingStyles,
  SURVEY_HEIGHT_ATTRIBUTE,
  SURVEY_HEIGHT_FIXED,
} from "../../../../../../../../../shared/dynamic-layout/surveyPresentation";

export function renderPreviewSurveyContainer(
  container: HTMLElement,
  config: any,
  context: RenderContext = {},
) {
  // Una única hoja compartida por documento, antes de la primera instancia
  // (§5.2 del SDD). Sin el atributo de alto fijo no aplica ninguna regla.
  ensureSurveySizingStyles(container.ownerDocument);
  const surveyContainer = document.createElement("div");
  surveyContainer.id = "jspsych-survey-surveyjs-container";
  applyPreviewPosition(surveyContainer, config, context);

  const innerContainer = document.createElement("div");
  innerContainer.classList.add("jspsych-survey-container");
  innerContainer.style.textAlign = "initial";
  surveyContainer.appendChild(innerContainer);

  const updateLayout = (next: SurveyLayoutConfig) => {
    const viewport = context.previewViewport;
    const layout = resolveSurveyLayout(
      {
        survey_width: resolvePreviewParam<unknown>(next.survey_width, null),
        survey_height: resolvePreviewParam<unknown>(next.survey_height, null),
        min_width: resolvePreviewParam<unknown>(next.min_width, null),
      },
      viewport,
    );
    if (viewport && layout.height === null) {
      layout.containerStyle.maxHeight = `${viewport.height * 0.9}px`;
    }
    if (viewport && layout.width === null) {
      layout.hostStyle.minWidth = layout.hostStyle.minWidth.replace(
        /(-?\d+(?:\.\d+)?)(?:vw|cqw)\b/gi,
        (_match, amount) => `${(Number(amount) / 100) * viewport.width}px`,
      );
    }
    Object.assign(surveyContainer.style, layout.containerStyle);
    Object.assign(innerContainer.style, layout.hostStyle);
    // La hoja compartida solo actúa mientras el alto es explícito; al volver
    // a Auto el atributo se retira y el comportamiento natural se recupera.
    if (layout.height === null) {
      innerContainer.removeAttribute(SURVEY_HEIGHT_ATTRIBUTE);
    } else {
      innerContainer.setAttribute(SURVEY_HEIGHT_ATTRIBUTE, SURVEY_HEIGHT_FIXED);
    }
    return layout;
  };
  updateLayout(config);

  container.appendChild(surveyContainer);
  return {
    element: surveyContainer,
    surveyHost: innerContainer,
    updateLayout,
  };
}

