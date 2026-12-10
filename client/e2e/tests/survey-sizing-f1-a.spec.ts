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

  test("V1: short survey fills explicit heights, bottom navigation at the end, no scroll", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);

    const at520 = await snapshot(page);
    expect(at520.host).toMatchObject({
      height: "100%",
      minHeight: "0px",
      boxSizing: "border-box",
      minWidth: "0px",
      attribute: "fixed",
    });
    expect(at520.rootCoversHost).toBe(true);
    expect(at520.rootFillsBox).toBe(true);
    expect(at520.root?.classes).toContain("sd-root-modern--full-container");
    // Navegación inferior al final de la superficie útil (padding legítimo ±2).
    expect(
      Math.abs(at520.navGapToRootBottomLogical! - at520.bodyPaddingBottom),
    ).toBeLessThanOrEqual(2.5);
    // Sin scroll innecesario con contenido corto.
    expect(at520.scroller!.scrollH).toBeLessThanOrEqual(
      at520.scroller!.clientH,
    );
    expect(at520.box.scrollH).toBeLessThanOrEqual(at520.box.clientH);

    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(900);

    const at900 = await snapshot(page);
    expect(at900.rootCoversHost).toBe(true);
    expect(at900.rootFillsBox).toBe(true);
    expect(
      Math.abs(at900.navGapToRootBottomLogical! - at900.bodyPaddingBottom),
    ).toBeLessThanOrEqual(2.5);
    expect(at900.scroller!.scrollH).toBeLessThanOrEqual(
      at900.scroller!.clientH,
    );
    // Misma tipografía y altura de input en ambos altos (V1).
    expect(at900.input).toEqual(at520.input);
  });

  test("V1: Konva selection matches the explicit box after DOM measurement", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
          const rects = group?.find?.("Rect") ?? [];
          const rect = rects[0];
          return rect ? { width: rect.width(), height: rect.height() } : null;
        }),
      )
      .toEqual({ width: 760, height: 520 });
  });

  test("V2: width reflow keeps the fixed height and no artificial horizontal scroll", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const wide = await snapshot(page);

    await setSurveySize(page, 420, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetW)
      .toBe(420);

    const narrow = await snapshot(page);
    expect(narrow.host.offsetH).toBe(520);
    expect(narrow.rootCoversHost).toBe(true);
    // El texto flexible hace reflow; sin scroll horizontal artificial.
    expect(narrow.box.scrollW).toBeLessThanOrEqual(narrow.box.clientW + 1);
    expect(narrow.root!.scrollW).toBeLessThanOrEqual(narrow.root!.offsetW + 1);
    expect(narrow.firstInputInPage!.width).toBeLessThan(
      wide.firstInputInPage!.width,
    );
  });

  test("V3: six questions in a small box scroll via the native scroller and reach Complete", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v3");
    await selectSurvey(page);
    await setSurveySize(page, 760, 320);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(320);

    const initial = await snapshot(page);
    // Contenido largo: un único scroll principal en el scroller nativo.
    expect(initial.scroller!.scrollH).toBeGreaterThan(initial.scroller!.clientH);
    expect(initial.box.scrollH).toBeLessThanOrEqual(initial.box.clientH);

    await activateSurvey(page);
    const box = page.locator(SURVEY_BOX);
    const complete = page.locator(
      ".sd-body__navigation .sd-navigation__complete-btn",
    );
    const lastQuestion = page.locator("[data-name='q6'] input");

    // Interacción real de usuario: rueda del ratón hasta el final.
    for (let wheel = 0; wheel < 25; wheel++) {
      if (await elementInsideBox(page, complete, SURVEY_BOX)) break;
      const boxRect = (await box.boundingBox())!;
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    await expect
      .poll(async () => (await snapshot(page)).scroller!.scrollTop)
      .toBeGreaterThan(0);

    // Alcanzables y dentro del área visible de la caja (no solo "visibles"
    // para Playwright): última pregunta y Complete.
    expect(await elementInsideBox(page, complete, SURVEY_BOX)).toBe(true);
    expect(await elementInsideBox(page, lastQuestion, SURVEY_BOX)).toBe(true);
  });

  test("V4: two pages, required validation reachable, answers preserved, short page fills height", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v4");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    await activateSurvey(page);

    // Siguiente sin responder: el error queda visible y accesible.
    await page
      .locator(".sd-body__navigation .sd-navigation__next-btn")
      .click();
    await expect(
      page.locator(".sd-question--error .sd-question__erbox"),
    ).toBeVisible();

    await page.locator("[data-name='q1'] input").fill("kept answer");
    await page
      .locator(".sd-body__navigation .sd-navigation__next-btn")
      .click();

    // Página corta: la raíz sigue cubriendo todo el alto de la caja.
    await expect
      .poll(async () => (await snapshot(page)).rootFillsBox)
      .toBe(true);
    await expect(page.locator(".sd-navigation__complete-btn")).toBeVisible();

    // Volver: la respuesta se conserva.
    await page.locator(".sd-navigation__prev-btn").click();
    await expect(page.locator("[data-name='q1'] input")).toHaveValue(
      "kept answer",
    );
  });

  test("V5: mixed controls keep natural sizing, dropdown popup and wide matrix reachable", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v5");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const at520 = await snapshot(page);

    await activateSurvey(page);
    await expect(page.locator(".sd-rating")).toBeVisible();
    await expect(page.locator("[data-name='radio'] .sd-radio").first()).toBeVisible();
    await expect(page.locator("[data-name='check'] .sd-checkbox").first()).toBeVisible();
    await expect(page.locator("textarea.sd-comment")).toBeVisible();

    // Dropdown: popup y selección por teclado (el overlay del popup queda
    // debajo del elemento pregunta por diseño; se usa el flujo de teclado).
    await page.locator("[data-name='drop'] .sd-dropdown").click();
    await expect(
      page.locator(".sd-dropdown__filter-string-input"),
    ).toBeFocused();
    await expect(
      page.locator(".sv-popup .sv-list__item", { hasText: "B" }),
    ).toBeVisible();
    await page.keyboard.type("b");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.locator(".sd-dropdown__value")).toContainText("B");

    // Matriz ancha: scroll horizontal interno del propio control (V5).
    const matrix = page.locator("[data-name='matrix']");
    await expect
      .poll(async () =>
        matrix.evaluate(
          (el) => el.scrollWidth > el.clientWidth,
        ),
      )
      .toBe(true);
    // Llevar la matriz al área visible con la rueda (interacción real).
    const box = page.locator(SURVEY_BOX);
    for (let wheel = 0; wheel < 25; wheel++) {
      if (await elementInsideBox(page, matrix, SURVEY_BOX)) break;
      const boxRect = (await box.boundingBox())!;
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    expect(await elementInsideBox(page, matrix, SURVEY_BOX)).toBe(true);
    // Interacción real de usuario: clic en la primera celda visible y
    // ArrowRight para mover la selección de columna; el navegador desplaza
    // el contenedor para mantener la celda a la vista.
    const firstCellLabel = matrix.locator(".sd-matrix__label").first();
    await firstCellLabel.click();
    await expect(matrix.locator("input").first()).toBeFocused();
    expect(await matrix.evaluate((el) => el.scrollLeft)).toBe(0);
    for (let arrow = 0; arrow < 8; arrow++) {
      if ((await matrix.evaluate((el) => el.scrollLeft)) > 0) break;
      await page.keyboard.press("ArrowRight");
    }
    expect(await matrix.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    // El alto no deforma los controles: comparar a 900.
    const commentHeightAt520 = await page
      .locator("textarea.sd-comment")
      .evaluate((el) => el.offsetHeight);
    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(900);
    const at900 = await snapshot(page);
    expect(at900.input).toEqual(at520.input);
    expect(
      await page
        .locator("textarea.sd-comment")
        .evaluate((el) => el.offsetHeight),
    ).toBe(commentHeightAt520);
  });
});
