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

test("[RUNTIME-SURVEY-SIZING-FUNCTION] keeps a deliberate widthMode override from survey_function horizontally accessible", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-function-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(400),
        survey_json: typed({
          elements: [
            { type: "text", name: "answer", title: "Override question" },
            {
              type: "matrix",
              name: "matrix",
              title: "Wide matrix",
              columns: Array.from({ length: 8 }, (_, index) => ({
                value: `col${index + 1}`,
                text: `Column ${index + 1}`,
                cellType: "text",
                width: "180px",
              })),
              rows: ["Row one", "Row two"],
            },
          ],
        }),
        // El plugin aplica el fallback responsive por la caja explícita; el
        // callback re-afirma la restricción deliberada del autor (static) y
        // activa la barra de progreso superior (marca observable del callback).
        survey_function: typed(
          '(survey) => { survey.widthMode = "static"; survey.showProgressBar = "top"; }',
        ),
      },
    ]),
    response_ends_trial: typed(true),
  });
  const url = await buildScenarioTrialPreview(author, "Survey");
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
    .toBe(true);

  const initial = await sizingSnapshot(page);
  // El callback se ejecuta en el artefacto real y su restricción deliberada
  // no se revierte: widthMode queda static (cuerpo sd-body--static, no el
  // fallback responsive) y la barra de progreso superior aparece.
  await expect
    .poll(async () =>
      page
        .locator(".sd-body--static")
        .count(),
    )
    .toBe(1);
  expect(
    await page
      .locator(".sd-body--responsive")
      .count(),
  ).toBe(0);
  await expect(page.locator(".sd-progress-buttons--top").first()).toBeVisible();
  // La superficie vertical sigue el contrato de alto fijo (fitToContainer).
  expect(initial.root?.classes).toContain("sd-root-modern--full-container");
  expect(initial.rootCoversHost).toBe(true);
  expect(initial.box!.clientW).toBe(760);
  expect(initial.host?.attribute).toBe("fixed");
  expect(initial.scroller).not.toBeNull();

  // Interacción real: la matriz conserva sus columnas anchas (static) y se
  // alcanzan por desplazamiento horizontal del propio control.
  const matrix = page.locator("[data-name='matrix']");
  await expect
    .poll(async () =>
      matrix.evaluate((el) => el.scrollWidth > el.clientWidth),
    )
    .toBe(true);
  await matrix.locator(".sd-matrix__label").first().click();
  for (let arrow = 0; arrow < 8; arrow++) {
    if ((await matrix.evaluate((el) => el.scrollLeft)) > 0) break;
    await page.keyboard.press("ArrowRight");
  }
  expect(await matrix.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

  const input = page.locator("[data-name='answer'] input");
  await input.click();
  await page.keyboard.type("kept");
  await page
    .locator(".sd-navigation__complete-btn")
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
      ),
    )
    .toBe(true);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-ROW-REFLOW] reflows two questions in one row between compiled widths without deforming controls", async ({
  page,
}) => {
  // H-01: mismo JSON de SurveyJS con dos preguntas en una fila, dos
  // configuraciones COMPILADAS distintas (760×520 y 420×520, escala 100%).
  const rowSurveyJson = {
    elements: [
      { type: "text", name: "rowLeft", title: "Left", placeholder: "Left answer" },
      {
        type: "text",
        name: "rowRight",
        title: "Right",
        placeholder: "Right answer",
        startWithNewLine: false,
      },
    ],
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-row-reflow-${Date.now()}`);
  for (const [alias, width] of [
    ["Wide", 760],
    ["Narrow", 420],
  ] as const) {
    await author.createTrial(alias);
    await author.configureDynamicTrial(alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(alias === "Wide" ? "wideSurvey" : "narrowSurvey"),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          survey_width: typed(width),
          survey_height: typed(520),
          survey_json: typed(rowSurveyJson),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  const rowLayout = () =>
    page.evaluate(() => {
      const left = document
        .querySelector("[data-name='rowLeft']")!
        .getBoundingClientRect();
      const right = document
        .querySelector("[data-name='rowRight']")!
        .getBoundingClientRect();
      return {
        sameRow: Math.abs(left.top - right.top) < 2,
        leftThenRight: left.right <= right.left,
        stacked: right.top >= left.bottom - 1,
      };
    });
  const inputMetrics = () =>
    page.evaluate(() => {
      const left = document.querySelector("[data-name='rowLeft'] input") as HTMLElement;
      const right = document.querySelector("[data-name='rowRight'] input") as HTMLElement;
      return {
        left: { width: left.offsetWidth, height: left.offsetHeight, font: getComputedStyle(left).fontSize },
        right: { width: right.offsetWidth, height: right.offsetHeight, font: getComputedStyle(right).fontSize },
      };
    });

  // 760×520: comparten fila.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(760);
  // (cast de tipos en las evaluaciones de DOM, sin cambios de comportamiento)

  const wide = await sizingSnapshot(page);
  expect(wide.box?.offsetH).toBe(520);
  expect(wide.host?.attribute).toBe("fixed");
  const wideLayout = await rowLayout();
  expect(wideLayout.sameRow).toBe(true);
  expect(wideLayout.stacked).toBe(false);
  const wideInputs = await inputMetrics();
  expect(wide.box!.scrollW).toBeLessThanOrEqual(wide.box!.clientW + 1);

  await page.getByPlaceholder("Left answer").fill("left kept");
  await page.getByPlaceholder("Right answer").fill("right kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  // 420×520: reflow vertical, mismo alto, controles sin deformar.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(420);
  const narrow = await sizingSnapshot(page);
  expect(narrow.box?.offsetH).toBe(520);
  expect(narrow.host?.attribute).toBe("fixed");
  const narrowLayout = await rowLayout();
  expect(narrowLayout.sameRow).toBe(false);
  expect(narrowLayout.stacked).toBe(true);
  const narrowInputs = await inputMetrics();
  // H-01: tipografía y altura de inputs sin deformar entre configuraciones.
  expect(narrowInputs.left.font).toBe(wideInputs.left.font);
  expect(narrowInputs.left.height).toBe(wideInputs.left.height);
  expect(narrowInputs.right.height).toBe(wideInputs.right.height);
  // Sin overflow horizontal artificial tras el reflow.
  expect(narrow.box!.scrollW).toBeLessThanOrEqual(narrow.box!.clientW + 1);

  await page.getByPlaceholder("Left answer").fill("left kept");
  await page.getByPlaceholder("Right answer").fill("right kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data;
  expect(JSON.stringify(rows)).toContain('"wideSurvey_response":{"rowLeft":"left kept","rowRight":"right kept"}');
  expect(JSON.stringify(rows)).toContain('"narrowSurvey_response":{"rowLeft":"left kept","rowRight":"right kept"}');
  await runtime.assertNoRuntimeFailures();
});

