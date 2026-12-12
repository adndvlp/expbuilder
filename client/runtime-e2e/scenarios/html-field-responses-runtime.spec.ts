import { expect, test, type Page } from "@playwright/test";
import { compileButtonDesign } from "../../src/pages/ExperimentBuilder/utils/htmlBuilderFragment/buttonDesign";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

function field(name: string, label: string, type: "date" | "number", attributes = "") {
  return `<p><label for="${name}">${label}</label>
    <input id="${name}" name="${name}" type="${type}" data-expbuilder-response="1" ${attributes}></p>`;
}

async function configure(author: ScenarioAuthor, alias: string, plugin: string, columnMapping: Record<string, unknown>) {
  await author.createTrial(alias);
  const trial = await author.session.canvasDependencies().updateTrial(author.id(alias), {
    plugin, parameters: {}, columnMapping,
  });
  expect(trial).toBeTruthy();
}

async function start(author: ScenarioAuthor, page: Page) {
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  return runtime;
}

async function results(author: ScenarioAuthor, page: Page, runtime: RuntimeObserver) {
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(author.experimentId, await runtime.sessionId());
  await runtime.assertNoRuntimeFailures();
  return (alias: string) =>
    session.data.find((row) => String(row.builder_id) === String(author.id(alias)));
}

test("[RUNTIME-SURVEY-HTML-FIELDS] validates marked fields across pages and persists them in both Survey plugins", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-survey-fields-${Date.now()}`);
  const surveyParams = {
    survey_json: typed({
      pages: [{
        name: "first",
        elements: [{
          type: "html", name: "visitHtml",
          html: field("visit", "Visit date", "date", 'required min="2024-02-01" max="2024-02-29"'),
        }],
      }, {
        name: "second",
        elements: [
          {
            type: "html", name: "scoreHtml", visibleIf: "{visit} = '2024-02-29'",
            html: field("score", "Score", "number", 'required min="0" max="5" step="any"'),
          },
          { type: "html", name: "optionalHtml", html: field("optional", "Optional", "number") },
        ],
      }],
    }),
    survey_function: typed('(survey) => { survey.completeText = "Submit survey"; }'),
  };
  await configure(author, "Independent", "plugin-survey", surveyParams);
  await author.createTrial("Dynamic");
  await author.configureDynamicTrial("Dynamic", {
    response_components: typed([{
      type: "SurveyComponent", name: typed("survey"), coordinates: { x: 0, y: 0 },
      ...surveyParams,
      survey_json: typed({
        ...(surveyParams.survey_json.value as object),
        questionsOnPageMode: "questionPerPage",
      }),
    }]),
    response_ends_trial: typed(true),
  });
  const runtime = await start(author, page);
  for (const amount of ["3.5", "0"]) {
    const visit = page.getByLabel("Visit date");
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", { name: "Previous", exact: true });
    const score = page.getByRole("spinbutton", { name: "Score", exact: true });
    const submit = page.getByRole("button", { name: "Submit survey" });
    await next.click();
    await expect(visit).toBeFocused();
    await visit.fill("2024-02-29");
    await next.click();
    await expect(score).toBeVisible();
    if (amount === "0") {
      await next.click();
      await expect(score).toHaveAttribute("aria-invalid", "true");
    }
    await score.fill(amount);
    await previous.click();
    await expect(visit).toHaveValue("2024-02-29");
    await next.click();
    await expect(score).toHaveValue(amount);
    if (amount === "0") await next.click();
    await submit.click();
    await runtime.assertNoRuntimeFailures();
  }
  const result = await results(author, page, runtime);
  expect(result("Independent")?.response).toMatchObject({ visit: "2024-02-29", score: 3.5, optional: null });
  expect(result("Dynamic")?.survey_response).toMatchObject({ visit: "2024-02-29", score: 0, optional: null });
});

test("[RUNTIME-STANDALONE-HTML-FIELDS] keeps html-form response format and validates mixed button fields before registering the choice", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-form-and-button-${Date.now()}`);
  await configure(author, "Form", "plugin-survey-html-form", {
    html: typed(field("score", "Form score", "number", 'required min="-5" step="any"') +
      '<label>Legacy note <input name="note"></label>' + field("optional", "Optional", "date")),
    dataAsArray: typed(true),
    button_label: typed("Submit form"),
  });
  const design = compileButtonDesign(
    `<button>First</button><button>Second</button>${field("visit", "Button date", "date", 'required max="2024-02-29"')}`,
  )!;
  await configure(author, "Buttons", "plugin-html-button-response", {
    stimulus: typed("<p>Mixed button design</p>"),
    choices: typed(design.choices),
    button_html: { ...typed(design.template), buttonDesign: design.buttonDesign },
  });
  const runtime = await start(author, page);
  await page.getByRole("spinbutton", { name: "Form score" }).fill("-2.5");
  await page.getByLabel("Legacy note").fill("keep this");
  await page.getByRole("button", { name: "Submit form" }).click();

  const button = page.getByRole("button", { name: "Second", exact: true });
  const date = page.getByLabel("Button date");
  await button.click();
  await expect(date).toBeFocused();
  await expect(button).toBeEnabled();
  await date.fill("2024-02-29");
  await button.click();

  const result = await results(author, page, runtime);
  expect(result("Form")?.response).toEqual([
    { name: "score", value: -2.5 },
    { name: "note", value: "keep this" },
    { name: "optional", value: null },
  ]);
  expect(result("Form")).not.toHaveProperty("html_responses");
  expect(result("Buttons")).toMatchObject({ response: 1, html_responses: { visit: "2024-02-29" } });
});

