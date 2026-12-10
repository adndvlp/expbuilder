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

test("[RUNTIME-SURVEY-SIZING-ISOLATION] keeps two simultaneous surveys independent, including an Auto one", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-isolation-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("surveyA"),
        coordinates: { x: -33, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [
            { type: "text", name: "firstA", title: "A question", placeholder: "Answer A" },
          ],
        }),
      },
      {
        type: "SurveyComponent",
        name: typed("surveyB"),
        coordinates: { x: 33, y: 0 },
        min_width: typed("620px"),
        survey_json: typed({
          themeVariables: { "--sjs-primary-backcolor": "#7c3aed" },
          elements: [
            { type: "text", name: "firstB", title: "B question", placeholder: "Answer B" },
          ],
        }),
      },
    ]),
    require_response_components: typed(["surveyA", "surveyB"]),
    response_ends_trial: typed(true),
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  const box = page.locator("#jspsych-survey-surveyjs-container");

  // Ambos Surveys renderizan en el mismo contenedor dinámico; medir por nombre
  // de componente a través de la estructura del plugin.
  const bMetrics = () =>
    page.evaluate(() => {
      const containers = Array.from(
        document.querySelectorAll(".jspsych-survey-container"),
      );
      const themed = containers.find((host) => {
        const root = host.querySelector(".sd-root-modern");
        return (
          root &&
          getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor") ===
            "#7c3aed"
        );
      });
      if (!themed) return null;
      const root = themed.querySelector(".sd-root-modern") as HTMLElement;
      const box = themed.closest(
        "#jspsych-survey-surveyjs-container",
      ) as HTMLElement;
      const input = root.querySelector("input") as HTMLInputElement;
      return {
        boxW: box.offsetWidth,
        boxH: box.offsetHeight,
        hostH: (themed as HTMLElement).offsetHeight,
        rootH: root.offsetHeight,
        theme: getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor"),
        background: getComputedStyle(root).backgroundColor,
        attribute: themed.getAttribute("data-expbuilder-survey-height"),
        inputH: input.offsetHeight,
        inputFont: getComputedStyle(input).fontSize,
      };
    });

  await expect(box.first()).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  const initial = await sizingSnapshot(page);
  expect(initial.stylesheetCount).toBe(1);
  const bBefore = await bMetrics();
  expect(bBefore).not.toBeNull();
  expect(bBefore!.theme).toBe("#7c3aed");
  expect(bBefore!.attribute).toBeNull();
  // A explícito cubre su caja; B conserva su tamaño natural Auto.
  expect(initial.rootCoversHost).toBe(true);

  // Completar A no termina el trial (B es requerido) y no altera a B.
  await page.getByPlaceholder("Answer A").fill("A kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .first()
    .click();
  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  expect(await bMetrics()).toEqual(bBefore);

  await page.getByPlaceholder("Answer B").fill("B kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .last()
    .click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data.filter(
    (row) => String(row.builder_id) === String(author.id("Survey")),
  );
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows[0])).toContain('"surveyA_response":{"firstA":"A kept"}');
  expect(JSON.stringify(rows[0])).toContain('"surveyB_response":{"firstB":"B kept"}');
  await runtime.assertNoRuntimeFailures();
});

