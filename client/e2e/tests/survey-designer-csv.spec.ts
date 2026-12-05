import { expect, test } from "@playwright/test";
import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";

test("binds Survey images to CSV columns and previews the first row", async ({
  page,
}) => {
  let savedConfig: unknown;
  let demoCode = "";
  await mockSurveyDesigner(page);
  await page.route("**/survey-designer/save", (route) => {
    savedConfig = route.request().postDataJSON();
    return route.fulfill({ json: {} });
  });
  await page.route("**/survey-designer/img/*.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ1sAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.route("**/api/trials-preview/survey-designer", (route) => {
    demoCode = route.request().postDataJSON().generatedCode;
    return route.fulfill({ json: {} });
  });
  await page.route("**/survey-designer/preview", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Preview built</p>" }),
  );
  await page.goto("/e2e/harness/survey-designer.html?csv");

  const canvas = page.locator("[data-scene-node-id='survey-1']");
  const canvasStimulus = canvas.getByAltText("Stimulus image");
  await expect(canvasStimulus).toHaveAttribute("src", /\/img\/fixed\.png$/);
  await canvas.click({ force: true });
  const designSurvey = page.getByRole("button", { name: "Design Survey" });
  await designSurvey.click();
  const editor = page.getByRole("region", { name: "Survey editor" });
  const live = page.getByText("Live Preview", { exact: true }).locator("..");

  await editor.getByText("Stimulus", { exact: true }).click();
  const source = page.getByRole("combobox", {
    name: "Image/Video Source",
    exact: true,
  });
  const sourceColumn = page.getByRole("combobox", {
    name: "Image/Video Source CSV Column",
  });
  await source.selectOption("csv");
  await sourceColumn.selectOption("photo");
  await expect(live.getByAltText("Stimulus image")).toHaveAttribute(
    "src",
    /\/img\/face-a\.png$/,
  );

  await editor.getByText("Choose an image", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "Option 1 Image Source", exact: true })
    .selectOption("csv");
  await page
    .getByRole("combobox", { name: "Option 1 Image Source CSV Column" })
    .selectOption("left_photo");
  const rightColumn = page.getByRole("combobox", {
    name: "Option 2 Image Source CSV Column",
  });
  await expect(rightColumn).toHaveValue("old_photo");
  await expect(rightColumn).toHaveAttribute("aria-invalid", "true");
  await expect(
    rightColumn.getByRole("option", { name: "old_photo (unavailable)" }),
  ).toBeDisabled();
  await rightColumn.selectOption("right_photo");
  await expect(live.locator('img[src$="/img/face-b.png"]')).toBeVisible();
  await expect(live.locator('img[src$="/img/fixed.png"]')).toHaveCount(0);

  await page.getByRole("button", { name: "Save Survey" }).click();
  await expect(canvasStimulus).toHaveAttribute("src", /\/img\/face-a\.png$/);
  await expect(canvas.locator('img[src$="/img/face-b.png"]')).toBeVisible();
  await expect
    .poll(() => savedConfig)
    .toMatchObject({
      response_components: {
        value: [
          {
            survey_json: {
              value: {
                elements: [
                  { name: "answer" },
                  {
                    name: "stimulus",
                    imageLink: "img/fixed.png",
                    imageLinkColumn: "photo",
                  },
                  {
                    name: "choice",
                    choices: [
                      { value: "left-id", imageLinkColumn: "left_photo" },
                      { value: "right-id", imageLinkColumn: "right_photo" },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });

  await page.getByRole("button", { name: "Run Demo" }).click();
  await expect(
    page
      .frameLocator("iframe[title='Experiment Preview']")
      .getByText("Preview built"),
  ).toBeVisible();
  const demoImages = Array.from(
    demoCode.matchAll(/"name":"stimulus"[^}]*"imageLink":"([^"]*)"/g),
    ([, link]) => link,
  );
  expect(demoImages).toEqual(["img/face-a.png", "img/face-b.png"]);
  expect(demoCode).not.toContain("imageLinkColumn");
  await page.getByRole("button", { name: "Stop Demo" }).click();

  await designSurvey.click();
  await editor.getByText("Stimulus", { exact: true }).click();
  await expect(sourceColumn).toHaveValue("photo");
  await source.selectOption("file");
  await expect(
    page.getByRole("combobox", { name: "Image/Video Source File" }),
  ).toHaveValue("img/fixed.png");
  await expect(live.getByAltText("Stimulus image")).toHaveAttribute(
    "src",
    /\/img\/fixed\.png$/,
  );
});