test("[RUNTIME-HTML-FIELDS-POST] validates Shadow DOM fields and collects pending keyboard responses before lifecycle code and persistence", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-field-post-${Date.now()}`);
  await author.createTrial("Shadow");
  await author.configureDynamicTrial("Shadow", {
    components: typed([{
      type: "HtmlComponent", name: typed("shadow"), coordinates: { x: 0, y: 30 },
      stimulus: typed(field("visit", "Shadow date", "date", 'required min="2024-02-01"')),
    }]),
    response_components: typed([{
      type: "ButtonResponseComponent", name: typed("finish"), coordinates: { x: 0, y: -45 },
      choices: typed(["Advance"]), width: 20, height: 7,
    }]),
    response_ends_trial: typed(true),
  });
  await configure(author, "Keyboard", "plugin-html-keyboard-response", {
    stimulus: typed("<p>Press K to continue</p>" +
      field("score", "Post score", "number", 'required step="any" max="10"') +
      field("kept", "Keep score", "number", 'step="any"')),
    choices: typed(["k"]),
  });
  await author.session.canvasDependencies().updateTrial(author.id("Keyboard"), {
    customOnFinish: "data.seen_in_finish = data.html_responses.score;",
  });
  const runtime = await start(author, page);
  const visit = page.getByLabel("Shadow date");
  const canvas = page.locator("canvas.dynamic-canvas-stage");
  await expect(visit).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  const advance = () => page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.725);
  await advance();
  await expect(visit).toHaveAttribute("aria-invalid", "true");
  await visit.fill("2024-02-29");
  await advance();

  await page.getByRole("spinbutton", { name: "Keep score" }).fill("3.5");
  await page.getByText("Press K to continue").click();
  await page.keyboard.press("k");
  const post = page.getByRole("region", { name: "Additional responses" });
  await expect(post).toBeVisible();
  await expect(post.getByRole("spinbutton", { name: "Keep score" })).toHaveCount(0);
  await post.getByRole("spinbutton", { name: "Post score" }).fill("0");
  await post.getByRole("button", { name: "Continue" }).click();

  const result = await results(author, page, runtime);
  expect(result("Shadow")).toMatchObject({ finish_response: "Advance", html_responses: { visit: "2024-02-29" } });
  expect(result("Keyboard")).toMatchObject({
    response: "k", rt: expect.any(Number), html_response_rt: expect.any(Number),
    html_responses: { kept: 3.5, score: 0 }, seen_in_finish: 0,
  });
});

test("[RUNTIME-SURVEY-HTML-SCOPES] preserves repeated row answers and clears a hidden Survey field", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-survey-rows-${Date.now()}`);
  await configure(author, "Rows", "plugin-survey", {
    survey_json: typed({
      clearInvisibleValues: "onHiddenContainer",
      elements: [
        { type: "radiogroup", name: "gate", title: "Extra question", choices: ["Show", "Hide"], defaultValue: "Show" },
        { type: "html", name: "extra", visibleIf: "{gate} = 'Show'", html: field("extraScore", "Extra score", "number") },
        {
          type: "paneldynamic", name: "rows", panelCount: 2, allowAddPanel: false, allowRemovePanel: false,
          templateElements: [{
            type: "html", name: "rowHtml",
            html: field("rowScore", "Row score", "number", 'required step="any"') +
              field("rowDate", "Row date", "date"),
          }],
        },
      ],
    }),
  });
  const runtime = await start(author, page);
  const scores = page.getByRole("spinbutton", { name: "Row score" });
  await expect(scores).toHaveCount(2);
  await page.getByRole("spinbutton", { name: "Extra score" }).fill("7");
  await page.getByText("Hide", { exact: true }).click();
  await expect(page.getByRole("spinbutton", { name: "Extra score" })).toHaveCount(0);
  await scores.nth(0).fill("1.5");
  await scores.nth(1).fill("0");
  expect(await scores.nth(0).getAttribute("id")).not.toEqual(await scores.nth(1).getAttribute("id"));
  await page.getByLabel("Row date").nth(1).fill("2024-02-29");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  const result = await results(author, page, runtime);
  expect(result("Rows")?.response).toMatchObject({
    gate: "Hide",
    rows: [{ rowScore: 1.5, rowDate: null }, { rowScore: 0, rowDate: "2024-02-29" }],
  });
  expect(result("Rows")?.response).not.toHaveProperty("extraScore");
});

