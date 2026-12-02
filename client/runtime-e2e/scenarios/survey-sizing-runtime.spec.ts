import { expect, test } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

test("[RUNTIME-SURVEY-SIZING] sizes and scales a scrollable survey and saves its response", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-sizing-${Date.now()}`);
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
          contentScale: 85,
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

  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 725 });
  await page.goto(artifact.experimentUrl);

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
  ).toEqual(["13.6px", "6.8px"]);

  await page.getByPlaceholder("Answer 1").fill("First response");
  await page.getByRole("button", { name: "Next", exact: true }).click();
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
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  expect(JSON.stringify(session.data)).toContain('"first0":"First response"');
  expect(JSON.stringify(session.data)).toContain('"last":"Last response"');
  await runtime.assertNoRuntimeFailures();
});
