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

test("[RUNTIME-SURVEY-SIZING-AXES] resolves Auto per axis with historical min_width and default scale", async ({
  page,
}) => {
  // H-02: configuraciones compiladas — ancho Auto/alto fijo, ancho fijo/alto
  // Auto y Auto/Auto con min_width histórico 620px (escala predeterminada 100%).
  const oneQuestion = {
    elements: [{ type: "text", name: "only", title: "Only question", placeholder: "Answer" }],
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-axes-${Date.now()}`);
  const variants = [
    { alias: "WidthAuto", name: "widthAutoSurvey", width: null, height: 520 },
    { alias: "HeightAuto", name: "heightAutoSurvey", width: 760, height: null },
    { alias: "BothAuto", name: "bothAutoSurvey", width: null, height: null },
  ] as const;
  for (const variant of variants) {
    await author.createTrial(variant.alias);
    await author.configureDynamicTrial(variant.alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(variant.name),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          ...(variant.width !== null ? { survey_width: typed(variant.width) } : {}),
          ...(variant.height !== null ? { survey_height: typed(variant.height) } : {}),
          survey_json: typed(oneQuestion),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  // 1) Ancho Auto + alto explícito: min_width histórico manda en el ancho.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(520);
  const widthAuto = await sizingSnapshot(page);
  expect(widthAuto.box?.offsetW).toBe(620);
  expect(widthAuto.host?.attribute).toBe("fixed");
  expect(widthAuto.rootCoversHost).toBe(true);
  await page.getByPlaceholder("Answer").fill("width auto");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  // 2) Ancho explícito + alto Auto: altura natural, sin contrato de alto fijo.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(760);
  // (cast de tipos en las evaluaciones de DOM, sin cambios de comportamiento)

  const heightAuto = await sizingSnapshot(page);
  expect(heightAuto.host?.attribute).toBeNull();
  expect(heightAuto.rootCoversHost).toBe(true);
  expect(heightAuto.box!.offsetH).toBe(heightAuto.root!.offsetH);
  expect(heightAuto.box!.offsetH).toBeGreaterThan(160);
  await page.getByPlaceholder("Answer").fill("height auto");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  // 3) Auto/Auto: comportamiento histórico (620 de min_width, alto natural).
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(620);
  const bothAuto = await sizingSnapshot(page);
  expect(bothAuto.host?.attribute).toBeNull();
  expect(bothAuto.box!.offsetH).toBe(bothAuto.root!.offsetH);
  // Escala predeterminada 100%: comportamiento histórico sin overrides.
  const defaultScaleVars = await page.evaluate(() => {
    const root = document.querySelector(
      "#jspsych-survey-surveyjs-container .sd-root-modern",
    ) as HTMLElement;
    const style = getComputedStyle(root);
    return {
      fontSize: style.getPropertyValue("--sjs-font-size"),
      baseUnit: style.getPropertyValue("--sjs-base-unit"),
    };
  });
  expect(defaultScaleVars.fontSize).toBe("");
  expect(defaultScaleVars.baseUnit).toBe("");
  await page.getByPlaceholder("Answer").fill("both auto");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data;
  expect(JSON.stringify(rows)).toContain('"widthAutoSurvey_response":{"only":"width auto"}');
  expect(JSON.stringify(rows)).toContain('"heightAutoSurvey_response":{"only":"height auto"}');
  expect(JSON.stringify(rows)).toContain('"bothAutoSurvey_response":{"only":"both auto"}');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-SCALE-ISOLATION] isolates Content Scale 85% and 110% between simultaneous surveys", async ({
  page,
}) => {
  // H-02: dos Surveys simultáneos — A 85% explícito 760×520, B 110% Auto con
  // tema propio; las variables de una instancia no contaminan a la otra.
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-scale-isolation-${Date.now()}`);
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
          contentScale: 85,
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
          contentScale: 110,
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

      const scaleVars = () =>
    page.evaluate(() => {
      const hosts = Array.from(document.querySelectorAll(".jspsych-survey-container"));
      const byTheme = hosts.map((host) => {
        const root = host.querySelector(".sd-root-modern") as HTMLElement;
        // El título se compone con font-size:0 y el span interior consume
        // var(--sjs-font-questiontitle-size, var(--sjs-font-size, 16px)).
        const title = root.querySelector(".sd-element__title span") as HTMLElement | null;
        return {
          primary: getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor"),
          fontSizeVar: getComputedStyle(root).getPropertyValue("--sjs-font-size"),
          baseUnitVar: getComputedStyle(root).getPropertyValue("--sjs-base-unit"),
          titleFont: title ? getComputedStyle(title).fontSize : null,
        };
      });
      return {
        a: byTheme.find((entry) => entry.primary !== "#7c3aed"),
        b: byTheme.find((entry) => entry.primary === "#7c3aed"),
      };
    });

  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  const initial = await sizingSnapshot(page);
  expect(initial.stylesheetCount).toBe(1);
  const vars = await scaleVars();
  // 85%: bases predeterminadas escaladas (13.6px / 6.8px).
  expect(vars.a?.fontSizeVar).toBe("13.6px");
  expect(vars.a?.baseUnitVar).toBe("6.8px");
  // 110%: 17.6px / 8.8px, con su tema propio intacto.
  expect(vars.b?.fontSizeVar).toBe("17.6px");
  expect(vars.b?.baseUnitVar).toBe("8.8px");
  expect(vars.b?.primary).toBe("#7c3aed");
  // Sin contaminación cruzada: los títulos consumen la base escalada propia.
  expect(vars.a?.titleFont).toBe("13.6px");
  expect(vars.b?.titleFont).toBe("17.6px");

  await page.getByPlaceholder("Answer A").fill("A kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .first()
    .click();
  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  const afterA = await scaleVars();
  expect(afterA.a?.fontSizeVar).toBe("13.6px");
  expect(afterA.b?.fontSizeVar).toBe("17.6px");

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

