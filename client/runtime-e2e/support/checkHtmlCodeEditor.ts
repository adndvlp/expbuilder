import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { componentSnippet, surveyCode } from "../../e2e/fixtures/htmlImageDesigner";

export const htmlCodeViewports = [
  { width: 1440, height: 950 },
  { width: 900, height: 950 },
] as const;

function codeDialog(page: Page) {
  return page.getByRole("dialog", { name: "HTML and CSS code" });
}

function visualCodeButton(page: Page) {
  return page.getByRole("button", { name: "HTML/CSS", exact: true });
}

async function typeCode(page: Page, language: "HTML" | "CSS", source: string) {
  const editor = codeDialog(page).getByRole("textbox", {
    name: new RegExp(`^${language}\\b`),
  });
  // Monaco matches the browser user agent. Playwright's Desktop Chrome
  // profile can report Windows even when the runner is on macOS.
  const selectAll = await page.evaluate(() =>
    navigator.userAgent.includes("Macintosh") ? "Meta+a" : "Control+a",
  );
  await editor.press(selectAll);
  await editor.press("Backspace");
  if (source) await page.keyboard.insertText(source);
}

export async function applyCode(page: Page, source: { html: string; css: string }) {
  await typeCode(page, "HTML", source.html);
  await typeCode(page, "CSS", source.css);
  await codeDialog(page).getByRole("button", { name: "Apply to canvas" }).click();
}

export async function expectCardStyles(
  card: Locator,
  { padding, color }: { padding: string; color: string },
) {
  await expect(card).toHaveCSS("color", color);
  await expect(card).toHaveCSS("padding-left", padding);
  await expect(card).toHaveCSS("border-bottom-width", "3px");
  const wide = await card.evaluate(() => matchMedia("(min-width: 1000px)").matches);
  await expect(card).toHaveCSS("border-top-width", wide ? "5px" : "0px");
}

export async function expectCardHover(card: Locator) {
  await card.page().mouse.move(0, 0);
  await expect(card).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await card.hover({ timeout: 5000 });
  await expect(card).toHaveCSS("background-color", "rgb(214, 229, 247)");
}

export async function checkRejectedDrafts(page: Page, frame: FrameLocator) {
  const dialog = codeDialog(page);
  for (const { html, css, error, preserved } of [
    {
      html: '<p class="new-card">Conflicting snippet</p>',
      css: "img:hover { opacity: .25 }",
      error: "may affect the existing design",
      preserved: "Conflicting snippet",
    },
    {
      html: '<p id="component-image">Duplicate ID</p>',
      css: "",
      error: 'duplicate ID "component-image"',
      preserved: "Duplicate ID",
    },
    {
      html: "<p>Invalid stylesheet</p>",
      css: "p { opacity: invalid }",
      error: "invalid or unsupported value for opacity",
      preserved: "Invalid stylesheet",
    },
    {
      html: "<p>Draft with script</p><script></script>",
      css: "",
      error: "unsupported <script> element",
      preserved: "<script>",
    },
  ]) {
    await visualCodeButton(page).click();
    await dialog.getByRole("button", { name: "Insert snippet" }).click();
    await applyCode(page, { html, css });
    await expect(dialog.getByRole("alert")).toContainText(error);
    await expect(dialog.locator(".view-lines").first()).toContainText(preserved);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(frame.getByAltText("Component illustration")).toHaveCSS("outline-width", "3px");
    await expect(frame.locator("p")).toHaveText(["Original component label"]);
  }
}

export async function alignRight(page: Page, card: Locator) {
  await card.click();
  await page.locator('label[for^="text-align-right-"]').click({ timeout: 5000 });
  await expect(card).toHaveCSS("text-align", "right");
}

async function checkVisualChangeInCode(page: Page, card: Locator) {
  await alignRight(page, card);
  await visualCodeButton(page).click();
  await expect(codeDialog(page).locator(".view-lines").last()).toContainText(/text-align:\s*right/);
  await codeDialog(page).getByRole("button", { name: "Cancel" }).click();
}

export async function checkComponentCodeEditor(page: Page, frame: FrameLocator) {
  const dialog = codeDialog(page);
  await visualCodeButton(page).click();
  await dialog.getByRole("button", { name: "Insert snippet" }).click();
  await applyCode(page, componentSnippet);
  await expect(dialog).toHaveCount(0);
  const card = frame.getByText("Pasted snippet");
  await expectCardStyles(card, { color: "rgb(78, 90, 12)", padding: "12px" });
  await expectCardHover(card);
  await expect(frame.getByAltText("Component illustration")).toHaveCSS("outline-width", "3px");

  await card.click();
  await frame.locator("body").press("ControlOrMeta+z");
  await expect(card).toHaveCount(0);
  await visualCodeButton(page).click();
  await expect(dialog.locator(".view-lines").last()).not.toContainText("#pasted-card");
  await expect(dialog.locator(".view-lines").last()).not.toContainText(".shared-color");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await frame.locator("body").press("ControlOrMeta+Shift+z");
  await expectCardStyles(card, { color: "rgb(78, 90, 12)", padding: "12px" });
  await checkVisualChangeInCode(page, card);
}

export async function checkSurveyCodeEditor(page: Page, frame: FrameLocator) {
  const dialog = codeDialog(page);
  await visualCodeButton(page).click();
  await expect(dialog.locator(".view-lines").first()).toContainText("Survey illustration");
  await applyCode(page, surveyCode);
  await expect(dialog).toHaveCount(0);
  const card = frame.locator("#survey-card");
  await expectCardStyles(card, { color: "rgb(12, 34, 56)", padding: "8px" });
  await expectCardHover(card);
  await checkVisualChangeInCode(page, card);
}
