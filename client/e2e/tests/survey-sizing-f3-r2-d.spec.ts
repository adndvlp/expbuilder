import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";
import { attachSurveyMetrics } from "../../runtime-e2e/support/surveySizingEvidence";
import {
  dragHandle,
  getFixedPointHelpers,
  guideLineCount,
  handlePosition,
  konvaSelectionMetrics,
  rotateSurveyQuarter,
} from "./survey-sizing-designer-f3-helpers";

test.describe("Survey sizing F3-r2 (audit corrections)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
  });

  test("H-09: conserves the Auto-axis center during natural reflow with several questions", async ({
    page,
  }, testInfo) => {
    // Fixture v3: seis preguntas. Al reducir el ancho, el alto NATURAL crece
    // (más wrapping) alrededor del centro vertical; el commit no debe saltar.
    await page.goto("/e2e/harness/survey-designer.html?scenario=v3");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", { name: "Height", exact: true });

    await setSurveySize(page, 900, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(900);
    const before = await snapshot(page);
    const beforeCenterY = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group.y();
    });
    const domCenterY = async () => {
      const rect = (await page.locator(SURVEY_BOX).boundingBox())!;
      return rect.y + rect.height / 2;
    };
    const domCenterBefore = await domCenterY();

    // Arrastrar el tirador lateral hacia adentro: el alto natural refluye.
    await dragHandle(page, "middle-right", -100, 0, 6);
    // Reflow efectivo de altura al reducir el ancho (la dirección depende de
    // la rejilla del fixture: puede crecer o decrecer; lo relevante es que
    // cambie con el centro vertical conservado).
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .not.toBe(before.box.offsetH);
    const during = await snapshot(page);
    // Centro vertical conservado (Konva y DOM) durante el gesto.
    const duringCenterY = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group.y();
    });
    expect(Math.abs(duringCenterY - beforeCenterY)).toBeLessThanOrEqual(1);
    expect(Math.abs((await domCenterY()) - domCenterBefore)).toBeLessThanOrEqual(2);
    // Coherencia DOM/Konva: selección = caja, raíz cubre host.
    const selection = await konvaSelectionMetrics(page);
    expect(selection).not.toBeNull();
    expect(Math.abs(selection!.logicalWidth - during.box.offsetW)).toBeLessThanOrEqual(2);
    expect(Math.abs(selection!.logicalHeight - during.box.offsetH)).toBeLessThanOrEqual(2);
    expect(during.rootCoversHost).toBe(true);
    await page.mouse.up();

    // Sin salto al confirmar: caja, centro y configuración estables.
    const committed = await snapshot(page);
    expect(committed.box.offsetW).toBe(during.box.offsetW);
    expect(committed.box.offsetH).toBe(during.box.offsetH);
    const afterCenterY = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group.y();
    });
    expect(Math.abs(afterCenterY - beforeCenterY)).toBeLessThanOrEqual(1);
    expect(Math.abs((await domCenterY()) - domCenterBefore)).toBeLessThanOrEqual(2);
    expect(Number(await width.inputValue())).toBe(committed.box.offsetW);
    await expect(height).toHaveValue(""); // alto Auto sin conversión

    // Misma política con un tirador diagonal que solo modifica un eje (H-15/
    // H-18): bottom-right con movimiento EXCLUSIVAMENTE horizontal en el
    // rango que produce el reflow real de altura (1208 → 936, el del
    // escenario lateral). Movimientos sucesivos del puntero, esperando las
    // actualizaciones reales del DOM en cada paso.
    await page.keyboard.press("ControlOrMeta+z"); // deshacer el ancho anterior
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(900);
    await page.waitForTimeout(150);
    const diagBefore = await snapshot(page);
    expect(diagBefore.box.offsetH).toBe(1208);
    const diagCenterBefore = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    const diagDomBox = (await page.locator(SURVEY_BOX).boundingBox())!;
    const diagDomCenterBefore = diagDomBox.y + diagDomBox.height / 2;

    const diagFrames: unknown[] = [];
    const corner = await handlePosition(page, "bottom-right");
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    for (let step = 1; step <= 5; step++) {
      await page.mouse.move(corner.x - step * 20, corner.y, { steps: 3 });
      // Esperar la actualización real del DOM (reflow) de cada movimiento.
      await page.waitForTimeout(120);
      const state = await snapshot(page);
      const sel = await konvaSelectionMetrics(page);
      const centerY = await page.evaluate(() => {
        const group = window.Konva.stages[0].findOne("#survey-1");
        return group ? group.y() : null;
      });
      const domRect = (await page.locator(SURVEY_BOX).boundingBox())!;
      diagFrames.push({
        step,
        box: state.box,
        host: state.host,
        root: state.root,
        selection: sel,
        rootCoversHost: state.rootCoversHost,
        centerY,
        domCenterY: domRect.y + domRect.height / 2,
        persistedWidth: await width.inputValue(),
        persistedHeight: await height.inputValue(),
      });
      // Centro del eje Auto conservado (Konva y DOM) en cada fotograma.
      expect(Math.abs((centerY ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
      expect(
        Math.abs(domRect.y + domRect.height / 2 - diagDomCenterBefore),
      ).toBeLessThanOrEqual(2);
      // Coherencia DOM/Konva y configuración intacta durante el gesto.
      expect(Math.abs((sel?.logicalWidth ?? 0) - state.box.offsetW)).toBeLessThanOrEqual(2);
      expect(Math.abs((sel?.logicalHeight ?? 0) - state.box.offsetH)).toBeLessThanOrEqual(2);
      expect(state.rootCoversHost).toBe(true);
      await expect(width).toHaveValue("900");
      await expect(height).toHaveValue(""); // Auto, sin atributo de alto fijo
    }
    // El reflow de altura debe haber ocurrido efectivamente.
    const diagDuring = await snapshot(page);
    expect(diagDuring.box.offsetH).not.toBe(diagBefore.box.offsetH);

    // H-18 (continuidad, F3-r6): mantener el puntero PRESIONADO tras el
    // reflow, esperar la estabilización de DOM/Konva y CONTINUAR arrastrando
    // horizontalmente con la misma coordenada Y. Después, invertir
    // parcialmente la dirección sin soltar.
    await expect
      .poll(async () => {
        const state = await snapshot(page);
        const sel = await konvaSelectionMetrics(page);
        return (
          state.box.offsetH === 936 &&
          sel !== null &&
          Math.abs(sel.logicalHeight - state.box.offsetH) <= 2
        );
      })
      .toBe(true);
    const postReflowFrames: unknown[] = [];
    const cornerX = corner.x - 100; // posición horizontal actual del puntero
    for (let move = 1; move <= 3; move++) {
      await page.mouse.move(cornerX - move * 25, corner.y, { steps: 3 });
      await page.waitForTimeout(120);
      const state = await snapshot(page);
      const sel = await konvaSelectionMetrics(page);
      const centerY = await page.evaluate(() => {
        const group = window.Konva.stages[0].findOne("#survey-1");
        return group ? group.y() : null;
      });
      const domRect = (await page.locator(SURVEY_BOX).boundingBox())!;
      postReflowFrames.push({
        move,
        box: state.box,
        host: state.host,
        root: state.root,
        selection: sel,
        rootCoversHost: state.rootCoversHost,
        centerY,
        domCenterY: domRect.y + domRect.height / 2,
        persistedWidth: await width.inputValue(),
        persistedHeight: await height.inputValue(),
      });
      // Invariantes en cada fotograma posterior al reflow.
      expect(Math.abs((centerY ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
      expect(
        Math.abs(domRect.y + domRect.height / 2 - diagDomCenterBefore),
      ).toBeLessThanOrEqual(2);
      expect(Math.abs((sel?.logicalWidth ?? 0) - state.box.offsetW)).toBeLessThanOrEqual(2);
      expect(Math.abs((sel?.logicalHeight ?? 0) - state.box.offsetH)).toBeLessThanOrEqual(2);
      expect(state.rootCoversHost).toBe(true);
      expect(state.host.attribute).toBeNull(); // sin atributo de alto fijo
      await expect(width).toHaveValue("900");
      await expect(height).toHaveValue(""); // Auto conservado
    }
    // Invertir parcialmente la dirección horizontal, gesto aún activo.
    await page.mouse.move(cornerX - 25, corner.y, { steps: 3 });
    await page.waitForTimeout(120);
    const reversed = await snapshot(page);
    const reversedSel = await konvaSelectionMetrics(page);
    expect(Math.abs((reversedSel?.logicalWidth ?? 0) - reversed.box.offsetW)).toBeLessThanOrEqual(2);
    expect(Math.abs((reversedSel?.logicalHeight ?? 0) - reversed.box.offsetH)).toBeLessThanOrEqual(2);
    await expect(height).toHaveValue("");
    const diagDuringFinal = await snapshot(page);
    await page.mouse.up();

    // Sin salto al confirmar: dimensiones, centro y configuración estables.
    const diagCommitted = await snapshot(page);
    expect(diagCommitted.box.offsetW).toBe(diagDuringFinal.box.offsetW);
    expect(diagCommitted.box.offsetH).toBe(diagDuringFinal.box.offsetH);
    const diagAfterCenter = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    expect(Math.abs((diagAfterCenter ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
    await expect(height).toHaveValue(""); // el alto Auto NO se fijó
    expect(Number(await width.inputValue())).toBe(diagCommitted.box.offsetW);

    // Undo/Redo: centro y dimensiones.
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(900);
    await page.waitForTimeout(120);
    const undoState = await snapshot(page);
    expect(undoState.box.offsetH).toBe(diagBefore.box.offsetH);
    const undoCenter = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    expect(Math.abs((undoCenter ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(diagCommitted.box.offsetW);
    // El reflow natural tarda un frame tras el redo: esperarlo.
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(diagCommitted.box.offsetH);
    const redoCenter = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    expect(Math.abs((redoCenter ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);

    await attachSurveyMetrics(testInfo, page, "survey-gesture-reflow", {
      sceneScale: before.scale,
      before: before.box,
      during: during.box,
      committed: committed.box,
      beforeCenterY,
      duringCenterY,
      afterCenterY,
      domCenterBefore,
      domCenterDuring: await domCenterY(),
      diagonal: {
        before: diagBefore.box,
        during: diagDuring.box,
        committed: diagCommitted.box,
        heightAuto: (await height.inputValue()) === "",
        framesDuringGesture: diagFrames,
        framesAfterReflow: postReflowFrames,
        centers: {
          before: diagCenterBefore,
          during: diagFrames.map((f) => (f as { centerY: number | null }).centerY),
          after: diagAfterCenter,
          undo: undoCenter,
          redo: redoCenter,
        },
      },
    });
  });
});
