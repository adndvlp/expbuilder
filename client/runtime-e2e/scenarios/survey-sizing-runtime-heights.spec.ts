import { expect, test, type Page } from "@playwright/test";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { runtimeApiBaseUrl, loadPersistedSession } from "../support/session";
import { buildScenarioTrialPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { image, typed } from "../support/responsiveScene";
import {
  authorSurvey,
  completeSurvey,
  insideMainScroll,
  readFixtureVideo,
  sizingSnapshot,
  waitForVisibleWidthChange,
} from "../support/surveySizingScenario";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
  writeParitySection,
  type SurveyMetrics,
} from "../support/surveySizingMetrics";

test("[RUNTIME-SURVEY-SIZING-HEIGHTS] fills explicit heights 520 and 900 with the same natural controls", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-heights-${Date.now()}`);
  for (const [alias, height, placeholder] of [
    ["Short", 520, "Short answer"],
    ["Tall", 900, "Tall answer"],
  ] as const) {
    await author.createTrial(alias);
    await author.configureDynamicTrial(alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(alias === "Short" ? "shortSurvey" : "tallSurvey"),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          survey_width: typed(760),
          survey_height: typed(height),
          survey_json: typed({
            elements: [
              { type: "text", name: "only", title: "Only question", placeholder },
            ],
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  const box = page.locator("#jspsych-survey-surveyjs-container");
  await expect(box).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(520);
  const short = await sizingSnapshot(page);
  expect(short.host?.attribute).toBe("fixed");
  expect(short.stylesheetCount).toBe(1);
  expect(short.rootCoversHost).toBe(true);
  expect(
    Math.abs(short.navGapToRootBottomLogical! - short.bodyPaddingBottom),
  ).toBeLessThanOrEqual(2.5);
  expect(short.scroller!.scrollH).toBeLessThanOrEqual(short.scroller!.clientH);
  const shortInput = short.input;

  await page.getByPlaceholder("Short answer").fill("short kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(900);
  const tall = await sizingSnapshot(page);
  expect(tall.host?.attribute).toBe("fixed");
  expect(tall.rootCoversHost).toBe(true);
  expect(
    Math.abs(tall.navGapToRootBottomLogical! - tall.bodyPaddingBottom),
  ).toBeLessThanOrEqual(2.5);
  expect(tall.scroller!.scrollH).toBeLessThanOrEqual(tall.scroller!.clientH);
  // Misma altura de input y fuente en ambos altos.
  expect(tall.input).toEqual(shortInput);

  await page.getByPlaceholder("Tall answer").fill("tall kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data;
  expect(JSON.stringify(rows)).toContain('"shortSurvey_response":{"only":"short kept"}');
  expect(JSON.stringify(rows)).toContain('"tallSurvey_response":{"only":"tall kept"}');
  await runtime.assertNoRuntimeFailures();
});

