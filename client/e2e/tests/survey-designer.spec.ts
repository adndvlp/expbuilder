import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type Konva from "konva";

declare const window: Window & { Konva: typeof Konva };

async function handlePosition(page: Page, name: string) {
  const locate = () =>
    page.evaluate((anchorName) => {
      const stage = window.Konva.stages[0];
      const anchor = stage.findOne(`.${anchorName}`);
      const position = anchor?.getAbsolutePosition();
      if (!position || stage.getIntersection(position) !== anchor) return null;
      const bounds = stage.content.getBoundingClientRect();
      return {
        x: bounds.left + position.x * (bounds.width / stage.content.clientWidth),
        y: bounds.top + position.y * (bounds.height / stage.content.clientHeight),
      };
    }, name);
  await expect.poll(locate).not.toBeNull();
  return (await locate())!;
}

const surveyMetadata = JSON.parse(
  readFileSync(
    new URL(
      "../../../server/components-metadata/survey-component.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const dynamicMetadata = JSON.parse(
  readFileSync(
    new URL("../../../server/metadata/plugin-dynamic.json", import.meta.url),
    "utf8",
  ),
);

test("resizes and saves a survey, then starts Run Demo with the latest configuration", async ({
  page,
}) => {
  let generated = "";
  let holdSave: Promise<void> | undefined;
  let rejectSave = false;
  await page.route("**/api/list-files/*/survey-designer", (route) =>
    route.fulfill({ json: { files: [] } }),
  );
  await page.route("**/api/experiment/survey-designer", (route) =>
    route.fulfill({ json: { experiment: { name: "Survey designer" } } }),
  );
  await page.route("**/api/*-config/survey-designer", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/component-metadata/survey", (route) =>
    route.fulfill({ json: surveyMetadata }),
  );
  await page.route("**/api/metadata/plugin-dynamic.json", (route) =>
    route.fulfill({ json: dynamicMetadata }),
  );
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
  await page.setViewportSize({ width: 1440, height: 950 });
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
