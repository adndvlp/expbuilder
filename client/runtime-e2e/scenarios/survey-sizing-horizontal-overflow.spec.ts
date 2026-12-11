import { expect, test } from "@playwright/test";
import {
  surveyOverflowFixture,
  surveyOverflowSize,
} from "../../e2e/fixtures/surveySizingOverflow";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { buildScenarioTrialPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { typed } from "../support/responsiveScene";
import { runtimeApiBaseUrl } from "../support/session";
import { assertSurveyOverflow } from "../support/surveySizingOverflowAssertions";

test("[RUNTIME-SURVEY-SIZING-HORIZONTAL] reaches wide content locally and with the public styles", async ({
  page,
}, testInfo) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-overflow-${Date.now()}`);
  const cases = [
    { alias: "Fit", fit: true, question: "wide-fit" },
    { alias: "No fit", fit: false, question: "wide-no-fit" },
  ];
  for (const { alias, fit } of cases) {
    await author.createTrial(alias);
    await author.configureDynamicTrial(alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("wideSurvey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(surveyOverflowSize.width),
          survey_height: typed(surveyOverflowSize.height),
          survey_json: typed(surveyOverflowFixture(fit)),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }

  const runtime = new RuntimeObserver(page);
  const surveyBox = (question: string) =>
    page.locator("#jspsych-survey-surveyjs-container").filter({
      has: page.locator(`[data-name="${question}"]`),
    });
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const { alias, fit, question } of cases) {
    await page.goto(await buildScenarioTrialPreview(author, alias));
    await assertSurveyOverflow(page, surveyBox(question), fit, {
      testInfo,
      name: `local-${question}`,
    });
  }

  const artifact = await author.compileAndBuild();
  const published = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
    undefined,
    { mode: "f4-public" },
  );
  await page.goto(published.url);
  for (const { fit, question } of cases) {
    const box = surveyBox(question);
    await assertSurveyOverflow(page, box, fit, {
      testInfo,
      name: `public-${question}`,
    });
    await box.getByRole("button", { name: "Complete", exact: true }).click();
  }
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.assertNoRuntimeFailures();
});
