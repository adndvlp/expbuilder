import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

type SavedSlider = {
  component_id: string;
  [parameter: string]: unknown;
};
type Recorded = {
  saves: { response_components: { value: SavedSlider[] } }[];
  reopen(): void;
};

const metadata = new URL(
  "../../../server/components-metadata/slider-response-component.json",
  import.meta.url,
);

test.beforeEach(async ({ page }) => {
  const json = JSON.parse(await readFile(metadata, "utf8"));
  await page.route("**/api/component-metadata/slider-response", (route) =>
    route.fulfill({ json }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/e2e/harness/proportional-designer.html?slider");
});

function node(page: Page, id: string) {
  return page.locator(`[data-scene-node-id="${id}"]`);
}

function mode(page: Page) {
  return page.getByRole("switch", { name: "Likert Mode" });
}

async function readSavedSlider(page: Page, id: string) {
  await page.getByRole("button", { name: "Save Trial", exact: true }).click();
  return page.evaluate((id) => {
    const record = (window as unknown as { designerRecorded: Recorded })
      .designerRecorded;
    return record.saves
      .at(-1)!
      .response_components.value.find(
        (component) => component.component_id === id,
      );
  }, id);
}

test("offers the default scale, validates bounds and keeps the slider configuration after reopening", async ({
  page,
}) => {
  const slider = node(page, "default-slider");
  const marks = slider.locator("[data-likert-mark]");
  const selected = slider.locator("[data-likert-mark][data-selected]");
  await slider.click({ force: true });
  await expect(mode(page)).not.toBeChecked();
  await mode(page).check();
  await expect(marks).toHaveText(["1", "2", "3", "4", "5"]);
  await expect(selected).toHaveText("3");
  await expect(page.getByText("Step", { exact: true })).toHaveCount(0);

  const max = page
    .getByText("Max", { exact: true })
    .locator("..")
    .getByRole("spinbutton");
  await max.fill("2");
  await max.blur();
  await expect(page.getByRole("alert")).toHaveText(
    /Slider Start between 1 and 2/,
  );
  await max.fill("1");
  await max.blur();
  await expect(page.getByRole("alert")).toHaveText(/Min below Max/);
  await max.fill("5");
  await max.blur();
  await expect(page.getByRole("alert")).toHaveCount(0);

  for (const device of ["Mobile — 375 × 725", "Desktop — 2560 × 1450"]) {
    await page.getByTitle(device, { exact: true }).click();
    const bounds = await selected.boundingBox();
    const thumb = await slider.locator("[data-likert-thumb]").boundingBox();
    expect(
      Math.abs(bounds!.x + bounds!.width / 2 - thumb!.x - thumb!.width / 2),
    ).toBeLessThan(0.5);
  }

  await slider.getByRole("slider").press("ArrowRight");
  await expect(selected).toHaveText("4");
  expect(await readSavedSlider(page, "default-slider")).toMatchObject({
    likert_mode: { source: "typed", value: true },
    min: { source: "typed", value: 1 },
    max: { source: "typed", value: 5 },
    slider_start: { source: "typed", value: 3 },
  });
  await page.evaluate(() =>
    (
      window as unknown as { designerRecorded: Recorded }
    ).designerRecorded.reopen(),
  );
  await expect(selected).toHaveText("3");
  await slider.click({ force: true });
  await mode(page).uncheck();
  await expect(marks).toHaveCount(0);
  await expect(slider.getByRole("slider")).toHaveAttribute("step", "5");
  await expect(slider).toContainText("Low");
  await expect(slider).toContainText("High");
});

test("preserves a CSV range and reports the width needed for its numbered marks", async ({
  page,
}) => {
  const slider = node(page, "csv-slider");
  await slider.click({ force: true });
  await mode(page).check();
  const widthNotice = page.getByText(/Use a width of at least \d+ px/);
  await expect(widthNotice).toBeVisible();
  await expect(slider.locator("[data-likert-mark]")).toHaveText([
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
  ]);
  await expect(slider.locator("[data-likert-mark][data-selected]")).toHaveText(
    "4",
  );

  const bounds = (await slider.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width + 65,
    bounds.y + bounds.height / 2,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect(widthNotice).toHaveCount(0);
  expect((await slider.boundingBox())!.width).toBeGreaterThan(bounds.width);

  expect(await readSavedSlider(page, "csv-slider")).toMatchObject({
    min: { source: "typed", value: 1 },
    max: { source: "csv", value: "ceiling" },
    slider_start: { source: "typed", value: 4 },
  });
});
