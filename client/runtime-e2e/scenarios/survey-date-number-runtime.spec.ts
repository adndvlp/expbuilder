import { expect, test } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

test("[RUNTIME-SURVEY-DATE-NUMBER] validates and persists native answers in both Survey runtimes", async ({ page }) => {
  const survey = {
    pages: [{
      elements: [
        {
          type: "text", inputType: "date", name: "visit",
          title: { default: "Visit date", es: "Fecha de visita" },
          isRequired: true, min: "2024-02-01", max: "2024-02-29",
        },
        {
          type: "panel", name: "scores",
          elements: [
            { type: "text", inputType: "number", name: "score", title: "Score", isRequired: true, min: -2, max: 4 },
            { type: "text", inputType: "number", name: "optional", title: "Optional score" },
          ],
        },
      ],
    }],
  };
  const surveyParams = {
    survey_json: typed(survey),
    survey_function: typed('(survey) => { survey.completeText = "Submit survey"; }'),
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-date-number-${Date.now()}`);
  await author.createTrial("Independent");
  await author.session.canvasDependencies().updateTrial(author.id("Independent"), {
    plugin: "plugin-survey",
    parameters: {},
    columnMapping: surveyParams,
  });
  await author.createTrial("Dynamic");
  await author.configureDynamicTrial("Dynamic", {
    response_components: typed([{
      type: "SurveyComponent",
      name: typed("survey"),
      coordinates: { x: 0, y: 0 },
      ...surveyParams,
    }]),
    response_ends_trial: typed(true),
  });

  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  for (const value of ["3.5", "0"]) {
    const date = page.locator('[data-name="visit"] input');
    const score = page.getByRole("spinbutton", { name: /^Score/ });
    const submit = page.getByRole("button", { name: "Submit survey", exact: true });
    await expect(page.getByText("Visit date", { exact: true })).toBeVisible();
    await expect(date).toHaveAttribute("type", "date");
    await submit.click();
    await expect(date).toHaveAttribute("aria-invalid", "true");

    await date.fill("2024-03-01");
    await score.fill("-3");
    await submit.click();
    await expect(date).toHaveAttribute("aria-invalid", "true");
    await expect(score).toHaveAttribute("aria-invalid", "true");

    await date.fill("2024-02-29");
    await score.fill(value);
    await submit.click();
  }
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(author.experimentId, await runtime.sessionId());
  const resultFor = (alias: string) =>
    session.data.find((row) => String(row.builder_id) === String(author.id(alias)));
  expect(resultFor("Independent")).toMatchObject({
    response: { visit: "2024-02-29", score: 3.5, optional: null },
  });
  expect(resultFor("Dynamic")).toMatchObject({
    survey_response: { visit: "2024-02-29", score: 0, optional: null },
  });
  await runtime.assertNoRuntimeFailures();
});
