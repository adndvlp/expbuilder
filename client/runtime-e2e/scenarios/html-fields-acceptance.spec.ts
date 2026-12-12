import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import Papa from "papaparse";
import type { ColumnMapping } from "../../src/pages/ExperimentBuilder/components/ConfigurationPanel/types";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { typed } from "../support/responsiveScene";
import { applyCode } from "../support/checkHtmlCodeEditor";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";
import { createSurveyDesignerHarness } from "../support/surveyDesignerHarness";
import { attachSurveyMetrics, attachSurveyScreenshot } from "../support/surveySizingEvidence";

const dateValue = "2024-02-29";
const submittedData = { date: dateValue, amount: -2.5 };
const trialName = "Authored HTML";
const authoredMarkup = `
<div>
  <label for="visit">Visit date</label>
  <input id="visit" name="date" type="date" data-expbuilder-response="1" required min="2024-02-01" max="2024-02-29">
  <label for="amount">Amount</label>
  <input id="amount" name="amount" type="number" data-expbuilder-response="1" required min="-5" max="5" step="any">
  <p>Chosen date: {date}</p>
</div>`.trim();

async function answer(surface: Page | FrameLocator, invalidValues = false) {
  const date = surface.getByLabel("Visit date", { exact: true });
  const amount = surface.getByRole("spinbutton", { name: "Amount" });
  const complete = surface.getByRole("button", { name: "Complete", exact: true });
  await expect(date).toBeVisible();
  await expect(date).toHaveAttribute("type", "date");
  await expect(date).toHaveAttribute("max", dateValue);
  if (invalidValues) {
    await complete.click();
    await expect(date).toBeFocused();
    await expect(date).toHaveAttribute("aria-invalid", "true");
    await date.fill("2024-03-01");
    await complete.click();
    await expect(date).toHaveAttribute("aria-invalid", "true");
  }
  await date.fill(dateValue);
  await expect(surface.getByText(`Chosen date: ${dateValue}`)).toBeVisible();
  if (invalidValues) {
    await amount.fill("-5.5");
    await complete.click();
    await expect(amount).toBeFocused();
    await expect(amount).toHaveAttribute("aria-invalid", "true");
  }
  await amount.fill("-2.5");
  await amount.press("Tab");
  await expect(complete).toBeFocused();
  await complete.press("Enter");
}

