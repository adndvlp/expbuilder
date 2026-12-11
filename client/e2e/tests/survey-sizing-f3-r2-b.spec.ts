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

  test("H-03: keeps the opposite corner fixed on a rotated survey during live resize", async ({
    page,
  }, testInfo) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", { name: "Height", exact: true });

    // Tamaño explícito en ambos ejes para aislar la geometría de la rotación
    // del reflow del alto Auto (que mueve el offset durante el gesto).
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(520);

    // Rotar ~90° con el tirador de rotación (snap nativo de Konva): arrastrar
    // el rotater describiendo un arco de cuarto de círculo alrededor del
    // pivote real (posición absoluta del grupo) y ajuste fino al snap.
    await rotateSurveyQuarter(page);

    await expect
      .poll(() =>
        page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          return group ? Math.round(group.rotation()) : null;
        }),
      )
      .toBeGreaterThanOrEqual(80); // Survey claramente rotado (≈90°)

    // Reposicionar el Survey lejos de las guías de la escena (centro, bordes):
    // la conservación del punto opuesto se mide SIN el desplazamiento
    // justificado por snapping del commit.
    const rotatedBox = (await page.locator(SURVEY_BOX).boundingBox())!;
    await page.mouse.move(
      rotatedBox.x + rotatedBox.width / 2,
      rotatedBox.y + rotatedBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      rotatedBox.x + rotatedBox.width / 2 + 65,
      rotatedBox.y + rotatedBox.height / 2 + 52,
      { steps: 6 },
    );
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          if (!group) return false;
          // Lejos de las guías de la escena y con los 8 tiradores dentro
          // del stage (la caja rotada extiende ~400 px desde el centro).
          return (
            group.x() > 1400 &&
            group.x() < 1600 &&
            group.y() > 800 &&
            group.y() < 1000
          );
        }),
      )
      .toBe(true);

    // Punto opuesto medido mediante la transformación ABSOLUTA de Konva
    // (incluye offset, escala y rotación; H-07): no se re-convierte el ángulo.
    // Los ángulos exactos 0/30/45/90° están probados en las unitarias.
    const { fixedPoint, measureOpposite } = getFixedPointHelpers(page);

    const handles: Array<{
      anchor: string;
      deltaU: number;
      deltaV: number;
      opposite: { x: number; y: number };
      expectedWidthDelta: number | null;
      expectedHeightDelta: number | null;
    }> = [
      {
        anchor: "middle-right",
        deltaU: 150,
        deltaV: 0,
        opposite: { x: 0, y: 0.5 },
        expectedWidthDelta: 150,
        expectedHeightDelta: null,
      },
      {
        anchor: "middle-left",
        // Para el ancla izquierda, mover el puntero a lo largo de +u
        // (hacia afuera) reduce el ancho.
        deltaU: 150,
        deltaV: 0,
        opposite: { x: 1, y: 0.5 },
        expectedWidthDelta: -150,
        expectedHeightDelta: null,
      },
      {
        anchor: "top-center",
        // Para el ancla superior, mover el puntero a lo largo de +v reduce
        // el alto.
        deltaU: 0,
        deltaV: 150,
        opposite: { x: 0.5, y: 1 },
        expectedWidthDelta: null,
        expectedHeightDelta: -150,
      },
      {
        anchor: "bottom-right",
        deltaU: 100,
        deltaV: 100,
        opposite: { x: 0, y: 0 },
        expectedWidthDelta: 100,
        expectedHeightDelta: 100,
      },
    ];
    const metrics: Record<string, unknown> = { sceneScale: (await snapshot(page)).scale };
    for (const {
      anchor,
      deltaU,
      deltaV,
      opposite,
      expectedWidthDelta,
      expectedHeightDelta,
    } of handles) {
      const before = await snapshot(page);
      // Punto inicial ANTES de mouse.down (H-07), con el rect real.
      const beforePoint = await measureOpposite(opposite);
      // Desplazamiento del puntero en el marco local real del grupo.
      const pointerDelta = await page.evaluate(
        ({ deltaU, deltaV }) => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
          const radians = (group.rotation() * Math.PI) / 180;
          const cos = Math.cos(radians);
          const sin = Math.sin(radians);
          const logical = {
            x: deltaU * cos - deltaV * sin,
            y: deltaU * sin + deltaV * cos,
          };
          const scale = stage.scaleX();
          return { x: logical.x * scale, y: logical.y * scale };
        },
        { deltaU, deltaV },
      );

      let resized = false;
      let duringPoint: { x: number; y: number } | null = null;
      for (let attempt = 0; attempt < 4 && !resized; attempt++) {
        const handle = await handlePosition(page, anchor);
        await page.mouse.move(handle.x, handle.y);
        await page.mouse.down();
        await page.mouse.move(handle.x + 4, handle.y + 4, { steps: 2 });
        const engaged = await page.evaluate(() => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
          const tr = stage.findOne("Transformer");
          const anchor = tr?.getActiveAnchor() ?? "";
          const scale =
            anchor.includes("left") || anchor.includes("right")
              ? group.scaleX()
              : group.scaleY();
          return Math.abs(scale - 1) > 0.001;
        });
        if (!engaged) {
          await page.mouse.up();
          continue;
        }
        await page.mouse.move(
          handle.x + pointerDelta.x,
          handle.y + pointerDelta.y,
          { steps: 6 },
        );
        // Medición DURANTE el gesto, antes de mouse.up (H-12).
        duringPoint = await measureOpposite(opposite);


        await expect
          .poll(async () => {
            const state = await snapshot(page);
            const sel = await konvaSelectionMetrics(page);
            return (
              sel !== null &&
              Math.abs(sel.logicalWidth - state.box.offsetW) <= 2 &&
              Math.abs(sel.logicalHeight - state.box.offsetH) <= 2 &&
              state.rootCoversHost
            );
          })
          .toBe(true);
        await page.mouse.up();
        resized = true;
      }
      expect(resized, `gesto de ${anchor} no inició el transform`).toBe(true);
      // Invariancia exacta del punto opuesto (oráculo en las unitarias).
      expect(
        Math.hypot(
          duringPoint!.x - beforePoint.x,
          duringPoint!.y - beforePoint.y,
        ),
        `punto opuesto de ${anchor} durante el gesto`,
      ).toBeLessThan(2);
      // H-16: dirección y magnitud del cambio, medidas durante el gesto.
      const duringSel = await konvaSelectionMetrics(page);
      expect(duringSel).not.toBeNull();
      if (expectedWidthDelta !== null) {
        const actualW =
          (duringSel!.logicalWidth ?? 0) - before.box.offsetW;
        expect(
          Math.abs(actualW - expectedWidthDelta),
          `magnitud del ancho (${anchor})`,
        ).toBeLessThanOrEqual(15);
        expect(
          Math.sign(actualW),
          `dirección del ancho (${anchor})`,
        ).toBe(Math.sign(expectedWidthDelta));
      }
      if (expectedHeightDelta !== null) {
        const actualH =
          (duringSel!.logicalHeight ?? 0) - before.box.offsetH;
        expect(
          Math.abs(actualH - expectedHeightDelta),
          `magnitud del alto (${anchor})`,
        ).toBeLessThanOrEqual(15);
        expect(
          Math.sign(actualH),
          `dirección del alto (${anchor})`,
        ).toBe(Math.sign(expectedHeightDelta));
      }

      // Tras el commit: la caja re-renderizada conserva el mismo punto de
      // escena (local del nodo ya con las nuevas dimensiones). Verificar el
      // eje ACTIVO de cada tirador.
      await expect
        .poll(async () => {
          const box = (await snapshot(page)).box;
          return anchor.includes("left") || anchor.includes("right")
            ? box.offsetW
            : box.offsetH;
        })
        .not.toBe(
          anchor.includes("left") || anchor.includes("right")
            ? before.box.offsetW
            : before.box.offsetH,
        );
      const committed = await snapshot(page);
      const afterPoint = await measureOpposite(opposite);
      expect(
        Math.hypot(afterPoint.x - beforePoint.x, afterPoint.y - beforePoint.y),
        `punto opuesto de ${anchor} tras el commit`,
      ).toBeLessThan(2);
      metrics[anchor] = {
        before: before.box,
        committed: committed.box,
        beforePoint,
        duringPoint,
        afterPoint,
        rotation: await page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          return group ? group.rotation() : null;
        }),
      };
      // Rotación preservada y configuración coherente.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const group = window.Konva.stages[0].findOne("#survey-1");
            return group ? Math.round(group.rotation()) : null;
          }),
        )
        .toBeGreaterThanOrEqual(80);
      expect(Number(await width.inputValue())).toBe(committed.box.offsetW);
      expect(Number(await height.inputValue())).toBe(committed.box.offsetH);
    }

    await attachSurveyMetrics(testInfo, page, "survey-gesture-rotated", metrics);
  });
});
