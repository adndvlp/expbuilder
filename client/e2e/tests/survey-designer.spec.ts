import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test, type Page } from "@playwright/test";
import type Konva from "konva";

declare const window: Window & { Konva: typeof Konva };

test("previews and reopens native date and number questions with their saved limits", async ({ page }) => {
  await mockSurveyDesigner(page);
  const saves: unknown[] = [];
  await page.route("**/survey-designer/save", async (route) => {
    saves.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  await page.goto("/e2e/harness/survey-designer.html");
  const canvas = page.locator("[data-scene-node-id='survey-1']");
  const design = page.getByRole("button", { name: "Design Survey" });
  const editor = page.getByRole("region", { name: "Survey editor" });
  const type = editor.getByRole("combobox", { name: "Question Type" });
  const live = page.getByText("Live Preview", { exact: true }).locator("..");
  await canvas.click({ force: true });
  await design.click();
  await editor.getByText("Your answer", { exact: true }).click();
  await type.selectOption({ label: "Date (calendar)" });
  await editor.getByLabel("Minimum").fill("2024-02-01");
  await editor.getByLabel("Maximum").fill("2024-02-29");
  await editor.getByRole("checkbox", { name: "Required question" }).check();
  await expect(live.locator('input[type="date"]')).toHaveAttribute("max", "2024-02-29");

  await editor.getByRole("button", { name: "Add Question" }).click();
  await editor.getByText("Question 2", { exact: true }).click();
  await type.selectOption({ label: "Number" });
  await editor.getByLabel("Minimum").fill("-6.5");
  await editor.getByLabel("Maximum").fill("4.25");
  await page.getByRole("button", { name: "Save Survey" }).click();
  await expect.poll(() => saves.at(-1)).toMatchObject({
    response_components: {
      value: [{
        survey_json: { value: { elements: [
          { inputType: "date", min: "2024-02-01", max: "2024-02-29", isRequired: true },
          { inputType: "number", min: -6.5, max: 4.25 },
        ] } },
      }],
    },
  });

  await design.click();
  await editor.getByText("Question 2", { exact: true }).click();
  await expect(type).toHaveValue("text:number");
  await expect(editor.getByLabel("Maximum")).toHaveValue("4.25");
  await expect(live.getByRole("spinbutton")).toHaveAttribute("min", "-6.5");
});

async function handlePosition(page: Page, name: string) {
  const locate = () =>
    page.evaluate((anchorName) => {
      const stage = window.Konva.stages[0];
      const anchor = stage.findOne(`.${anchorName}`);
      const position = anchor?.getAbsolutePosition();
      if (!position || stage.getIntersection(position) !== anchor) return null;
      const bounds = stage.content.getBoundingClientRect();
      return {
        x:
          bounds.left + position.x * (bounds.width / stage.content.clientWidth),
        y:
          bounds.top +
          position.y * (bounds.height / stage.content.clientHeight),
      };
    }, name);
  await expect.poll(locate).not.toBeNull();
  return (await locate())!;
}

test("resizes and saves a survey, then starts Run Demo with the latest configuration", async ({
  page,
}) => {
  let generated = "";
  let holdSave: Promise<void> | undefined;
  let rejectSave = false;
  await mockSurveyDesigner(page);
  await page.route("**/survey-designer/save", async (route) => {
    await holdSave;
    await route.fulfill({ status: rejectSave ? 500 : 200, json: {} });
  });
  await page.route("**/api/trials-preview/survey-designer", async (route) => {
    generated = route.request().postDataJSON().generatedCode;
    await route.fulfill({ json: {} });
  });
  await page.route("**/survey-designer/preview", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Preview built</p>" }),
  );
  await page.goto("/e2e/harness/survey-designer.html");

  const survey = page.locator(
    "[data-scene-node-id='survey-1'] #jspsych-survey-surveyjs-container",
  );
  await expect(survey).toBeVisible();
  await survey.click({ force: true });
  const width = page.getByRole("spinbutton", { name: "Width", exact: true });
  const height = page.getByRole("spinbutton", { name: "Height", exact: true });
  await expect(width).toHaveValue("");
  await expect(height).toHaveValue("");

  const before = (await survey.boundingBox())!;
  await page.mouse.move(before.x + before.width, before.y + before.height);
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width + 40,
    before.y + before.height + 65,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect.poll(() => width.inputValue().then(Number)).toBeGreaterThan(620);
  await expect
    .poll(() => height.inputValue().then(Number))
    .toBeGreaterThan(160);
  const resized = (await survey.boundingBox())!;
  expect(Math.abs(resized.x - before.x)).toBeLessThan(8);
  expect(Math.abs(resized.y - before.y)).toBeLessThan(8);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(width).toHaveValue("");
  await expect(height).toHaveValue("");
  await expect
    .poll(async () => (await survey.boundingBox())?.height)
    .toBeCloseTo(before.height);

  const bottom = await handlePosition(page, "bottom-center");
  await page.mouse.move(bottom.x, bottom.y);
  await page.mouse.down();
  await page.mouse.move(bottom.x, bottom.y + 50, { steps: 6 });
  expect(await page.evaluate(() => window.Konva.isTransforming())).toBe(true);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(width).toHaveValue("");
  await expect(height).toHaveValue("");
  await expect
    .poll(async () => (await survey.boundingBox())?.height)
    .toBeCloseTo(before.height);

  const right = await handlePosition(page, "middle-right");
  await page.mouse.move(right.x, right.y);
  await page.mouse.down();
  await page.mouse.move(right.x + 60, right.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => width.inputValue().then(Number)).toBeGreaterThan(620);
  await expect(height).toHaveValue("");

  await width.fill("100");
  await width.press("Enter");
  await expect(page.getByRole("alert")).toContainText("280 to 2560");
  await width.fill("760");
  await width.press("Enter");
  await height.fill("420");
  await height.press("Enter");
  await expect(survey).toHaveCSS("width", "760px");
  await expect(survey).toHaveCSS("height", "420px");
  await page.getByRole("button", { name: "Set Height to Auto" }).click();
  await expect(height).toHaveValue("");
  await expect(width).toHaveValue("760");

  await page.getByRole("button", { name: "Design Survey" }).click();
  await page.getByText("Theme Customization (optional)").click();
  const scale = page.getByRole("slider", { name: "Content Scale" });
  await expect(scale).toHaveValue("100");
  await scale.press("Home");
  for (let step = 0; step < 5; step++) await scale.press("ArrowRight");
  await expect(scale).toHaveAttribute("aria-valuetext", "85%");
  const fontSize = () =>
    page
      .locator(".sd-root-modern")
      .last()
      .evaluate((root) =>
        getComputedStyle(root).getPropertyValue("--sjs-font-size"),
      );
  await expect.poll(fontSize).toBe("13.6px");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(scale).toHaveValue("100");
  await scale.press("Home");
  await page.getByRole("button", { name: "Save Survey" }).click();

  rejectSave = true;
  await height.fill("520");
  await height.press("Enter");
  await page.getByRole("button", { name: "Run Demo" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Could not save the trial before Run Demo",
  );
  await expect(height).toHaveValue("520");
  expect(generated).toBe("");

  rejectSave = false;
  let releaseSave!: () => void;
  holdSave = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  await page.getByRole("button", { name: "Run Demo" }).click();
  try {
    await expect(
      page.getByRole("button", { name: "Preparing Demo…" }),
    ).toBeDisabled();
    expect(generated).toBe("");
  } finally {
    releaseSave();
  }
  await expect(
    page
      .frameLocator("iframe[title='Experiment Preview']")
      .getByText("Preview built"),
  ).toBeVisible();
  expect(generated.match(/\bsurvey_width:\s*(\d+)/)?.[1]).toBe("760");
  expect(generated.match(/\bsurvey_height:\s*(\d+)/)?.[1]).toBe("520");
  expect(generated.match(/"contentScale":\s*(\d+)/)?.[1]).toBe("80");

  await page.getByRole("button", { name: "Stop Demo" }).click();
  await page.getByRole("button", { name: "Save Trial" }).click();
  await page.getByRole("button", { name: "Open Visual Designer" }).click();
  await survey.click({ force: true });
  await expect(width).toHaveValue("760");
  await expect(height).toHaveValue("520");
});
