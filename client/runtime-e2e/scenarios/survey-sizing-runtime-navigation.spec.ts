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

test("[RUNTIME-SURVEY-SIZING-NAVIGATION] respects top and hidden navigation and fitToContainer:false with a long survey", async ({
  page,
}) => {
  const runtime = new RuntimeObserver(page);

  // Navegación superior + tema + progress bar.
  {
    const author = new ScenarioAuthor(runtimeApiBaseUrl);
    await author.createExperiment(`survey-v9top-${Date.now()}`);
    await author.createTrial("Survey");
    await author.configureDynamicTrial("Survey", {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("survey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(760),
          survey_height: typed(520),
          survey_json: typed({
            themeVariables: {
              "--sjs-general-backcolor-dim": "#e8edf5",
              "--sjs-primary-backcolor": "#334155",
            },
            showNavigationButtons: "top",
            showProgressBar: "top",
            elements: [{ type: "text", name: "themed", title: "Themed question" }],
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
    const url = await buildScenarioTrialPreview(author, "Survey");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
    await expect
      .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
      .toBe(true);
    const themed = await sizingSnapshot(page);
    expect(themed.host?.attribute).toBe("fixed");
    expect(themed.navAbovePage).toBe(true);
    expect(themed.root?.background).toBe("rgb(232, 237, 245)");
    await expect(page.locator(".sd-progress-buttons--top").first()).toBeVisible();
    await page.getByRole("button", { name: "Complete", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
        ),
      )
      .toBe(true);
  }

  // Navegación oculta: sin navegación artificial en el DOM.
  {
    const author = new ScenarioAuthor(runtimeApiBaseUrl);
    await author.createExperiment(`survey-v9hidden-${Date.now()}`);
    await author.createTrial("Survey");
    await author.configureDynamicTrial("Survey", {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("survey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(760),
          survey_height: typed(520),
          survey_json: typed({
            showNavigationButtons: "none",
            elements: [{ type: "text", name: "noNav", title: "No navigation" }],
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
    const url = await buildScenarioTrialPreview(author, "Survey");
    await page.goto(url);
    await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
    await expect
      .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
      .toBe(true);
    expect(
      await page
        .locator("#jspsych-survey-surveyjs-container .sd-body__navigation")
        .count(),
    ).toBe(0);
    expect(
      await page
        .locator("#jspsych-survey-surveyjs-container .sd-navigation__complete-btn")
        .count(),
    ).toBe(0);
  }

  // fitToContainer:false con contenido largo y caja corta.
  {
    const author = new ScenarioAuthor(runtimeApiBaseUrl);
    await author.createExperiment(`survey-v9fit-${Date.now()}`);
    await author.createTrial("Survey");
    await author.configureDynamicTrial("Survey", {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("survey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(760),
          survey_height: typed(320),
          survey_json: typed({
            fitToContainer: false,
            elements: Array.from({ length: 8 }, (_, index) => ({
              type: "text",
              name: `q${index + 1}`,
              title: `Question ${index + 1}`,
            })),
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
    const url = await buildScenarioTrialPreview(author, "Survey");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
    await expect
      .poll(async () => {
        const state = await sizingSnapshot(page);
        return state.root && state.host && state.root.offsetH >= state.host.offsetH;
      })
      .toBe(true);
    const initial = await sizingSnapshot(page);
    expect(initial.root?.classes).not.toContain("sd-root-modern--full-container");
    expect(initial.scroller).toBeNull();
    expect(initial.box!.scrollH).toBeGreaterThan(initial.box!.clientH);
    expect(initial.root!.scrollH).toBe(initial.root!.offsetH);

    // Interacción real de usuario: rueda hasta la última pregunta y Complete.
    const box = page.locator("#jspsych-survey-surveyjs-container");
    const complete = page
      .locator("#jspsych-survey-surveyjs-container .sd-navigation__complete-btn")
      .first();
    for (let wheel = 0; wheel < 30; wheel++) {
      const boxRect = (await box.boundingBox())!;
      const rect = await complete.boundingBox();
      if (
        rect &&
        rect.y >= boxRect.y - 1 &&
        rect.y + rect.height <= boxRect.y + boxRect.height + 1
      ) {
        break;
      }
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    const boxRect = (await box.boundingBox())!;
    const completeRect = (await complete.boundingBox())!;
    expect(completeRect.y + completeRect.height).toBeLessThanOrEqual(
      boxRect.y + boxRect.height + 1,
    );
    // H-04: la última pregunta también queda geométricamente accesible.
    expect(
      await insideMainScroll(page, page.locator("[data-name='q8'] input")),
    ).toBe(true);
    expect((await sizingSnapshot(page)).box!.scrollTop).toBeGreaterThan(0);
    await complete.click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
        ),
      )
      .toBe(true);
  }

  await runtime.assertNoRuntimeFailures();
});

