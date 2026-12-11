import { attachSurveyMetrics } from "../support/surveySizingEvidence";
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
  type SurveyMetrics,
} from "../support/surveySizingMetrics";

test("[RUNTIME-SURVEY-SIZING-PARITY] measures the common one-question fixture in Run Demo and local execution", async ({
  page,
}, testInfo) => {
  // H-03: fixture común reproducible (una pregunta, sin tema ni escala) igual
  // al escenario `?scenario=parity` del diseñador. Registra mediciones reales
  // en el escenario de paridad del diseñador.
  const parityJson = {
    elements: [
      { type: "text", name: "only", title: "Only question", placeholder: "Answer" },
    ],
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-parity-${Date.now()}`);
  for (const [alias, height] of [
    ["Short", 520],
    ["Tall", 900],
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
          survey_json: typed(parityJson),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  const parity: Record<string, unknown> = {
    fixture: "one-question-760x520-and-760x900-scale-100",
  };

  // Ejecución local: 520 y 900 en viewport normal y estrecho.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(520);
  parity.local520Normal = await collectSurveyMetrics(page);
  const local520Normal = parity.local520Normal as SurveyMetrics;
  const localBaseline = local520Normal.input
    ? {
        width: local520Normal.input.offsetWidth!,
        height: local520Normal.input.offsetHeight!,
        fontSize: local520Normal.input.computed!.fontSize!,
      }
    : undefined;
  assertSurveySizingContract(local520Normal, {
    boxWidth: 760,
    boxHeight: 520,
    inputBaseline: localBaseline,
  });
  const local520NormalWidth = (await page
    .locator("#jspsych-survey-surveyjs-container")
    .first()
    .boundingBox())!.width;
  await page.setViewportSize({ width: 720, height: 800 });
  await waitForVisibleWidthChange(page, local520NormalWidth);
  parity.local520Narrow = await collectSurveyMetrics(page);
  const local520Narrow = parity.local520Narrow as SurveyMetrics;
  assertSurveySizingContract(local520Narrow, {
    boxWidth: 760,
    boxHeight: 520,
    inputBaseline: localBaseline,
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(async () => {
      const rect = await page
        .locator("#jspsych-survey-surveyjs-container")
        .first()
        .boundingBox();
      return rect ? rect.width : 0;
    })
    .toBeGreaterThan(300);
  await page.getByPlaceholder("Answer").fill("short parity");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(900);
  parity.local900Normal = await collectSurveyMetrics(page);
  assertSurveySizingContract(parity.local900Normal as SurveyMetrics, {
    boxWidth: 760,
    boxHeight: 900,
    inputBaseline: localBaseline,
  });
  const local900NormalWidth = (await page
    .locator("#jspsych-survey-surveyjs-container")
    .first()
    .boundingBox())!.width;
  await page.setViewportSize({ width: 720, height: 800 });
  await waitForVisibleWidthChange(page, local900NormalWidth);
  parity.local900Narrow = await collectSurveyMetrics(page);
  assertSurveySizingContract(parity.local900Narrow as SurveyMetrics, {
    boxWidth: 760,
    boxHeight: 900,
    inputBaseline: localBaseline,
  });
  await page.getByPlaceholder("Answer").fill("tall parity");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  // Run Demo (ruta real /api/trials-preview): mismas medidas.
  let previewBaseline:
    | { width: number; height: number; fontSize: string }
    | undefined;
  for (const [alias, height] of [
    ["Short", 520],
    ["Tall", 900],
  ] as const) {
    const url = await buildScenarioTrialPreview(author, alias);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect
      .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
      .toBe(height);
    parity[`preview${height}Normal`] = await collectSurveyMetrics(page);
    const previewNormal = parity[`preview${height}Normal`] as SurveyMetrics;
    if (height === 520 && previewNormal.input) {
      previewBaseline = {
        width: previewNormal.input.offsetWidth!,
        height: previewNormal.input.offsetHeight!,
        fontSize: previewNormal.input.computed!.fontSize!,
      };
    }
    assertSurveySizingContract(previewNormal, {
      boxWidth: 760,
      boxHeight: height,
      inputBaseline: previewBaseline,
    });
    const previewNormalWidth = (await page
      .locator("#jspsych-survey-surveyjs-container")
      .first()
      .boundingBox())!.width;
    await page.setViewportSize({ width: 720, height: 800 });
    await waitForVisibleWidthChange(page, previewNormalWidth);
    await expect
      .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
      .toBe(height);
    parity[`preview${height}Narrow`] = await collectSurveyMetrics(page);
    assertSurveySizingContract(parity[`preview${height}Narrow`] as SurveyMetrics, {
      boxWidth: 760,
      boxHeight: height,
      inputBaseline: previewBaseline,
    });
  }

  await attachSurveyMetrics(testInfo, page, "survey-parity-runtime", parity);
  await runtime.assertNoRuntimeFailures();
});

