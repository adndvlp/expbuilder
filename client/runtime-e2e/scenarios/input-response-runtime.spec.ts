import { expect, test } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

function input(name: string, y: number, config: Record<string, unknown> = {}) {
  return {
    type: "InputResponseComponent",
    component_id: name,
    name: typed(name),
    coordinates: { x: 0, y },
    autofocus: typed(false),
    width: 20,
    height: 3,
    ...config,
  };
}

test("[RUNTIME-INPUT-RESPONSE] stores date and number strings and validates before the participant advances", async ({ page }) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`date-number-${Date.now()}`);
  await author.createTrial("Fields");
  await author.configureDynamicTrial("Fields", {
    response_components: typed([
      input("visit", 70, {
        input_type: typed("date"),
        input_label: typed("Visit date"),
        input_min: typed("2024-02-01"),
        input_max: typed("2024-03-31"),
        allow_blanks: typed(false),
      }),
      input("score", 43, {
        input_type: typed("number"),
        input_label: typed("Score"),
        input_min: typed("0"),
        input_max: typed("10"),
        allow_blanks: typed(false),
      }),
      input("optional", 17, {
        input_type: typed("number"),
        input_label: typed("Optional score"),
        input_min: typed("0"),
      }),
      input("single_text", -6, {
        placeholder: typed("Standalone text"),
      }),
      input("cloze", -35, {
        text: typed("%alpha% and %beta%"),
        placeholder: typed("Cloze response"),
        allow_blanks: typed(false),
        check_answers: typed(true),
        case_sensitivity: typed(false),
      }),
      {
        type: "KeyboardResponseComponent",
        name: typed("keyboard"),
        choices: typed(["3", "5"]),
      },
      {
        type: "ButtonResponseComponent",
        name: typed("finish"),
        coordinates: { x: 0, y: -73 },
        choices: typed(["Continue"]),
        width: 20,
        height: 5,
      },
    ]),
    require_response_components: typed(["cloze"]),
    response_ends_trial: typed(true),
  });

  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(artifact.experimentUrl);

  const date = page.getByLabel("Visit date", { exact: true });
  const score = page.getByRole("spinbutton", { name: "Score", exact: true });
  const optional = page.getByRole("spinbutton", { name: "Optional score" });
  const cloze = page.getByPlaceholder("Cloze response");
  const standalone = page.getByPlaceholder("Standalone text");
  const finish = page.locator("canvas.dynamic-canvas-stage");
  await expect(finish).toBeVisible();
  const scene = (await finish.boundingBox())!;
  const advance = () => page.mouse.click(
    scene.x + scene.width / 2,
    scene.y + scene.height * 0.865,
  );

  await expect(date).toHaveAttribute("type", "date");
  await expect(score).toHaveAttribute("step", "any");
  await expect(cloze).toHaveCount(2);
  await advance();
  await expect(date).toBeFocused();
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await expect(optional).not.toHaveAttribute("aria-invalid");

  await date.fill("2024-04-01");
  await score.fill("0");
  await cloze.nth(0).fill("ALPHA");
  await cloze.nth(1).fill("wrong");
  await standalone.fill("Some Text");
  await advance();
  await expect(date).toBeFocused();
  await expect(cloze.nth(1)).toHaveAttribute("aria-invalid", "true");

  await date.fill("2024-02-29");
  await cloze.nth(1).fill("BETA");
  await optional.fill("-1");
  await advance();
  await expect(optional).toBeFocused();
  await expect(optional).toHaveAttribute("aria-invalid", "true");
  await expect(score).not.toHaveAttribute("aria-invalid");

  await optional.fill("");
  await score.fill("");
  await score.press("3");
  await score.press(".");
  await score.press("5");
  await expect(score).toHaveValue("3.5");
  await advance();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.waitForPersistence();

  const { session } = await loadPersistedSession(author.experimentId, await runtime.sessionId());
  const result = session.data.find((row) => String(row.builder_id) === String(author.id("Fields")));
  expect(result).toMatchObject({
    visit_response: ["2024-02-29"],
    score_response: ["3.5"],
    optional_response: [""],
    single_text_response: ["some text"],
    cloze_response: ["alpha", "beta"],
    finish_response: "Continue",
    keyboard_response: null,
    rt: expect.any(Number),
  });
  await runtime.assertNoRuntimeFailures();
});
