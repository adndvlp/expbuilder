import type { Page } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { typed } from "../support/responsiveScene";

/**
 * ¿Está el elemento completamente dentro del área visible del scroll
 * principal de la caja? (comprobación geométrica aprobada en F1/F2, más
 * estricta que toBeVisible).
 */
export async function insideMainScroll(
  page: Page,
  locator: ReturnType<Page["locator"]>,
): Promise<boolean> {
  const boxRect = await page
    .locator("#jspsych-survey-surveyjs-container")
    .first()
    .boundingBox();
  const rect = await locator.boundingBox();
  if (!boxRect || !rect) return false;
  return (
    rect.x >= boxRect.x - 1 &&
    rect.y >= boxRect.y - 1 &&
    rect.x + rect.width <= boxRect.x + boxRect.width + 1 &&
    rect.y + rect.height <= boxRect.y + boxRect.height + 1
  );
}

export async function configureSurvey(
  author: ScenarioAuthor,
  alias: string,
  survey: {
    survey_width?: number;
    survey_height?: number;
    min_width?: string;
    survey_json?: unknown;
  },
) {
  await author.createTrial(alias);
  await author.configureDynamicTrial(alias, {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed(`survey-${alias.toLowerCase()}`),
        coordinates: { x: 0, y: 0 },
        min_width: typed(survey.min_width ?? "900px"),
        ...(survey.survey_width !== undefined && {
          survey_width: typed(survey.survey_width),
        }),
        ...(survey.survey_height !== undefined && {
          survey_height: typed(survey.survey_height),
        }),
        survey_json: typed(survey.survey_json),
      },
    ]),
    response_ends_trial: typed(true),
  });
}

export const shortSurveyJson = (placeholder: string, title = "Question") => ({
  elements: [
    { type: "text", name: "only", title, placeholder, isRequired: true },
  ],
});

export const longSurveyJson = (count: number) => ({
  pages: [
    {
      elements: Array.from({ length: count }, (_, index) => ({
        type: "text",
        name: `long-${index}`,
        title: `Long question ${index + 1}`,
        placeholder: `Long answer ${index + 1}`,
      })),
    },
  ],
});