test("[RUNTIME-HTML-FIELDS-TIMED] collects only active or explicitly deferred fields after a timed trial", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-timed-fields-${Date.now()}`);
  await configure(author, "Timed", "plugin-html-keyboard-response", {
    stimulus: typed(
      '<p>Timed screen</p><div hidden>' +
      field("omitted", "Inactive date", "date", "required") +
      field("deferred", "Deferred score", "number", 'required data-expbuilder-deferred="1" step="any"') +
      "</div>" + field("active", "Active date", "date", 'required value="2024-02-29"'),
    ),
    choices: typed("NO_KEYS"),
    trial_duration: typed(90),
  });
  await author.createTrial("Timed dynamic");
  await author.configureDynamicTrial("Timed dynamic", {
    components: typed([{
      type: "HtmlComponent", name: typed("html"), coordinates: { x: 0, y: 0 },
      stimulus: typed(field("prefilled", "Prefilled score", "number", 'value="-3"')),
    }]),
    trial_duration: typed(150),
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  const post = page.getByRole("region", { name: "Additional responses" });
  await expect(post).toBeVisible();
  await expect(post.getByLabel("Inactive date")).toHaveCount(0);
  await expect(post.getByLabel("Active date")).toHaveCount(0);
  await post.getByRole("spinbutton", { name: "Deferred score" }).fill("4.25");
  await post.getByRole("button", { name: "Continue" }).click();
  const result = await results(author, page, runtime);
  expect(result("Timed")).toMatchObject({
    response: null, rt: null, html_response_rt: expect.any(Number),
    html_responses: { active: "2024-02-29", deferred: 4.25 },
  });
  expect(result("Timed")?.html_responses).not.toHaveProperty("omitted");
  expect(result("Timed dynamic")?.html_responses).toEqual({ prefilled: -3 });

  const { url, uploads } = await publishScenarioWithPersistence(page, author, artifact.experimentUrl);
  await page.goto(url);
  await post.getByRole("spinbutton", { name: "Deferred score" }).fill("0");
  await post.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const events = uploads.filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? []);
  expect(events.filter((event) => event.payload?.trial_name === "Timed")).toEqual([
    expect.objectContaining({
      payload: expect.objectContaining({
        response: null, rt: null, html_responses: { active: "2024-02-29", deferred: 0 },
      }),
    }),
  ]);
  expect(events.filter((event) => event.payload?.trial_name === "Timed dynamic")).toEqual([
    expect.objectContaining({ payload: expect.objectContaining({ html_responses: { prefilled: -3 } }) }),
  ]);
  expect(uploads.filter((upload) => upload.action === "completeSession")).toHaveLength(1);
  await runtime.assertNoRuntimeFailures();
});
