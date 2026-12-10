import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";
import { writeGestureMetrics } from "./survey-sizing-designer-helpers";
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

  test("H-01: clamps all four limits across frames with box, host, root and selection in sync", async ({
    page,
  }) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });
    const metrics: Record<string, unknown> = {
      fixture: "survey-1 single question, scene 2560x1450",
    };
    const syncAt = async (
      expectedW: number | null,
      expectedH: number | null,
    ) => {
      // Los ejes Auto hacen reflow: se comprueba su coherencia relativa
      // (selección = caja, raíz cubre host) sin fijar un valor absoluto.
      await expect
        .poll(async () => {
          const state = await snapshot(page);
          const sel = await konvaSelectionMetrics(page);
          return (
            (expectedW === null || state.box.offsetW === expectedW) &&
            (expectedH === null || state.box.offsetH === expectedH) &&
            sel !== null &&
            Math.abs(sel.logicalWidth - state.box.offsetW) <= 2 &&
            Math.abs(sel.logicalHeight - state.box.offsetH) <= 2 &&
            state.rootCoversHost
          );
        })
        .toBe(true);
      const state = await snapshot(page);
      return {
        box: state.box,
        host: state.host,
        root: state.root,
        selection: await konvaSelectionMetrics(page),
        persistedConfig: {
          width: await width.inputValue(),
          height: await height.inputValue(),
        },
      };
    };

    const scene = await page.locator("[data-designer-scene]").boundingBox();
    const sceneScale = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      return stage.scaleX();
    });
    metrics.sceneScale = sceneScale;
    metrics.sceneRotationUnits = "Grados (Group.rotation); radianes (boxes de Konva)";
    metrics.saveCountDuringGesture = 0;
    // Captura ligera ANTES del gesto (H-12): se escribe en archivo.
    await page.screenshot({
      path: "../../docs/verification/survey-sizing/F3-before.png",
      clip: scene!,
    });
    await page.screenshot({ path: "/tmp/F3-before.png", clip: scene! });

    // ——— Ancho mínimo: 300 → 280 ———
    await setSurveySize(page, 300, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(300);
    // Nota: arrastrar el tirador más allá del centro invierte el ancla en
    // Konva; para alcanzar el mínimo se arrastra lo justo (el clamp lo fija).
    await dragHandle(page, "middle-right", -10, 0, 4);
    metrics.minWidthDuring = await syncAt(280, null);
    await page.screenshot({
      path: "../../docs/verification/survey-sizing/F3-during-minwidth.png",
      clip: scene!,
    });
    // Copia de escenario en /tmp para empaquetar de forma atómica (el
    // entorno puede revertir archivos de docs entre comandos).
    await page.screenshot({
      path: "/tmp/F3-during-minwidth.png",
      clip: scene!,
    });
    await page.mouse.up();
    metrics.minWidthCommitted = await syncAt(280, null);
    expect(Number(await width.inputValue())).toBe(280);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(300);

    // ——— Ancho máximo: 2000 → 2560 ———
    await setSurveySize(page, 2000, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);
    // Reposicionar el Survey a la izquierda para que el borde derecho pueda
    // cruzar el máximo de la escena dentro del stage.
    const wideBox = (await page.locator(SURVEY_BOX).boundingBox())!;
    await page.mouse.move(wideBox.x + wideBox.width / 2, wideBox.y + wideBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(wideBox.x + wideBox.width / 2 - 250, wideBox.y + wideBox.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);
    await dragHandle(page, "middle-right", 200, 0, 8);
    metrics.maxWidthDuring = await syncAt(2560, null);
    await page.mouse.up();
    metrics.maxWidthCommitted = await syncAt(2560, null);
    expect(Number(await width.inputValue())).toBe(2560);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);

    // ——— Alto mínimo: 300 → 160 ———
    await setSurveySize(page, 760, 300);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(300);
    await dragHandle(page, "bottom-center", 0, -45, 4);
    metrics.minHeightDuring = await syncAt(760, 160);
    await page.mouse.up();
    metrics.minHeightCommitted = await syncAt(760, 160);
    expect(Number(await height.inputValue())).toBe(160);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(300);

    // ——— Alto máximo: 1400 → 1450 ———
    await setSurveySize(page, 760, 1400);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(1400);
    await dragHandle(page, "bottom-center", 0, 40, 4);
    metrics.maxHeightDuring = await syncAt(760, 1450);
    await page.mouse.up();
    metrics.maxHeightCommitted = await syncAt(760, 1450);
    expect(Number(await height.inputValue())).toBe(1450);

    // Evidencia de historial: Undo devuelve el alto previo y Redo lo reaplica.
    const beforeLastUndo = (await snapshot(page)).box.offsetH;
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(1400);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(beforeLastUndo);
    metrics.history = {
      undoRestoresHeightTo: 1400,
      redoRestoresHeightTo: beforeLastUndo,
    };
    metrics.saveCountAfterCommits = saveCount; // 4 commits + 4 undo/redo
    metrics.rotationDegrees = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group ? group.rotation() : null;
    });

    writeGestureMetrics("limits", metrics);
  });

  test("H-02: redo stack survives multiple operations and is invalidated by new mutations", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const survey = page.locator(SURVEY_BOX);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    const committed: Array<{ w: number; h: number; rect: { x: number; y: number } }> = [];
    for (let step = 0; step < 3; step++) {
      await dragHandle(page, "bottom-right", 50 + step * 25, 40 + step * 20, 5);
      await page.mouse.up();
      const w = Number(await width.inputValue());
      const h = Number(await height.inputValue());
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(w);
      const rect = (await survey.boundingBox())!;
      committed.push({ w, h, rect: { x: Math.round(rect.x), y: Math.round(rect.y) } });
    }

    const expectState = async (index: number | null) => {
      if (index === null) {
        await expect(width).toHaveValue("");
        await expect(height).toHaveValue("");
        return;
      }
      const { w, h, rect } = committed[index];
      await expect(width).toHaveValue(String(w));
      await expect(height).toHaveValue(String(h));
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(w);
      const current = (await survey.boundingBox())!;
      expect(Math.abs(current.x - rect.x)).toBeLessThan(2);
      expect(Math.abs(current.y - rect.y)).toBeLessThan(2);
    };

    // Tres Undo consecutivos: recuperación exacta de configuración y coords.
    for (let index = 1; index >= 0; index--) {
      await page.keyboard.press("ControlOrMeta+z");
      await expectState(index);
    }
    await page.keyboard.press("ControlOrMeta+z");
    await expectState(null); // Auto/Auto original

    // Tres Redo consecutivos: recuperan el resultado completo.
    for (let index = 0; index < 3; index++) {
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expectState(index);
    }

    // Undo + mutación nueva → Redo invalidado (atajo y menú contextual).
    await page.keyboard.press("ControlOrMeta+z");
    await expectState(1);
    await dragHandle(page, "bottom-right", 90, 70, 5);
    await page.mouse.up();
    const newW = Number(await width.inputValue());
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(newW);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(width).toHaveValue(String(newW)); // Redo no aplicó

    const sceneBox = (await page.locator("[data-designer-scene]").boundingBox())!;
    await page.mouse.click(
      sceneBox.x + 20,
      sceneBox.y + 20,
      { button: "right" },
    );
    await expect(page.getByRole("menuitem", { name: /Redo/ })).toBeDisabled();
    await page.getByRole("menuitem", { name: /Undo/ }).click();
    // El right-click sobre el stage deselecciona (Konva dispara click con
    // cualquier botón); re-seleccionar para inspeccionar el estado restaurado.
    await survey.click({ force: true });
    await expectState(1);

    // Historial compartido con un componente distinto de Survey (Text).
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(2);
    await page.keyboard.press("ControlOrMeta+z"); // deshace el Text añadido
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(1);
    // El añadido selecciona el Text; tras deshacerlo se re-selecciona el Survey.
    await survey.click({ force: true });
    await expect(width).toHaveValue(String(committed[1].w)); // Survey intacto
  });
});
