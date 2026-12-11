import { test } from "@playwright/test";
import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { surveyOverflowSize } from "../fixtures/surveySizingOverflow";
import { assertSurveyOverflow } from "../../runtime-e2e/support/surveySizingOverflowAssertions";
import {
  activateSurvey,
  selectSurvey,
  setSurveySize,
} from "./survey-sizing-designer-helpers";

for (const scenario of ["overflow", "overflow-no-fit"] as const) {
  test(`scrolls to content outside a fixed Survey box in the designer (${scenario})`, async ({
    page,
  }, testInfo) => {
    await mockSurveyDesigner(page);
    await page.goto(`/e2e/harness/survey-designer.html?scenario=${scenario}`);
    const box = await selectSurvey(page);
    await setSurveySize(
      page,
      surveyOverflowSize.width,
      surveyOverflowSize.height,
    );
    await activateSurvey(page);
    await assertSurveyOverflow(page, box, scenario === "overflow", {
      testInfo,
      name: scenario,
    });
  });
}
