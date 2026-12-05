import { expect, test, type Page } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

async function authorSurvey(mode: "local" | "public", contentScale: number) {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-sizing-${mode}-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        min_width: typed("900px"),
        survey_width: typed(760),
        survey_height: typed(320),
        survey_json: typed({
          widthMode: "static",
          width: "1100px",
          contentScale,
          pages: [
            {
              elements: Array.from({ length: 6 }, (_, index) => ({
                type: "text",
                name: `first${index}`,
                title: `Note ${index + 1}`,
                placeholder: `Answer ${index + 1}`,
              })),
            },
            {
              elements: [
                {
                  type: "text",
                  name: "last",
                  title: "Last note",
                  placeholder: "Last answer",
                },
              ],
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });

  return { author, artifact: await author.compileAndBuild() };
}

async function completeSurvey(page: Page, url: string, themeLengths: string[]) {
  await page.setViewportSize({ width: 1280, height: 725 });
  await page.goto(url);

  const box = page.locator("#jspsych-survey-surveyjs-container");
  const form = box.locator(".sd-root-modern");
  await expect(form).toBeVisible();
  expect(
    await box.evaluate((element) => {
      const surveyBox = element as HTMLElement;
      return {
        width: surveyBox.offsetWidth,
        height: surveyBox.offsetHeight,
        hasHorizontalOverflow: surveyBox.scrollWidth > surveyBox.clientWidth,
        hasVerticalOverflow: surveyBox.scrollHeight > surveyBox.clientHeight,
      };
    }),
  ).toEqual({
    width: 760,
    height: 320,
    hasHorizontalOverflow: false,
    hasVerticalOverflow: true,
  });
  expect(
    await form.evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        style.getPropertyValue("--sjs-font-size"),
        style.getPropertyValue("--sjs-base-unit"),
      ];
    }),
  ).toEqual(themeLengths);

  await page.getByPlaceholder("Answer 1").fill("First response");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.scrollIntoViewIfNeeded();
  await expect
    .poll(() => box.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await next.click();
  const lastAnswer = page.getByPlaceholder("Last answer");
  await lastAnswer.fill("Last response");
  await lastAnswer.focus();
  const input = await lastAnswer.elementHandle();
  const initialVisibleWidth = await box.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  await page.setViewportSize({ width: 720, height: 800 });
  await expect
    .poll(() =>
      box.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeLessThan(initialVisibleWidth);
  await expect(lastAnswer).toBeFocused();
  await expect(lastAnswer).toHaveValue("Last response");
  expect(
    await lastAnswer.evaluate(
      (element, previous) => element === previous,
      input,
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
}

test("[RUNTIME-SURVEY-SIZING] sizes and scales a scrollable local survey and saves its response", async ({
  page,
}) => {
  const { author, artifact } = await authorSurvey("local", 85);
  const runtime = new RuntimeObserver(page);
  await completeSurvey(page, artifact.experimentUrl, ["13.6px", "6.8px"]);

  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const responses = session.data.filter(
    (row) => String(row.builder_id) === String(author.id("Survey")),
  );
  expect(responses).toHaveLength(1);
  expect(JSON.stringify(responses[0])).toContain('"first0":"First response"');
  expect(JSON.stringify(responses[0])).toContain('"last":"Last response"');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-PUBLIC] completes a resized survey from the public artifact", async ({
  page,
}) => {
  const { author, artifact } = await authorSurvey("public", 110);
  const { url, uploads } = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
  );
  const runtime = new RuntimeObserver(page);
  await completeSurvey(page, url, ["17.6px", "8.8px"]);
  await expect(
    page.locator(
      'link[href="https://unpkg.com/@jspsych/plugin-survey@4.0.0/css/survey.css"]',
    ),
  ).toHaveCount(1);

  const events = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? []);
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events[0].payload)).toContain(
    '"first0":"First response"',
  );
  expect(JSON.stringify(events[0].payload)).toContain('"last":"Last response"');
  expect(
    uploads.filter((upload) => upload.action === "completeSession"),
  ).toEqual([expect.objectContaining({ expectedEventCount: 1 })]);
  await runtime.assertNoRuntimeFailures();
});
