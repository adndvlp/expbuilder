import { expect, test } from "@playwright/test";
import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import {
  selectSurvey,
  setSurveySize,
  snapshot,
} from "./survey-sizing-designer-helpers";
import {
  guideLineCount,
  handlePosition,
  konvaSelectionMetrics,
} from "./survey-sizing-designer-f3-helpers";

for (const anchor of ["middle-right", "top-right"] as const) {
  test(`keeps the Survey on the alignment guide when releasing ${anchor}`, async ({
    page,
  }, testInfo) => {
    await mockSurveyDesigner(page);
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
    await page.goto("/e2e/harness/survey-designer.html");
    const box = await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect.poll(async () => (await snapshot(page)).box.offsetH).toBe(520);

    const scene = (await page.locator("[data-designer-scene]").boundingBox())!;
    const center = {
      x: scene.x + scene.width / 2,
      y: scene.y + scene.height / 2,
    };
    const scale = scene.width / 2560;
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x + 85 * scale, center.y + 200 * scale, {
      steps: 8,
    });
    await page.mouse.up();
    const initial = (await konvaSelectionMetrics(page))!;
    expect(initial.x).toBeGreaterThan(1280);
    const before = (await box.boundingBox())!;

    const grip = await handlePosition(page, anchor);
    const targetY = anchor === "top-right" ? center.y + 4 : grip.y;
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(center.x + 4, targetY, { steps: 12 });
    await expect.poll(() => guideLineCount(page)).toBeGreaterThan(0);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeLessThan(600);
    const offsetFromGuide = async () => {
      const rect = (await box.boundingBox())!;
      return (rect.x + rect.width - center.x) / scale;
    };

    // Leave the guide in the same gesture. The original left edge should
    // still be the anchor when the horizontal snap is no longer applied.
    await page.mouse.move(center.x + 45, targetY, { steps: 8 });
    await expect.poll(offsetFromGuide).toBeGreaterThan(30 / scale);
    const outsideGuide = (await box.boundingBox())!;
    expect(Math.abs((outsideGuide.x - before.x) / scale)).toBeLessThanOrEqual(
      1,
    );
    await page.mouse.move(center.x + 4, targetY, { steps: 8 });
    await expect
      .poll(async () => Math.abs(await offsetFromGuide()))
      .toBeLessThanOrEqual(1);

    const during = (await box.boundingBox())!;
    const selectionDuring = (await konvaSelectionMetrics(page))!;
    await testInfo.attach("before-release", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.mouse.up();
    await expect.poll(() => guideLineCount(page)).toBe(0);
    const after = (await box.boundingBox())!;
    const selectionAfter = (await konvaSelectionMetrics(page))!;
    await testInfo.attach("after-release", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    const rightEdgeDuring = (during.x + during.width - center.x) / scale;
    const rightEdgeAfter = (after.x + after.width - center.x) / scale;
    const movement = {
      x: (after.x - during.x) / scale,
      y: (after.y - during.y) / scale,
    };
    await testInfo.attach("snap-continuity", {
      body: JSON.stringify({
        scale,
        rightEdgeDuring,
        rightEdgeAfter,
        movement,
        selectionDuring,
        selectionAfter,
      }),
      contentType: "application/json",
    });
    expect(Math.abs(rightEdgeAfter)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(movement.x),
      `release delta ${JSON.stringify(movement)}`,
    ).toBeLessThanOrEqual(1);
    expect(Math.abs(movement.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(rightEdgeDuring)).toBeLessThanOrEqual(1);
    expect(selectionDuring).toEqual(selectionAfter);
  });
}