test("[RUNTIME-AUTHORED-HTML-FIELDS] authors Survey blocks, runs them in Demo, and verifies timezone, CSV and public-artifact parity", async ({ page, browser }, testInfo) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`authored-html-fields-${Date.now()}`);
  const trial = await author.createTrial(trialName);
  const { experimentId } = author;
  const vite = await createSurveyDesignerHarness(experimentId);
  try {
    await vite.listen(0);
    const url = new URL("e2e/harness/survey-designer.html", vite.resolvedUrls!.local[0]);
    url.searchParams.set("scenario", "html-fields");
    url.searchParams.set("experimentId", experimentId);
    url.searchParams.set("trialId", String(trial.id));
    await page.route("**/survey-designer/save", async (route) => {
      await author.configureDynamicTrial(trialName, route.request().postDataJSON() as ColumnMapping);
      await route.fulfill({ json: { success: true } });
    });
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(url.href);
    await page.locator('[data-scene-node-id="survey-1"]').click({ force: true });
    await page.getByRole("button", { name: "Design Survey" }).click();
    const editor = page.getByRole("region", { name: "Survey editor" });
    await editor.getByText("Response fields", { exact: true }).click();
    const openCanvas = editor.getByRole("button", { name: "Visual Editor" });
    const canvas = page.frameLocator("iframe.gjs-frame");
    const saveHtml = page.getByRole("button", { name: "Save HTML", exact: true });
    await openCanvas.click();
    await page.getByTitle("Open Blocks", { exact: true }).click();
    await page.getByTitle("Date (calendar)", { exact: true }).click();
    await page.getByTitle("Number", { exact: true }).click();
    await expect(canvas.locator('input[data-expbuilder-response][type="date"]')).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "Number" })).toBeVisible();
    await page.keyboard.press("Control+z");
    await expect(canvas.getByRole("spinbutton")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+z");
    await expect(canvas.getByRole("spinbutton")).toHaveCount(1);

    await page.getByRole("button", { name: "HTML/CSS", exact: true }).click();
    await applyCode(page, { html: authoredMarkup, css: "" });
    await saveHtml.click();
    await openCanvas.click();
    await expect(canvas.getByLabel("Visit date")).toHaveAttribute("required");
    await expect(canvas.getByRole("spinbutton", { name: "Amount" })).toHaveAttribute("min", "-5");
    await expect(canvas.locator("body")).not.toContainText(">");
    await attachSurveyScreenshot(testInfo, page, "survey-canvas-fields");
    await saveHtml.click();
    const preview = page.getByText("Live Preview", { exact: true }).locator("..");
    await expect(preview.getByLabel("Visit date", { exact: true })).toHaveAttribute("type", "date");
    await expect(preview.getByRole("spinbutton", { name: "Amount" })).toHaveAttribute("min", "-5");
    await attachSurveyScreenshot(testInfo, page, "survey-preview-fields");
    await page.getByRole("button", { name: "Save Survey" }).click();

    await page.getByRole("button", { name: "Run Demo", exact: true }).click();
    const demo = page.frameLocator('iframe[title="Experiment Preview"]');
    await expect(demo.getByLabel("Visit date")).toBeVisible();
    await attachSurveyScreenshot(testInfo, page, "survey-demo-fields");
    await answer(demo, true);
    await expect(demo.locator("#jspsych-data-display")).toContainText(dateValue);
    await expect(demo.locator("#jspsych-data-display")).toContainText('"amount": -2.5');
    const sessions = await page.request.get(`${runtimeApiBaseUrl}/api/session-results/${experimentId}`);
    expect((await sessions.json()).sessions).toEqual([]);
  } finally {
    await vite.close();
  }

  const artifact = await author.compileAndBuild();
  for (const [width, timezoneId] of [[1440, "Pacific/Kiritimati"], [900, "America/Los_Angeles"]] as const) {
    const context = await browser.newContext({ viewport: { width, height: 950 }, timezoneId });
    try {
      const local = await context.newPage();
      const runtime = new RuntimeObserver(local);
      await local.goto(artifact.experimentUrl);
      await expect(local.getByLabel("Visit date")).toBeVisible();
      await attachSurveyScreenshot(testInfo, local, `survey-local-${width}`);
      await answer(local);
      await expect(local.getByText("Experiment complete. Thank you!")).toBeVisible();
      const sessionId = await runtime.sessionId();
      const { session } = await loadPersistedSession(experimentId, sessionId);
      const responses = session.data.filter((row) => row.trial_name === trialName);
      expect(responses).toMatchObject([{ SurveyComponent_1_response: submittedData }]);
      const exported = await local.request.get(`${runtimeApiBaseUrl}/api/download-session/${sessionId}/${experimentId}`);
      expect(exported.ok()).toBe(true);
      const csv = Papa.parse<Record<string, string>>(await exported.text(), { header: true, skipEmptyLines: true });
      expect(csv.errors).toEqual([]);
      const rows = csv.data.filter((row) => row.trial_name === trialName);
      expect(rows).toHaveLength(1);
      expect(JSON.parse(rows[0].SurveyComponent_1_response)).toMatchObject(submittedData);
      await runtime.assertNoRuntimeFailures();
    } finally {
      await context.close();
    }
  }

  const { url, uploads, servedHashes } = await publishScenarioWithPersistence(
    page, author, artifact.experimentUrl, [], { mode: "f4-public" },
  );
  const runtime = new RuntimeObserver(page);
  await page.goto(url);
  await answer(page);
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const publicResponses = uploads.filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? [])
    .filter((event) => event.payload?.trial_name === trialName);
  expect(publicResponses).toMatchObject([{ payload: { SurveyComponent_1_response: submittedData } }]);
  expect(uploads.filter((upload) => upload.action === "completeSession")).toHaveLength(1);
  expect(servedHashes.map((entry) => entry.url)).toEqual(expect.arrayContaining([
    "https://unpkg.com/jspsych@8.2.2",
    "https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js",
  ]));
  await runtime.assertNoRuntimeFailures();
  await attachSurveyMetrics(testInfo, page, "verified-public-resources", servedHashes);
});

test("[RUNTIME-LOCALIZED-HTML-FIELDS] uses the active Survey translation and its limits", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`localized-html-fields-${Date.now()}`);
  const trial = await author.createTrial("Localized");
  await author.session.canvasDependencies().updateTrial(trial.id, {
    plugin: "plugin-survey",
    parameters: {},
    columnMapping: {
      survey_function: typed('(survey) => { survey.completeText = "Submit answers"; }'),
      survey_json: typed({
        locale: "es",
        elements: [{
          type: "html",
          name: "translated_html",
          html: {
            default: authoredMarkup,
            es: authoredMarkup.replace("Visit date", "Fecha de visita")
              .replace("Amount", "Cantidad").replace('max="5"', 'max="2"'),
          },
        }],
      }),
    },
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  await expect(page.getByLabel("Visit date", { exact: true })).toHaveCount(0);
  await page.getByLabel("Fecha de visita").fill(dateValue);
  const amount = page.getByRole("spinbutton", { name: "Cantidad" });
  await expect(amount).toHaveAttribute("max", "2");
  await amount.fill("3");
  const submit = page.getByRole("button", { name: "Submit answers" });
  await submit.click();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await amount.fill("2");
  await submit.click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const { session } = await loadPersistedSession(author.experimentId, await runtime.sessionId());
  expect(session.data.find((row) => row.trial_name === "Localized")?.response)
    .toMatchObject({ date: dateValue, amount: 2 });
  await runtime.assertNoRuntimeFailures();
});
