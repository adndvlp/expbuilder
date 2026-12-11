import { expect, test, type FrameLocator, type Page, type TestInfo } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { browserTestEnv } from "../../e2e/harness/browserTestEnv";
import { defaultIllustration } from "../../e2e/fixtures/htmlImageDesigner";
import type { ColumnMapping } from "../../src/pages/ExperimentBuilder/components/ConfigurationPanel/types";
import { readHtmlBuilderFragment } from "../../src/pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import {
  alignRight,
  checkComponentCodeEditor,
  checkRejectedDrafts,
  checkSurveyCodeEditor,
  expectCardHover,
  expectCardStyles,
  htmlCodeViewports,
} from "../support/checkHtmlCodeEditor";
import { createImageExperiment, expectImage, firstPath, secondPath } from "../support/htmlImageRuntime";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { attachSurveyMetrics, attachSurveyScreenshot } from "../support/surveySizingEvidence";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";
import { RuntimeObserver } from "../runtime/RuntimeObserver";

const trialName = "Edited HTML";
const answer = "Ada Lovelace";
const submittedAnswer = expect.objectContaining({
  SurveyComponent_1_response: expect.objectContaining({ answer }),
});
const componentStyles = { color: "rgb(78, 90, 12)", padding: "12px" };
const surveyStyles = { color: "rgb(12, 34, 56)", padding: "8px" };

async function assertSurveyStyles(surface: Page | FrameLocator, wide: boolean) {
  const card = surface.locator("#survey-card");
  await expectCardStyles(card, surveyStyles);
  await expectCardHover(card);
  await expect(card).toHaveCSS("text-align", "right");
  await expectImage(surface, "Survey illustration", wide ? secondPath : firstPath);
  await expect(surface.locator("#picture-background")).toHaveCSS("background-image", /\/img\/face-a\.png/);
  await expect(surface.getByText("Neighboring question")).toHaveCSS("color", "rgb(78, 90, 12)");
  await expect(surface.getByText("Outside the edited fragment")).not.toHaveCSS("color", "rgb(201, 7, 55)");
}

async function completeRuntime(
  surface: Page | FrameLocator,
  page: Page,
  testInfo: TestInfo,
  name: string,
  width: number,
) {
  const card = surface.locator("#pasted-card");
  await expect.poll(() => card.evaluate(() => innerWidth)).toBe(width);
  await expectCardStyles(card, componentStyles);
  await expectCardHover(card);
  await expect(card).toHaveCSS("text-align", "right");
  await expectImage(surface, "Component illustration", firstPath);
  await assertSurveyStyles(surface, width > 1000);
  const complete = surface.getByRole("button", { name: /^(Complete|Completar)$/ });
  await expect(surface.getByRole("button", { name: "Illustration label" })).toHaveCSS("outline-width", "13px");
  await expect(complete).not.toHaveCSS("outline-color", "rgb(201, 7, 55)");
  const response = surface.getByRole("textbox", { name: /Name for the card/ });
  await response.fill(answer);
  await response.press("Tab");
  await expect(surface.locator("#survey-card")).toHaveText(`Survey echo: ${answer}`);
  await attachSurveyMetrics(testInfo, page, name, {
    component: await card.evaluate(measureCard),
    survey: await surface.locator("#survey-card").evaluate(measureCard),
  });
  await attachSurveyScreenshot(testInfo, page, name);
  await complete.click();
}

function measureCard(element: Element) {
  const { color, paddingLeft, textAlign, borderTopWidth, borderBottomWidth } =
    getComputedStyle(element);
  return { width: innerWidth, color, paddingLeft, textAlign, borderTopWidth, borderBottomWidth };
}

function savedComponentHtml(mapping: ColumnMapping | undefined): string | undefined {
  const entries = mapping?.components?.value;
  return Array.isArray(entries) ? entries[0]?.stimulus?.value : undefined;
}

function savedIllustration(mapping: ColumnMapping | undefined) {
  const entries = mapping?.response_components?.value;
  return Array.isArray(entries)
    ? entries[0]?.survey_json?.value?.elements?.[0]?.html
    : undefined;
}

