import { expect, test } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

const html = (key: string, label: string, type = "number") =>
  `<label for="${key}">${label}</label><input id="${key}" name="${key}" type="${type}" data-expbuilder-response="1" required step="any" style="width:30%">`;

test("[RUNTIME-HTML-FIELDS-LOOP] only captures the effective CSV or override fragment on each iteration", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-fields-loop-${Date.now()}`);
  await author.createTrial("Selector");
  await author.createTrial("Fields");
  await author.createLoop("Rows", ["Selector", "Fields"]);
  await author.configureButtonTrial("Selector", {}, ["Use CSV", "Use replacement"]);
  await author.session.canvasDependencies().updateTrial(author.id("Fields"), {
    plugin: "plugin-html-button-response", parameters: {},
    columnMapping: { stimulus: { source: "csv", value: "html" }, choices: typed(["Save answer"]) },
  });
  await author.client.updateLoop(author.experimentId, author.id("Rows"), {
    csvJson: [{ html: html("visit", "First date", "date") }, { html: html("inactive", "Inactive score") }],
    csvColumns: ["html"],
  });
  await author.configureParamsOverride("Fields", [{
    id: 33,
    rules: [{ trialAlias: "Selector", column: "response", op: "==", value: "1" }],
    paramsToOverride: { stimulus: { source: "typed", value: html("amount", "Replacement score") } },
  }]);

  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  await page.getByRole("button", { name: "Use CSV" }).click();
  await page.getByLabel("First date").fill("2024-02-29");
  await page.getByRole("button", { name: "Save answer" }).click();
  await page.getByRole("button", { name: "Use replacement" }).click();
  await expect(page.getByRole("spinbutton", { name: "Inactive score" })).toHaveCount(0);
  await page.getByRole("spinbutton", { name: "Replacement score" }).fill("-0.5");
  await page.getByRole("button", { name: "Save answer" }).click();

  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(author.experimentId, await runtime.sessionId());
  const answers = session.data.filter((row) => String(row.builder_id) === String(author.id("Fields")));
  expect(answers.map((row) => row.html_responses)).toEqual([
    { visit: "2024-02-29" }, { amount: -0.5 },
  ]);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-HTML-FIELDS-PAGES-CLOZE] restores marked fields on page changes and preserves the legacy cloze answer array", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-fields-pages-${Date.now()}`);
  await author.createTrial("Pages");
  await author.session.canvasDependencies().updateTrial(author.id("Pages"), {
    plugin: "plugin-instructions", parameters: {},
    columnMapping: {
      pages: typed([html("visit", "Visit", "date"), html("second", "Second score")]),
      show_clickable_nav: typed(true), allow_keys: typed(false),
    },
  });
  await author.createTrial("Cloze");
  await author.session.canvasDependencies().updateTrial(author.id("Cloze"), {
    plugin: "plugin-cloze", parameters: {},
    columnMapping: {
      text: typed("<p>Legacy slot %apple%</p>" + html("clozeNumber", "Cloze number")),
      button_text: typed("Submit cloze"), check_answers: typed(true),
      allow_blanks: typed(false),
    },
  });
  await author.createTrial("Dynamic cloze");
  await author.configureDynamicTrial("Dynamic cloze", {
    response_components: typed([
      {
        type: "InputResponseComponent", name: typed("cloze"), coordinates: { x: 0, y: 30 },
        text: typed("%alpha%" + html("from_cloze", "Deferred cloze number")),
        placeholder: typed("Legacy cloze answer"), check_answers: typed(true),
        allow_blanks: typed(false),
      },
      {
        type: "ButtonResponseComponent", name: typed("finish"), coordinates: { x: 0, y: -45 },
        choices: typed(["Advance"]), width: 20, height: 7,
      },
    ]),
    require_response_components: typed(["cloze"]),
    response_ends_trial: typed(true),
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);

  const next = page.getByRole("button", { name: /Next/ });
  await next.click();
  await expect(page.getByLabel("Visit")).toBeFocused();
  await page.getByLabel("Visit").fill("2024-02-29");
  await next.click();
  await page.getByRole("spinbutton", { name: "Second score" }).fill("3.5");
  await page.getByRole("button", { name: /Previous/ }).click();
  await expect(page.getByLabel("Visit")).toHaveValue("2024-02-29");
  await next.click();
  await expect(page.getByRole("spinbutton", { name: "Second score" })).toHaveValue("3.5");
  await next.click();

  await expect(page.locator(".cloze input[type='text']")).toHaveCount(1);
  await page.locator(".cloze input[type='text']").fill("apple");
  await page.getByRole("spinbutton", { name: "Cloze number" }).fill("2");
  await page.getByRole("button", { name: "Submit cloze" }).click();
  await expect(page.getByRole("spinbutton", { name: "Deferred cloze number" })).toHaveCount(0);
  const blank = page.getByPlaceholder("Legacy cloze answer");
  await expect(blank).toHaveCount(1);
  await blank.fill("alpha");
  const canvas = page.locator("canvas.dynamic-canvas-stage");
  await expect(canvas).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.725);
  const deferred = page.getByRole("region", { name: "Additional responses" });
  await deferred.getByRole("spinbutton", { name: "Deferred cloze number" }).fill("0");
  await deferred.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(author.experimentId, await runtime.sessionId());
  const forTrial = (alias: string) => session.data.find((row) =>
    String(row.builder_id) === String(author.id(alias)),
  );
  expect(forTrial("Pages")?.html_responses).toEqual({ visit: "2024-02-29", second: 3.5 });
  expect(forTrial("Cloze")).toMatchObject({ response: ["apple"], html_responses: { clozeNumber: 2 } });
  expect(forTrial("Dynamic cloze")).toMatchObject({
    cloze_response: ["alpha"], html_responses: { from_cloze: 0 },
  });
  await runtime.assertNoRuntimeFailures();
});
