import { expect, test, type Locator } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

test.use({ hasTouch: true, video: "off" });

async function buildSliderTrial(
  min: number,
  max: number,
  start: number,
  width: number,
) {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`slider-likert-${Date.now()}`);
  await author.createTrial("rating");
  await author.configureDynamicTrial("rating", {
    components: typed([]),
    response_components: typed([
      {
        type: "SliderResponseComponent",
        name: typed("rating"),
        coordinates: { x: 0, y: 0 },
        width,
        likert_mode: typed(true),
        min: typed(min),
        max: typed(max),
        slider_start: typed(start),
        step: typed(2),
        labels: typed(["Low", "High"]),
      },
      {
        type: "SliderResponseComponent",
        name: typed("original"),
        coordinates: { x: 0, y: 45 },
        width: 40,
        slider_start: typed(20),
        step: typed(10),
        labels: typed(["Low", "High"]),
      },
      {
        type: "ButtonResponseComponent",
        name: typed("finish"),
        coordinates: { x: 0, y: -55 },
        choices: typed(["Continue"]),
        width: 20,
        height: 8,
      },
    ]),
    response_ends_trial: typed(true),
  });
  const artifact = await author.compileAndBuild();
  return { author, artifact };
}

async function center(locator: Locator) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("[RUNTIME-SLIDER-LIKERT] aligns marks with the indicator and saves the selected integer", async ({
  page,
}) => {
  const { author, artifact } = await buildSliderTrial(1, 5, 3, 45);
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(artifact.experimentUrl);
  const control = page.locator("[data-likert-slider]");
  const slider = control.getByRole("slider");
  const rail = control.locator("[data-likert-rail]");
  const indicator = rail.locator("[data-likert-thumb]");
  const selected = rail.locator("[data-likert-mark][data-selected]");
  await expect(slider).toHaveValue("3");
  await expect(slider).toHaveAttribute("step", "1");
  await expect(selected).toHaveText("3");
  await expect(rail.locator("[data-likert-mark]")).toHaveText([
    "1",
    "2",
    "3",
    "4",
    "5",
  ]);
  const original = page.locator("#slider-original");
  await expect(original.getByRole("slider")).toHaveAttribute("step", "10");
  await expect(original.locator("[data-slider-labels]")).toHaveText("LowHigh");

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const root = page.locator("#jspsych-dynamic-plugin-container");
    await expect
      .poll(async () => (await root.boundingBox())!.width)
      .toBe(width);
    const trackY = (await center(rail)).y;
    for (const value of [1, 2, 3, 4, 5]) {
      const mark = rail.locator(`[data-likert-mark="${value}"]`);
      const markX = (await center(mark)).x;
      if (width === 390) await page.touchscreen.tap(markX, trackY);
      else await page.mouse.click(markX, trackY);
      await expect(slider).toHaveValue(String(value));
      await expect(selected).toHaveText(String(value));
      expect(Math.abs((await center(indicator)).x - markX)).toBeLessThan(0.5);
    }
    if (width === 1440) {
      const from = await center(indicator);
      const target = await center(rail.locator('[data-likert-mark="2"]'));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(target.x, trackY, { steps: 8 });
      await page.mouse.up();
      await expect(slider).toHaveValue("2");
      await expect(selected).toHaveText("2");
    }
  }

  await slider.press("ArrowLeft");
  await expect(selected).toHaveText("4");
  const scene = (await page
    .locator("canvas.dynamic-canvas-stage")
    .boundingBox())!;
  // The timed response button is painted and hit-tested on the scene canvas.
  await page.mouse.click(
    scene.x + scene.width / 2,
    scene.y + scene.height * 0.775,
  );
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  expect(session.data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        rating_response: 4,
        rating_slider_start: 3,
        original_response: 20,
      }),
    ]),
  );
  await runtime.assertNoRuntimeFailures();
});

test("keeps a narrow Likert scale aligned and scrolls to the selected mark", async ({
  page,
}) => {
  const { artifact } = await buildSliderTrial(120, 126, 123, 5);
  await page.goto(artifact.experimentUrl);
  const control = page.locator("[data-likert-slider]");
  const slider = control.getByRole("slider");
  const indicator = control.locator("[data-likert-thumb]");
  const selected = control.locator("[data-likert-mark][data-selected]");
  await expect(slider).toHaveValue("123");
  await expect
    .poll(() => control.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  await slider.press("End");
  await expect(selected).toHaveText("126");
  const bounds = (await control.boundingBox())!;
  const mark = await center(selected);
  expect(mark.x).toBeGreaterThan(bounds.x);
  expect(mark.x).toBeLessThan(bounds.x + bounds.width);
  expect(Math.abs((await center(indicator)).x - mark.x)).toBeLessThan(0.5);
});