function expectSavedSources(mapping: ColumnMapping | undefined) {
  const componentSource = readHtmlBuilderFragment(savedComponentHtml(mapping) ?? "");
  const editedIllustration = savedIllustration(mapping);
  const surveySource = readHtmlBuilderFragment(editedIllustration?.es ?? "");
  expect(editedIllustration?.default).toBe(defaultIllustration);
  expect(componentSource?.html).toContain('src="face-a.png"');
  expect(componentSource?.html).toContain('id="pasted-card"');
  expect(componentSource?.css).toMatch(/text-align:\s*right/);
  expect(surveySource?.html).toContain('srcset="face%20%232.png 1x"');
  expect(surveySource?.html).toContain('src="face-a.png"');
  expect(surveySource?.html).toContain("{answer}");
  expect(surveySource?.css).toContain("face-a.png");
  expect(surveySource?.css).toMatch(/text-align:\s*right/);
  expect(JSON.stringify(mapping)).not.toContain(runtimeApiBaseUrl);
}

test("[RUNTIME-HTML-IMAGE-EDITOR] runs code edited and saved in both HTML editors through demo, local and simulated public artifacts", async ({ page, context }, testInfo) => {
  const { author, files } = await createImageExperiment();
  const { experimentId } = author;
  const trial = await author.createTrial(trialName);
  const previewPath = `/${experimentId}/preview`;
  const proxy = { target: runtimeApiBaseUrl, changeOrigin: true, headers: { origin: runtimeApiBaseUrl } };
  const vite = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    envFile: false,
    define: Object.fromEntries(Object.entries(browserTestEnv(runtimeApiBaseUrl)).map(
      ([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)],
    )),
    server: {
      host: "127.0.0.1",
      hmr: false,
      proxy: Object.fromEntries([
        "/api", "/metadata", "/jspsych-bundle", "/dynamicplugin/dist",
        `/${experimentId}/img`, previewPath,
      ].map((path) => [path, proxy])),
    },
  });

  try {
    await vite.listen(0);
    const url = new URL("e2e/harness/survey-designer.html", vite.resolvedUrls!.local[0]);
    url.searchParams.set("scenario", "html-images");
    url.searchParams.set("experimentId", experimentId);
    url.searchParams.set("trialId", String(trial.id));
    const writes: ColumnMapping[] = [];
    await page.route("**/survey-designer/save", async (route) => {
      const mapping = route.request().postDataJSON() as ColumnMapping;
      await author.configureDynamicTrial(trialName, mapping);
      writes.push(mapping);
      await route.fulfill({ json: { success: true } });
    });

    await page.setViewportSize(htmlCodeViewports[0]);
    await page.goto(url.href);
    await expectImage(page, "Component illustration", firstPath);
    await page.locator('[data-scene-node-id="html-1"]').click({ force: true });
    const editComponent = page.getByRole("button", { name: "Edit", exact: true });
    const saveHtml = page.getByRole("button", { name: "Save HTML", exact: true });
    await editComponent.click();
    const frame = page.frameLocator("iframe.gjs-frame");
    await expectImage(frame, "Component illustration", firstPath);
    await page.clock.install();
    await checkRejectedDrafts(page, frame);
    await saveHtml.click();
    await page.clock.runFor(1200);
    expect(writes).toHaveLength(0);

    await editComponent.click();
    await alignRight(page, frame.locator("#existing-label"));
    await saveHtml.click();
    await expect.poll(() => savedComponentHtml(writes.at(-1))).toMatch(/text-align:\s*right/);
    expect(readHtmlBuilderFragment(savedComponentHtml(writes.at(-1))!)).toBeUndefined();
    await editComponent.click();
    await checkComponentCodeEditor(page, frame);
    await expect.poll(() => {
      const html = savedComponentHtml(writes.at(-1)) ?? "";
      return readHtmlBuilderFragment(html)?.css;
    }).toMatch(/\.shared-color\s*\{[^}]*text-align:\s*right/);
    await saveHtml.click();
    await expectCardStyles(page.locator("#pasted-card"), componentStyles);
    await editComponent.click();
    await page.setViewportSize(htmlCodeViewports[1]);
    await expectCardStyles(frame.locator("#pasted-card"), componentStyles);
    await expect(frame.locator("#pasted-card")).toHaveCSS("border-top-width", "0px");
    await expectCardHover(frame.locator("#pasted-card"));
    await saveHtml.click();
    await page.setViewportSize(htmlCodeViewports[0]);

    await page.locator('[data-scene-node-id="survey-1"]').click({ force: true });
    await page.getByRole("button", { name: "Design Survey" }).click();
    const editor = page.getByRole("region", { name: "Survey editor" });
    const preview = page.getByText("Live Preview", { exact: true }).locator("..");
    await expectImage(preview, "Survey illustration", firstPath);
    await editor.getByText("Illustration", { exact: true }).click();
    await expect(editor.getByLabel("HTML language")).toHaveValue("es");
    const openCanvas = editor.getByRole("button", { name: "Visual Editor" });
    await openCanvas.click();
    await checkSurveyCodeEditor(page, frame);
    await expectImage(frame, "Survey illustration", secondPath);
    await expect(frame.locator("#picture-background")).toHaveCSS("background-image", /\/img\/face-a\.png/);
    await saveHtml.click();
    await expectCardStyles(preview.locator("#survey-card"), surveyStyles);
    await expectImage(preview, "Survey illustration", secondPath);
    await openCanvas.click();
    await page.setViewportSize(htmlCodeViewports[1]);
    await expectCardStyles(frame.locator("#survey-card"), surveyStyles);
    await expectCardHover(frame.locator("#survey-card"));
    await expectImage(frame, "Survey illustration", firstPath);
    await saveHtml.click();
    await page.getByRole("button", { name: "Save Survey" }).click();

    await expect.poll(() => savedIllustration(writes.at(-1))?.es).toContain("survey-card");
    expectSavedSources((await author.client.getTrial(experimentId, trial.id)).columnMapping);

    for (const viewport of htmlCodeViewports) {
      await page.setViewportSize(viewport);
      await page.getByTitle("Custom size").click();
      await page.getByPlaceholder("W", { exact: true }).fill(String(viewport.width));
      await page.getByPlaceholder("H", { exact: true }).fill(String(viewport.height));
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      const response = page.waitForResponse((res) => res.url().endsWith(`/api/trials-preview/${experimentId}`) && res.request().method() === "POST");
      await page.getByRole("button", { name: "Run Demo", exact: true }).click();
      expect((await response).ok()).toBe(true);
      const demo = page.frameLocator('iframe[title="Experiment Preview"]');
      await completeRuntime(demo, page, testInfo, `demo-${viewport.width}`, viewport.width);
      await expect(demo.locator("#jspsych-data-display")).toContainText(answer);
      await page.getByRole("button", { name: "Stop Demo", exact: true }).click();
    }

    const artifact = await author.compileAndBuild(files);
    const runtimePage = await context.newPage();
    const runtime = new RuntimeObserver(runtimePage);
    await runtimePage.setViewportSize(htmlCodeViewports[0]);
    await runtimePage.goto(artifact.experimentUrl);
    await completeRuntime(runtimePage, runtimePage, testInfo, "local-1440", 1440);
    await expect(runtimePage.getByText("Experiment complete. Thank you!")).toBeVisible();
    const { session } = await loadPersistedSession(experimentId, await runtime.sessionId());
    expect(session.data).toEqual(expect.arrayContaining([submittedAnswer]));

    const { url: publicUrl, uploads } = await publishScenarioWithPersistence(
      runtimePage, author, artifact.experimentUrl, files,
    );
    await runtimePage.setViewportSize(htmlCodeViewports[1]);
    await runtimePage.goto(publicUrl);
    await completeRuntime(runtimePage, runtimePage, testInfo, "public-900", 900);
    await expect(runtimePage.getByText("Experiment complete. Thank you!")).toBeVisible();
    const events = uploads
      .filter((upload) => upload.action === "appendEvents")
      .flatMap((upload) => upload.data.events ?? []);
    expect(events.map((event) => event.payload)).toEqual(
      expect.arrayContaining([submittedAnswer]),
    );
    expect(uploads.filter((upload) => upload.action === "completeSession")).toEqual([
      expect.objectContaining({ expectedEventCount: events.length }),
    ]);
    await runtime.assertNoRuntimeFailures();
  } finally {
    await vite.close();
  }
});
