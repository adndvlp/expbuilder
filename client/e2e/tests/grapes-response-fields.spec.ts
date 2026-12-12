import { expect, test, type Page } from "@playwright/test";

const number = '<div class="expbuilder-response-field"><label for="amount">Amount</label> <input type="number" id="amount" name="amount" data-expbuilder-response="1" min="0" required step="any"></div>';
const date = '<div><label for="visit">Visit date</label> <input type="date" id="visit" name="visit" data-expbuilder-response="1" max="2024-02-29"></div>';

async function replaceHtml(page: Page, html: string) {
  const editor = page.getByRole("dialog", { name: "HTML and CSS code" });
  const field = editor.getByRole("textbox", { name: /^HTML\b/ });
  const selection = await page.evaluate(() =>
    navigator.userAgent.includes("Macintosh") ? "Meta+a" : "Control+a",
  );
  await field.press(selection);
  await page.keyboard.insertText(html);
  await editor.getByRole("button", { name: "Apply to canvas" }).click();
}

test("adds date and number blocks with distinct names and native attributes", async ({ page }) => {
  await page.goto("/e2e/harness/grapes-response.html");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator('[title="Open Blocks"]').click();
  const canvas = page.frameLocator("iframe.gjs-frame");
  for (const name of ["Date (calendar)", "Date (calendar)", "Number"]) {
    await page.getByTitle(name, { exact: true }).click();
  }
  await expect(canvas.locator('input[name="date"]')).toHaveAttribute("type", "date");
  await expect(canvas.locator('input[name="date_2"]')).toHaveAttribute("id", "response-date_2");
  await expect(canvas.locator('label[for="response-date_2"]')).toHaveText("Date (calendar)");
  await expect(canvas.locator('input[name="number"]')).toHaveAttribute("step", "any");
  await page.keyboard.press("Control+z");
  await expect(canvas.locator('input[name="number"]')).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(canvas.locator('input[name="number"]')).toHaveAttribute("step", "any");
});

test("edits, duplicates and reopens marked response fields in the HTML editor", async ({ page }) => {
  await page.goto("/e2e/harness/grapes-response.html");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const canvas = page.frameLocator("iframe.gjs-frame");
  const code = page.getByRole("button", { name: "HTML/CSS", exact: true });
  await code.click();
  await replaceHtml(page, number + number.replaceAll('id="amount"', 'id="other"').replaceAll('for="amount"', 'for="other"'));
  await expect(page.getByText(/Duplicate response name/)).toBeVisible();
  await replaceHtml(page, number + date + '<input type="number" name="ordinary">');
  await expect(canvas.locator('input[name="ordinary"]')).not.toHaveAttribute("data-expbuilder-response");

  await canvas.locator('input[name="amount"]').click();
  await page.locator('[title="Settings"]').click();
  const label = page.getByRole("textbox", { name: "Field label" });
  await expect(label).toHaveValue("Amount");
  await label.fill("Total");
  await label.press("Tab");
  await expect(canvas.getByText("Total", { exact: true })).toBeVisible();
  await canvas.locator('input[name="amount"]').click();
  await page.locator(".gjs-toolbar .gjs-toolbar-item:nth-last-child(2)").click();
  const names = canvas.locator('input[data-expbuilder-response="1"]');
  await expect(names).toHaveCount(3);
  const duplicate = canvas.locator('input[name="amount_2"]');
  await expect(duplicate).toHaveAttribute("id", "response-amount_2");
  await expect(canvas.locator('label[for="response-amount_2"]')).toHaveText("Total");

  await canvas.locator('input[name="ordinary"]').click();
  await page.getByText("Capture Answer", { exact: true }).click();
  await expect(canvas.locator('input[name="ordinary"]')).toHaveAttribute("data-expbuilder-response", "1");

  await page.getByRole("button", { name: "Save HTML", exact: true }).click();
  await expect(page.getByTestId("saved-mapping")).toContainText("data-expbuilder-html");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(canvas.locator('input[name="amount_2"]')).toHaveAttribute("min", "0");
  await expect(canvas.locator('input[name="visit"]')).toHaveAttribute("max", "2024-02-29");
});

test("persists a mixed button design as one mapping update and reopens the fields beside its buttons", async ({ page }) => {
  const writes: unknown[] = [];
  await page.route("**/grapes-response/save", async (route) => {
    writes.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  await page.goto("/e2e/harness/grapes-response.html");
  const design = page.getByRole("button", { name: "Design Button" });
  await design.click();
  const canvas = page.frameLocator("iframe.gjs-frame");
  await page.getByRole("button", { name: "HTML/CSS", exact: true }).click();
  await replaceHtml(page, `<div><button>Yes</button><button>No</button>${date}${number}</div>`);
  await expect(canvas.locator('input[name="amount"]')).toBeVisible();
  await page.getByRole("button", { name: "Save Button", exact: true }).click();
  await expect.poll(() => writes.at(-1)).toMatchObject({
    choices: { value: ["Yes", "No"] },
    button_html: {
      value: expect.stringContaining('["<button>Yes</button>","<button>No</button>"]'),
      buttonDesign: { version: 1, fields: expect.stringContaining('name="visit"') },
    },
  });
  expect(writes).toHaveLength(1);
  const mapping = JSON.parse((await page.getByTestId("saved-mapping").textContent())!);
  expect(mapping.button_html.buttonDesign.fields).not.toContain("<button");
  await design.click();
  await expect(canvas.locator("button")).toHaveText(["Yes", "No"]);
  await expect(canvas.locator('input[name="amount"]')).toHaveAttribute("required");
  await expect(canvas.getByLabel("Visit date")).toHaveAttribute("max", "2024-02-29");
});

test("adds both response blocks from the button palette and reopens them with the original choice", async ({ page }) => {
  await page.route("**/grapes-response/save", (route) => route.fulfill({ json: {} }));
  await page.goto("/e2e/harness/grapes-response.html");
  const design = page.getByRole("button", { name: "Design Button" });
  const canvas = page.frameLocator("iframe.gjs-frame");
  await design.click();
  await page.getByRole("button", { name: "HTML/CSS", exact: true }).click();
  await replaceHtml(page, "<button>Existing choice</button>");
  await page.getByTitle("Open Blocks", { exact: true }).click();
  await page.getByTitle("Date (calendar)", { exact: true }).click();
  await page.getByTitle("Number", { exact: true }).click();
  await expect(canvas.getByRole("button", { name: "Existing choice" })).toBeVisible();
  await page.getByRole("button", { name: "Save Button", exact: true }).click();
  await design.click();
  await expect(canvas.getByRole("button", { name: "Existing choice" })).toBeVisible();
  await expect(canvas.locator('input[data-expbuilder-response][type="date"]')).toBeVisible();
  await expect(canvas.getByRole("spinbutton", { name: "Number" })).toBeVisible();
});
