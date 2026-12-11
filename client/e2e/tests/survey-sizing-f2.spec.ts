import { attachSurveyMetrics } from "../../runtime-e2e/support/surveySizingEvidence";
import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
} from "../../runtime-e2e/support/surveySizingMetrics";

test.describe("Survey sizing F2-r2 (canvas parity)", () => {
test.describe("Survey sizing F2-r2 (canvas parity)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
  });

  test("H-03 / AC-10: records designer measurements of the common parity fixture", async ({
    page,
  }, testInfo) => {
    // Mismo fixture que [RUNTIME-SURVEY-SIZING-PARITY]: una pregunta, sin tema
    // ni escala, min_width 620, Width 760 y Height 520/900.
    await page.goto("/e2e/harness/survey-designer.html?scenario=parity");
    await selectSurvey(page);
    const parity: Record<string, unknown> = {
      fixture: "one-question-760x520-and-760x900-scale-100",
    };

    // H-07: cada combinación se mide Y se valida con aserciones del contrato.
    let designerBaseline: { width: number; height: number; fontSize: string } | undefined;
    // Pasada normal (viewport 1440×950) para ambos altos…
    for (const height of [520, 900]) {
      await setSurveySize(page, 760, height);
      await expect
        .poll(async () => (await snapshot(page)).host.offsetH)
        .toBe(height);
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const overlay = document.querySelector("[data-html-scene-overlay]");
            const m = overlay
              ? getComputedStyle(overlay).transform.match(/matrix\(([^)]+)\)/)
              : null;
            return m ? Number(m[1].split(", ")[0]) : 0;
          }),
        )
        .toBeGreaterThan(0.2);
      const metrics = await collectSurveyMetrics(page);
      parity[`designer${height}Normal`] = metrics;
      if (height === 520 && metrics.input) {
        designerBaseline = {
          width: metrics.input.offsetWidth!,
          height: metrics.input.offsetHeight!,
          fontSize: metrics.input.computed!.fontSize!,
        };
      }
      assertSurveySizingContract(metrics, {
        boxWidth: 760,
        boxHeight: height,
        inputBaseline: designerBaseline,
      });
    }
    // …y pasada estrecha (viewport 900×650) para ambos altos.
    await page.setViewportSize({ width: 900, height: 650 });
    for (const height of [520, 900]) {
      await setSurveySize(page, 760, height);
      await expect
        .poll(async () => (await snapshot(page)).host.offsetH)
        .toBe(height);
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const overlay = document.querySelector("[data-html-scene-overlay]");
            const m = overlay
              ? getComputedStyle(overlay).transform.match(/matrix\(([^)]+)\)/)
              : null;
            return m ? Number(m[1].split(", ")[0]) : 0;
          }),
        )
        .toBeLessThan(0.15);
      const metrics = await collectSurveyMetrics(page);
      parity[`designer${height}Narrow`] = metrics;
      assertSurveySizingContract(metrics, {
        boxWidth: 760,
        boxHeight: height,
        inputBaseline: designerBaseline,
      });
    }

    await attachSurveyMetrics(testInfo, page, "survey-parity-designer", parity);
  });
});

async function handlePosition(page: Page, name: string) {
  const locate = () =>
    page.evaluate((anchorName) => {
      const stage = window.Konva.stages[0];
      const anchor = stage.findOne(`.${anchorName}`);
      const position = anchor?.getAbsolutePosition();
      if (!position) return null;
      // getIntersection hace una búsqueda en espiral por antialiasing y puede
      // devolver un vecino; basta con que el ancla esté en el punto.
      const hits = stage.getAllIntersections(position) ?? [];
      if (!hits.includes(anchor)) return null;
      const bounds = stage.content.getBoundingClientRect();
      return {
        x:
          bounds.left + position.x * (bounds.width / stage.content.clientWidth),
        y:
          bounds.top +
          position.y * (bounds.height / stage.content.clientHeight),
      };
    }, name);
  await expect.poll(locate).not.toBeNull();
  return (await locate())!;
}

const F3_ANCHORS = [
  "middle-right",
  "middle-left",
  "top-center",
  "bottom-center",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;

async function konvaSelectionMetrics(page: Page) {
  return page.evaluate(() => {
    const stage = window.Konva.stages[0];
    const group = stage.findOne("#survey-1");
    const rects = group?.find?.("Rect") ?? [];
    const rect = rects[0];
    if (!rect || !group) return null;
    return {
      logicalWidth: Math.round(rect.width() * group.scaleX()),
      logicalHeight: Math.round(rect.height() * group.scaleY()),
      x: Math.round(group.x()),
      y: Math.round(group.y()),
    };
  });
}

async function guideLineCount(page: Page) {
  return page.evaluate(() => {
    const stage = window.Konva.stages[0];
    return stage
      .find("Line")
      .filter((line) => line.stroke() === "#0ea5e9").length;
  });
}

async function dragHandle(
  page: Page,
  anchor: string,
  dx: number,
  dy: number,
  steps = 6,
) {
  const position = await handlePosition(page, anchor);
  await page.mouse.move(position.x, position.y);
  await page.mouse.down();
  await page.mouse.move(position.x + dx, position.y + dy, { steps });
}
});
