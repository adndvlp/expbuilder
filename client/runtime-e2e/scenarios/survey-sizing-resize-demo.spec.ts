import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { createServer } from "vite";
import { browserTestEnv } from "../../e2e/harness/browserTestEnv";
import { dragHandle } from "../../e2e/tests/survey-sizing-designer-f3-helpers";
import {
  selectSurvey,
  snapshot,
} from "../../e2e/tests/survey-sizing-designer-helpers";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { typed } from "../support/responsiveScene";
import { runtimeApiBaseUrl } from "../support/session";
import {
  attachSurveyMetrics,
  attachSurveyScreenshot,
} from "../support/surveySizingEvidence";

test("[RUNTIME-SURVEY-SIZING-RESIZE-DEMO] runs the real demo with the survey dimensions committed by the last gesture", async ({
  page,
}, testInfo) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-resize-demo-${Date.now()}`);
  const trial = await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        survey_json: typed({ elements: [{ type: "text", name: "answer" }] }),
      },
    ]),
  });

  const experimentId = author.experimentId;
  const previewPath = `/${experimentId}/preview`;
  const proxy = {
    target: runtimeApiBaseUrl,
    changeOrigin: true,
    headers: { origin: runtimeApiBaseUrl },
  };
  const vite = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    envFile: false,
    define: Object.fromEntries(
      Object.entries(browserTestEnv(runtimeApiBaseUrl)).map(([key, value]) => [
        `import.meta.env.${key}`,
        JSON.stringify(value),
      ]),
    ),
    server: {
      host: "127.0.0.1",
      hmr: false,
      proxy: Object.fromEntries(
        [
          "/api",
          "/metadata",
          "/jspsych-bundle",
          "/dynamicplugin/dist",
          previewPath,
        ].map((path) => [path, proxy]),
      ),
    },
  });
  try {
    await vite.listen(0);
    const origin = vite.resolvedUrls!.local[0];
    const url = new URL("e2e/harness/survey-designer.html", origin);
    url.searchParams.set("experimentId", experimentId);
    url.searchParams.set("trialId", String(trial.id));

    await page.route("**/survey-designer/save", async (route) => {
      await author.client.updateTrial(experimentId, trial.id, {
        columnMapping: route.request().postDataJSON(),
      });
      await route.fulfill({ json: { success: true } });
    });
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(url.href);

    for (const anchor of ["middle-right", "bottom-right"] as const) {
      const heightIsFixed = anchor === "bottom-right";
      await selectSurvey(page);
      await expect(
        page.getByRole("spinbutton", { name: "Width", exact: true }),
      ).toBeVisible();
      const before = await snapshot(page);
      await dragHandle(page, anchor, 65, heightIsFixed ? 55 : 0);
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBeGreaterThan(before.box.offsetW);
      if (heightIsFixed) {
        await expect
          .poll(async () => (await snapshot(page)).box.offsetH)
          .toBeGreaterThan(before.box.offsetH);
      }
      const resized = await snapshot(page);

      const buildResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/trials-preview/${experimentId}` &&
          response.request().method() === "POST",
      );
      await page.mouse.up();
      await page.getByRole("button", { name: "Run Demo", exact: true }).click();
      const build = await buildResponse;
      expect(build.ok()).toBe(true);

      const demo = page.frameLocator('iframe[title="Experiment Preview"]');
      const box = demo.locator("#jspsych-survey-surveyjs-container");
      await expect(box.locator(".sd-root-modern")).toBeVisible();
      const runtime = await box.evaluate((el: HTMLElement) => {
        const root = el.querySelector<HTMLElement>(".sd-root-modern")!;
        const host = el.querySelector<HTMLElement>(
          ".jspsych-survey-container",
        )!;
        return {
          box: { width: el.offsetWidth, height: el.offsetHeight },
          root: { width: root.offsetWidth, height: root.offsetHeight },
          fixedHeight: host.hasAttribute("data-expbuilder-survey-height"),
          viewport: { width: window.innerWidth, height: window.innerHeight },
          scale: el.getBoundingClientRect().width / el.offsetWidth,
        };
      });
      expect(runtime.box.width).toBe(resized.box.offsetW);
      expect(runtime.root.width).toBe(resized.box.offsetW);
      expect(runtime.fixedHeight).toBe(heightIsFixed);
      const { generatedCode } = build.request().postDataJSON();
      if (heightIsFixed) {
        expect(runtime.box.height).toBe(resized.box.offsetH);
        expect(runtime.root.height).toBe(resized.box.offsetH);
      } else {
        expect(generatedCode).not.toMatch(/\bsurvey_height\s*:\s*\d/);
      }
      await attachSurveyScreenshot(testInfo, page, `survey-demo-${anchor}`);
      await attachSurveyMetrics(testInfo, page, `survey-demo-${anchor}`, {
        designerBefore: { box: before.box, scale: before.scale },
        designerResized: { box: resized.box, scale: resized.scale },
        runtime,
      });
      await page
        .getByRole("button", { name: "Stop Demo", exact: true })
        .click();
    }
  } finally {
    await vite.close();
  }
});
