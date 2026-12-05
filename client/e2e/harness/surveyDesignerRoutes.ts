import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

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

export async function mockSurveyDesigner(page: Page) {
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
  await page.setViewportSize({ width: 1440, height: 950 });
}
