import { expect, type FrameLocator, type Page } from "@playwright/test";

function codeDialog(page: Page) {
  return page.getByRole("dialog", { name: "HTML and CSS code" });
}

async function typeCode(page: Page, language: "HTML" | "CSS", source: string) {
  const editor = codeDialog(page).getByRole("textbox", {
    name: new RegExp(`^${language}\\b`),
  });
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(source);
}

export async function checkComponentCodeEditor(
  page: Page,
  frame: FrameLocator,
) {
  const button = page.getByRole("button", { name: "HTML/CSS", exact: true });
  await button.click();
  const dialog = codeDialog(page);
  await dialog.getByRole("button", { name: "Insert snippet" }).click();
  await typeCode(page, "HTML", '<p class="pasted">Pasted snippet</p>');
  await typeCode(page, "CSS", "img:hover { opacity: .25 }");
  await dialog.getByRole("button", { name: "Apply to canvas" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "may affect the existing design",
  );
  await expect(dialog.locator(".view-lines").first()).toContainText(
    "Pasted snippet",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(frame.getByText("Pasted snippet")).toHaveCount(0);

  await button.click();
  await dialog.getByRole("button", { name: "Insert snippet" }).click();
  await typeCode(
    page,
    "HTML",
    '<style>.pasted { color: rgb(12, 34, 56) }</style><p class="pasted" style="padding:12px">Pasted snippet</p>',
  );
  await typeCode(page, "CSS", ".pasted { padding:3px; color:rgb(78, 90, 12) }");
  await dialog.getByRole("button", { name: "Apply to canvas" }).click();
  await expect(dialog).toHaveCount(0);
  const pasted = frame.getByText("Pasted snippet");
  await expect(pasted).toHaveCSS("color", "rgb(78, 90, 12)");
  await expect(pasted).toHaveCSS("padding-left", "12px");
  await expect(frame.getByAltText("Component illustration")).toHaveCSS(
    "outline-width",
    "3px",
  );

  await pasted.click();
  await frame.locator("body").press("ControlOrMeta+z");
  await expect(pasted).toHaveCount(0);
  await button.click();
  await expect(dialog.locator(".view-lines").last()).toContainText("outline");
  await expect(dialog.locator(".view-lines").last()).not.toContainText(".pasted");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await frame.locator("body").press("ControlOrMeta+Shift+z");
  await expect(pasted).toHaveCSS("color", "rgb(78, 90, 12)");
  await expect(pasted).toHaveCSS("padding-left", "12px");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save HTML", exact: true }).click();
}

export async function checkSurveyCodeEditor(page: Page, frame: FrameLocator) {
  const dialog = codeDialog(page);
  await page.getByRole("button", { name: "HTML/CSS", exact: true }).click();
  await expect(dialog.locator(".view-lines").first()).toContainText("Survey illustration");
  await typeCode(page, "CSS", "img { outline: 7px solid blue; opacity: .5 }");
  await expect(dialog.locator(".view-lines").last()).toContainText("7px");
  await dialog.getByRole("button", { name: "Apply to canvas" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(frame.getByAltText("Survey illustration")).toHaveCSS("opacity", "0.5");
}
