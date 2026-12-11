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

  test("H-14: native rotation commits real Konva rotation with history, autosave and reopen", async ({
    page,
  }, testInfo) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });

    const angleDiff = (a: number | null, b: number) => {
      if (a === null) return Infinity;
      const raw = Math.abs(((a % 360) - (b % 360) + 540) % 360 - 180);
      return raw;
    };
    const groupRotation = () =>
      page.evaluate(() => {
        const group = window.Konva.stages[0].findOne("#survey-1");
        return group ? group.rotation() : null;
      });
    const persistedRotation = () =>
      page.evaluate(() => {
        const persisted = (
          window as unknown as {
            __harnessPersisted?: {
              columnMapping?: {
                response_components?: { value?: Array<Record<string, unknown>> };
              };
            };
          }
        ).__harnessPersisted;
        const comp = persisted?.columnMapping?.response_components?.value?.[0];
        const rotation =
          typeof comp?.rotation === "number"
            ? comp.rotation
            : (comp?.config as Record<string, unknown> | undefined)?.rotation;
        return typeof rotation === "number" ? rotation : null;
      });
    const domRotation = () =>
      page.evaluate(() => {
        const el = document.querySelector(
          "[data-scene-node-id]",
        ) as HTMLElement | null;
        if (!el) return null;
        const transform = getComputedStyle(el).transform;
        const matrix = new DOMMatrixReadOnly(transform);
        return Math.round((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI);
      });
    // Giro RELATIVO de ~90° (el arco siempre recorre un cuarto de círculo):
    // funciona con cualquier rotación de partida.
    const rotateBy90 = async () => {
      const startRotation = (await groupRotation()) ?? 0;
      const targetDeg = startRotation + 90;
      const pivot = await page.evaluate(() => {
        const stage = window.Konva.stages[0];
        const group = stage.findOne("#survey-1");
        const position = group.getAbsolutePosition();
        const bounds = stage.content.getBoundingClientRect();
        return {
          x:
            bounds.left +
            position.x * (bounds.width / stage.content.clientWidth),
          y:
            bounds.top +
            position.y * (bounds.height / stage.content.clientHeight),
        };
      });
      const rotater = await handlePosition(page, "rotater");
      const radius = Math.hypot(rotater.x - pivot.x, rotater.y - pivot.y);
      let rotated = false;
      for (let attempt = 0; attempt < 4 && !rotated; attempt++) {
        const currentRotater = await handlePosition(page, "rotater");
        const currentAngle = Math.atan2(
          currentRotater.y - pivot.y,
          currentRotater.x - pivot.x,
        );
        await page.mouse.move(currentRotater.x, currentRotater.y);
        await page.mouse.down();
        for (let step = 1; step <= 10; step++) {
          const angle =
            currentAngle +
            (step / 10) * ((targetDeg - startRotation) * (Math.PI / 180));
          await page.mouse.move(
            pivot.x + Math.cos(angle) * radius,
            pivot.y + Math.sin(angle) * radius,
            { steps: 2 },
          );
        }
        for (let fine = 0; fine < 14; fine++) {
          const rotation = (await groupRotation()) ?? 0;
          if (Math.abs(rotation - targetDeg) <= 2) break;
          const deltaDeg = targetDeg - rotation;
          const pointerDeg = rotation - 79.4 + deltaDeg;
          const angle = (pointerDeg * Math.PI) / 180;
          await page.mouse.move(
            pivot.x + Math.cos(angle) * radius,
            pivot.y + Math.sin(angle) * radius,
            { steps: 2 },
          );
        }
        const finalRotation = (await groupRotation()) ?? 0;
        if (angleDiff(finalRotation, targetDeg) <= 12) rotated = true;
        await page.mouse.up();
      }
      expect(rotated).toBe(true);
    };

    // (a) Rotar un Survey nuevo.
    const savesBefore = saveCount;
    await rotateBy90();
    await expect.poll(() => saveCount).toBe(savesBefore + 1); // autosave único
    const rot90 = (await groupRotation()) ?? 0;
    expect(angleDiff(rot90, 90)).toBeLessThanOrEqual(12);
    // Configuración persistida y DOM coinciden con el grupo (H-14).
    await expect
      .poll(async () => angleDiff(await persistedRotation(), 90))
      .toBeLessThanOrEqual(12);
    await expect.poll(async () => angleDiff(await domRotation(), rot90)).toBeLessThanOrEqual(12);
    await expect(width).toHaveValue(""); // Auto/Auto intactos

    // (b) Redimensionar después de rotar (la ruta de resize sigue operativa).
    // Nota: la proyección del arrastre sobre el eje u del marco rotado ~90°
    // es pequeña; basta con que se confirme un ancho explícito.
    await dragHandle(page, "middle-right", 60, 0, 5);
    await page.mouse.up();
    const resizedW = Number(await width.inputValue());
    expect(resizedW).toBeGreaterThan(0);
    expect(resizedW).not.toBe(620);
    expect(angleDiff(await groupRotation(), rot90)).toBeLessThanOrEqual(12);

    // (c) Rotar de nuevo (hacia ~180 desde ~90).
    await rotateBy90();
    const rot180 = (await groupRotation()) ?? 0;
    expect(angleDiff(rot180, 180)).toBeLessThanOrEqual(12);

    // (d) Undo/Redo de la rotación.
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => angleDiff(await groupRotation(), rot90))
      .toBeLessThanOrEqual(12);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => angleDiff(await groupRotation(), rot180))
      .toBeLessThanOrEqual(12);
    await expect
      .poll(async () => angleDiff(await persistedRotation(), rot180))
      .toBeLessThanOrEqual(12);

    // (e) Guardar y reabrir conserva la rotación.
    await page.getByRole("button", { name: "Save Trial" }).click();
    await page.getByRole("button", { name: "Open Visual Designer" }).click();
    await expect
      .poll(async () => angleDiff(await groupRotation(), rot180))
      .toBeLessThanOrEqual(12);
    await expect.poll(async () => angleDiff(await domRotation(), rot180)).toBeLessThanOrEqual(12);

    await attachSurveyMetrics(testInfo, page, "survey-gesture-rotation", {
      sceneScale: (await snapshot(page)).scale,
      rot90,
      rot180,
      resizedWidth: resizedW,
      persistedRotationAfterRedo: await persistedRotation(),
      domRotationAfterReopen: await domRotation(),
      saveCountDelta: saveCount - savesBefore,
    });
  });

  test("H-05: blur, touchcancel, deselect and unmount cancel cleanly and allow a new gesture", async ({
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

    const beginGesture = async () => {
      const before = await snapshot(page);
      await dragHandle(page, "middle-right", 80, 0, 4);
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .not.toBe(before.box.offsetW);
      return before;
    };

    // (a) blur durante el gesto.
    let before = await beginGesture();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await page.waitForTimeout(350); // > debounce real (100 ms)
    expect(saveCount).toBe(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);

    // (b) touchcancel durante el gesto.
    before = await beginGesture();
    await page.evaluate(() => window.dispatchEvent(new Event("touchcancel")));
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await page.waitForTimeout(350);
    expect(saveCount).toBe(0);

    // (c) Deselección durante el gesto (click de Stage vía Konva).
    before = await beginGesture();
    await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      stage.fire("click", { target: stage });
    });
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await page.waitForTimeout(350);
    expect(saveCount).toBe(0);

    // Un gesto nuevo funciona correctamente después de cancelar.
    await survey.click({ force: true });
    const fresh = await snapshot(page);
    await dragHandle(page, "middle-right", 60, 0, 4);
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeGreaterThan(fresh.box.offsetW);
    expect(Number(await width.inputValue())).toBeGreaterThan(0);
    await expect.poll(() => saveCount).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => saveCount).toBe(2); // autosave del undo (debounced)

    // (d) Desmontaje durante el gesto (Delete con el puntero presionado).
    const savesBeforeDelete = saveCount;
    await beginGesture();
    await page.keyboard.press("Delete");
    await page.mouse.up();
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(0);
    await page.waitForTimeout(350);
    expect(saveCount).toBe(savesBeforeDelete + 1); // solo el autosave del borrado
    // El diseñador sigue operativo (sin overlay de error ni gesto colgado).
    await expect(page.locator("[data-designer-scene]")).toBeVisible();
  });
});
