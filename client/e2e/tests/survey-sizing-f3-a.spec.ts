import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";
import {
  dragHandle,
  F3_ANCHORS,
  guideLineCount,
  handlePosition,
  konvaSelectionMetrics,
} from "./survey-sizing-designer-f3-helpers";

test.describe("Survey sizing F3 (live resize)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
  });

  test("F3: all eight handles update the real form before release and commit one undoable entry", async ({
    page,
  }) => {

    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    const moves: Record<string, { dx: number; dy: number }> = {
      "middle-right": { dx: 60, dy: 0 },
      "middle-left": { dx: -60, dy: 0 },
      "top-center": { dx: 0, dy: -50 },
      "bottom-center": { dx: 0, dy: 50 },
      "top-left": { dx: -60, dy: -50 },
      "top-right": { dx: 60, dy: -50 },
      "bottom-left": { dx: -60, dy: 50 },
      "bottom-right": { dx: 60, dy: 50 },
    };

    for (const anchor of F3_ANCHORS) {
      const before = await snapshot(page);
      const { dx, dy } = moves[anchor];
      // El hit del ancla puede caer en un píxel de borde (espiral de
      // antialiasing): reintentar el gesto si el arrastre no produjo cambios.
      let engaged = false;
      for (let attempt = 0; attempt < 3 && !engaged; attempt++) {
        await dragHandle(page, anchor, dx, dy, 5);
        try {
          // Medición con el puntero TODAVÍA presionado: el formulario real
          // ya refleja las dimensiones transitorias (no se espera mouse.up).
          await expect
            .poll(async () => {
              const state = await snapshot(page);
              return state.box.offsetW !== before.box.offsetW ||
                state.box.offsetH !== before.box.offsetH;
            }, { timeout: 2500 })
            .toBe(true);
          engaged = true;
        } catch {
          await page.mouse.up();
        }
      }
      expect(engaged, `el gesto de ${anchor} no inició el transform`).toBe(true);
      // El marco de selección Konva corresponde al rectángulo transitorio y la
      // raíz cubre la caja (poll: el muestreo puede caer entre fotogramas RAF).
      await expect
        .poll(async () => {
          const state = await snapshot(page);
          const selection = await konvaSelectionMetrics(page);
          return (
            selection &&
            Math.abs(selection.logicalWidth - state.box.offsetW) <= 2 &&
            Math.abs(selection.logicalHeight - state.box.offsetH) <= 2 &&
            state.rootCoversHost
          );
        })
        .toBe(true);
      const midDrag = await snapshot(page);

      await page.mouse.up();
      const committed = await snapshot(page);
      expect(committed.box.offsetW).toBe(midDrag.box.offsetW);
      expect(committed.box.offsetH).toBe(midDrag.box.offsetH);

      const isHorizontal = anchor.includes("left") || anchor.includes("right");
      const isVertical = anchor.includes("top") || anchor.includes("bottom");
      const widthValue = Number(await width.inputValue());
      const heightValue = Number(await height.inputValue());
      if (isHorizontal) {
        expect(widthValue).toBe(committed.box.offsetW);
      } else {
        expect(widthValue).toBe(0); // el tirador vertical no fija el ancho Auto
      }
      if (isVertical) {
        expect(heightValue).toBe(committed.box.offsetH);
      } else {
        expect(heightValue).toBe(0); // el tirador lateral no fija el alto Auto
      }

      // Undo exacto: vuelve a Auto/Auto; Redo: recupera el resultado.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(width).toHaveValue("");
      await expect(height).toHaveValue("");
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(before.box.offsetW);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect(width).toHaveValue(isHorizontal ? String(committed.box.offsetW) : "");
      await expect(height).toHaveValue(isVertical ? String(committed.box.offsetH) : "");
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(committed.box.offsetW);
      // Restaurar Auto/Auto para el siguiente tirador.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(width).toHaveValue("");
      await expect(height).toHaveValue("");
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(before.box.offsetW);
    }
  });

  test("F3: cancel restores, no-op creates no history and release outside commits cleanly", async ({
    page,
  }) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const survey = page.locator(SURVEY_BOX);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    // (a) Escape a mitad de gesto: restaura sin persistir ni historial.
    const before = await snapshot(page);
    const savesBefore = saveCount;
    await dragHandle(page, "middle-right", 80, 0, 4);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .not.toBe(before.box.offsetW);
    expect(saveCount).toBe(savesBefore); // sin persistencia durante el gesto
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await expect(width).toHaveValue("");
    await expect(height).toHaveValue("");
    expect(await guideLineCount(page)).toBe(0);
    expect(saveCount).toBe(savesBefore); // cancelación sin autosave
    await page.keyboard.press("ControlOrMeta+z"); // sin entrada: nada que deshacer
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);

    // (b) Gesto sin cambio efectivo (down/up inmediato): sin historial, sin
    // autosave y sin convertir Auto en explícito.
    const posB = await handlePosition(page, "middle-right");
    await page.mouse.move(posB.x, posB.y);
    await page.mouse.down();
    await page.mouse.up();
    // Nota: un down/up sin movimiento sobre el ancla termina en un click de
    // Stage en Konva (comportamiento preexistente) y deselecciona; el no-op se
    // verifica por sus efectos: sin guardado, sin historial y sin conversión
    // de Auto en explícito.
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await survey.click({ force: true });
    await expect(width).toHaveValue("");
    await expect(height).toHaveValue("");
    expect(saveCount).toBe(savesBefore);

    // (c) Liberación fuera del canvas: confirma el último tamaño válido.
    const posC = await handlePosition(page, "middle-right");
    await page.mouse.move(posC.x, posC.y);
    await page.mouse.down();
    await page.mouse.move(posC.x + 150, posC.y, { steps: 5 });
    await page.mouse.move(posC.x + 500, posC.y + 60, { steps: 3 }); // fuera del stage
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeGreaterThan(before.box.offsetW);
    expect(Number(await width.inputValue())).toBeGreaterThan(0);
    // El autosave está debounced (~100 ms); una sola confirmación.
    await expect.poll(() => saveCount).toBe(savesBefore + 1);
    expect(await guideLineCount(page)).toBe(0);
  });
});
