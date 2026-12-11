import { writeFile } from "node:fs/promises";
import type { Page, TestInfo } from "@playwright/test";

export async function attachSurveyMetrics(
  testInfo: TestInfo,
  page: Page,
  name: string,
  measurements: unknown,
) {
  const path = testInfo.outputPath(`${name}.json`);
  const evidence = { viewport: page.viewportSize(), measurements };
  await writeFile(path, `${JSON.stringify(evidence, null, 2)}\n`);
  await testInfo.attach(name, { path, contentType: "application/json" });
}

export async function attachSurveyScreenshot(
  testInfo: TestInfo,
  page: Page,
  name: string,
  clip?: { x: number; y: number; width: number; height: number },
) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, clip });
  await testInfo.attach(name, { path, contentType: "image/png" });
}
