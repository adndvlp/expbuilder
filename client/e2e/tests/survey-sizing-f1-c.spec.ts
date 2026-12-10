import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  activateSurvey,
  elementInsideBox,
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";

import {
  assertSurveySizingContract,
  collectSurveyMetrics,
} from "../../runtime-e2e/support/surveySizingMetrics";

test.describe("Survey sizing F1 (canvas)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
  });

  test("H-03 / V9: hidden navigation with explicit height creates no artificial navigation", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v9h");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const state = await snapshot(page);
    expect(state.host.attribute).toBe("fixed");
    expect(state.rootFillsBox).toBe(true);
    // showNavigationButtons: "none" no crea ni muestra navegación.
    expect(
      await page
        .locator("[data-scene-node-id='survey-1'] .sd-body__navigation")
        .count(),
    ).toBe(0);
    expect(
      await page
        .locator("[data-scene-node-id='survey-1'] .sd-navigation__complete-btn")
        .count(),
    ).toBe(0);
    // La superficie sigue siendo continua.
    expect(state.scroller!.scrollH).toBeLessThanOrEqual(
      state.scroller!.clientH,
    );
  });

  test("H-03 / V9: long survey with fitToContainer:false in a short explicit box keeps surface and reaches the end", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v9fl");
    await selectSurvey(page);
    await setSurveySize(page, 760, 320);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(320);

    const initial = await snapshot(page);
    expect(initial.host.attribute).toBe("fixed");
    // El modelo no se muta: sin la clase full-container de la biblioteca.
    expect(initial.root!.classes).not.toContain("sd-root-modern--full-container");
    // Superficie: la raíz cubre al menos la caja y crece con el contenido.
    expect(initial.root!.offsetH).toBeGreaterThanOrEqual(initial.host.offsetH);
    // Sin scroller nativo: la caja exterior es el único propietario del scroll.
    expect(initial.scroller).toBeNull();
    expect(initial.box.scrollH).toBeGreaterThan(initial.box.clientH);
    expect(initial.root!.scrollH).toBe(initial.root!.offsetH);

    // Interacción real de usuario: rueda hasta la última pregunta y Complete.
    await activateSurvey(page);
    const box = page.locator(SURVEY_BOX);
    const complete = page.locator(
      ".sd-body__navigation .sd-navigation__complete-btn",
    );
    for (let wheel = 0; wheel < 30; wheel++) {
      if (await elementInsideBox(page, complete, SURVEY_BOX)) break;
      const boxRect = (await box.boundingBox())!;
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    expect(await elementInsideBox(page, complete, SURVEY_BOX)).toBe(true);
    expect(
      await elementInsideBox(
        page,
        page.locator("[data-name='q8'] input"),
        SURVEY_BOX,
      ),
    ).toBe(true);
    expect((await snapshot(page)).box.scrollTop).toBeGreaterThan(0);
  });

  test("H-04 / V5: questions in one row reflow with width and keep control sizes across heights", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v5row");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    await activateSurvey(page);

    const rowLayout = () =>
      page.evaluate(() => {
        const left = document
          .querySelector("[data-name='rowLeft']")!
          .getBoundingClientRect();
        const right = document
          .querySelector("[data-name='rowRight']")!
          .getBoundingClientRect();
        return {
          sameRow: Math.abs(left.top - right.top) < 2,
          leftThenRight: left.right <= right.left,
        };
      });
    const left = page.locator("[data-name='rowLeft'] input");
    const right = page.locator("[data-name='rowRight'] input");

    const at760 = await rowLayout();
    expect(at760.sameRow).toBe(true);
    expect(at760.leftThenRight).toBe(true);
    const left520 = (await left.boundingBox())!;
    const right520 = (await right.boundingBox())!;

    // Modificar Height no altera artificialmente las dimensiones de los
    // controles de la fila.
    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(900);
    const left900 = (await left.boundingBox())!;
    const right900 = (await right.boundingBox())!;
    expect(left900.width).toBe(left520.width);
    expect(left900.height).toBe(left520.height);
    expect(right900.width).toBe(right520.width);
    expect(right900.height).toBe(right520.height);

    // Reflow horizontal: al estrechar, la segunda pregunta baja a su fila.
    await setSurveySize(page, 420, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetW)
      .toBe(420);
    const at420 = await rowLayout();
    expect(at420.sameRow).toBe(false);
    const narrow = await snapshot(page);
    expect(narrow.box.scrollW).toBeLessThanOrEqual(narrow.box.clientW + 1);
    expect(narrow.host.offsetH).toBe(900);
  });
});

