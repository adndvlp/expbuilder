import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { generateSingleTrialCode } from "../../src/pages/ExperimentBuilder/utils/generateTrialLoopCodes";
import type { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { buildScenarioPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import {
  builderIds,
  loadPersistedSession,
  runtimeApiBaseUrl,
} from "../support/session";

import {
  authorMediaExperiment,
  blue,
  catalogUrl,
  csvTrial,
  endTrial,
  green,
  red,
  rgb,
  skippedTrial,
  typedTrial,
} from "../support/mediaCatalogFixture";

async function mainPixel(page: Page) {
  const stage = page.locator("#jspsych-dynamic-webgl-stage");
  const bounds = await stage.boundingBox();
  if (!bounds) return [];
  const sample = await page.screenshot({
    clip: {
      x: Math.floor(bounds.x + bounds.width / 2),
      y: Math.floor(bounds.y + bounds.height / 2),
      width: 1,
      height: 1,
    },
  });
  return [...(await sharp(sample).removeAlpha().raw().toBuffer())];
}

async function choose(
  page: Page,
  main: keyof typeof rgb,
  sketch: keyof typeof rgb,
  value: string,
) {
  await expect.poll(() => mainPixel(page)).toEqual(rgb[main]);
  await expect
    .poll(() =>
      page
        .locator("#sketchpad-canvas")
        .evaluate((element: HTMLCanvasElement) =>
          [...element.getContext("2d")!.getImageData(8, 8, 1, 1).data].slice(
            0,
            3,
          ),
        ),
    )
    .toEqual(rgb[sketch]);
  const button = page.getByRole("button", { name: value, exact: true });
  const picture = button.locator("img");
  await expect(picture).toHaveAttribute("src", catalogUrl(blue));
  await expect
    .poll(() =>
      picture.evaluate((element: HTMLImageElement) => element.naturalWidth),
    )
    .toBe(64);
  // DynamicPlugin can replace the button during pointerup, before the click event.
  const bounds = await button.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.click(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2,
  );
}

function responses(rows: Record<string, unknown>[]) {
  return rows.flatMap((row) =>
    typeof row.choice_response === "string" ? [row.choice_response] : [],
  );
}

async function followBranch(runtime: RuntimeObserver, author: ScenarioAuthor) {
  await choose(runtime.page, green, red, blue);
  await expect(runtime.page.getByText(endTrial, { exact: true })).toBeVisible();
  await expect(runtime.page.getByText(skippedTrial, { exact: true })).toHaveCount(0);
  const snapshot = await runtime.snapshot();
  expect(snapshot.events).toContainEqual(
    expect.objectContaining({
      type: "branch-decision",
      payload: expect.objectContaining({
        conditionId: 91,
        targetId: author.id(endTrial),
        usedDefault: false,
      }),
    }),
  );
  await runtime.continue();
  await expect(
    runtime.page.getByText("Experiment complete. Thank you!"),
  ).toBeVisible();
}

test("[RUNTIME-MEDIA-CATALOG-ACCEPTANCE] draws the chosen PNGs and branches on the original image response", async ({
  page,
}) => {
  const { author, files, graph } = await authorMediaExperiment();
  const { experimentId, client } = author;
  const media = Object.keys(rgb).map(catalogUrl);
  const getTrial = (id: string | number) => client.getTrial(experimentId, id);
  const code = await generateSingleTrialCode(
    await getTrial(author.id(csvTrial)),
    files,
    experimentId,
    getTrial,
    async (id) => graph.scopes[String(id)]?.items ?? [],
    (id) => client.getLoop(experimentId, id),
    { apiBaseUrl: runtimeApiBaseUrl, validateMedia: true },
  );

  await page.addInitScript(() => {
    const loaded: string[] = [];
    Object.assign(window, { imagesBeforeSketchpad: loaded });
    window.Image = new Proxy(window.Image, {
      construct(target, args) {
        const image = Reflect.construct(target, args) as HTMLImageElement;
        image.addEventListener("load", () => {
          if (
            !document.getElementById("sketchpad-canvas") &&
            image.naturalWidth
          ) {
            loaded.push(new URL(image.currentSrc).pathname);
          }
        });
        return image;
      },
    });
  });

  const runtime = new RuntimeObserver(page);
  const preview = await buildScenarioPreview(
    experimentId,
    csvTrial,
    code,
    files,
  );
  const requests = media.map((path) =>
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/${experimentId}/${path}`,
    ),
  );
  await page.goto(preview);
  expect((await Promise.all(requests)).every((response) => response.ok())).toBe(
    true,
  );
  await choose(page, red, green, blue);
  const preloaded = await page.evaluate(
    () =>
      (window as unknown as { imagesBeforeSketchpad: string[] })
        .imagesBeforeSketchpad,
  );
  expect(preloaded).toEqual(
    expect.arrayContaining(media.map((path) => `/${experimentId}/${path}`)),
  );
  await choose(page, green, red, catalogUrl(blue));
  const output = page.locator("#jspsych-data-display");
  await expect(output).toBeVisible();
  expect(responses(JSON.parse((await output.textContent())!))).toEqual([
    blue,
    catalogUrl(blue),
  ]);

  const artifact = await author.compileAndBuild(files);
  await page.goto(artifact.experimentUrl);
  await choose(page, red, green, blue);
  await choose(page, green, red, catalogUrl(blue));
  await followBranch(runtime, author);
  const { session } = await loadPersistedSession(
    experimentId,
    await runtime.sessionId(),
  );
  const route = [csvTrial, csvTrial, typedTrial, endTrial].map((alias) =>
    String(author.id(alias)),
  );
  expect(builderIds(session.data)).toEqual(route);
  expect(responses(session.data)).toEqual([blue, catalogUrl(blue), blue]);

  const { url, uploads } = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
    files,
  );
  await page.goto(url);
  await choose(page, red, green, blue);
  await choose(page, green, red, catalogUrl(blue));
  await followBranch(runtime, author);
  const events = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) =>
      (upload.data.events ?? []).map((event) => event.payload),
    );
  expect(builderIds(events)).toEqual(route);
  expect(responses(events)).toEqual([blue, catalogUrl(blue), blue]);
  await runtime.assertNoRuntimeFailures();
});
