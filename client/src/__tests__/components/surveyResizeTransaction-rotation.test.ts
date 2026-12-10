import { describe, expect, it } from "vitest";
import {
  captureGestureSnapshot,
  clampSurveyTransformBox,
  computeGestureFrame,
  oppositeAnchorPoint,
  resolveAxisValue,
  resolveGestureAxes,
} from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/surveyResizeTransaction";
import type { HtmlSceneNode } from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/sceneModel";
import { DESIGN_SIZE } from "../../../../shared/dynamic-layout/scene";

function node(overrides: Partial<HtmlSceneNode> = {}): HtmlSceneNode {
  return {
    id: "survey-1",
    type: "SurveyComponent",
    x: 1000,
    y: 700,
    left: 620,
    top: 440,
    width: 760,
    height: 520,
    rotation: 0,
    zIndex: 0,
    component: { id: "survey-1", type: "SurveyComponent" } as any,
    previewViewport: DESIGN_SIZE,
    ...overrides,
  };
}
function independentOppositePoint(
  box: { x: number; y: number; width: number; height: number; rotation: number },
  anchor: string,
  localY: "min" | "mid" = "mid",
): { x: number; y: number } {
  const horizontal = anchor.endsWith("right")
    ? 1
    : anchor.endsWith("left")
      ? -1
      : 0;
  const vertical = anchor.startsWith("bottom")
    ? 1
    : anchor.startsWith("top")
      ? -1
      : 0;
  const rad = box.rotation; // radianes
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localX =
    horizontal === -1 ? box.width : horizontal === 1 ? 0 : box.width / 2;
  const localYv =
    vertical === -1
      ? box.height
      : vertical === 1
        ? 0
        : localY === "min"
          ? 0
          : box.height / 2;
  return {
    x: box.x + localX * cos - localYv * sin,
    y: box.y + localX * sin + localYv * cos,
  };
}

describe("clampSurveyTransformBox rotation geometry (H-03/H-07)", () => {
  // H-07: las cajas del Transformer llevan la rotación en RADIANES.
  const angles = [0, Math.PI / 6, Math.PI / 4, Math.PI / 2];

  it.each(angles)(
    "keeps the opposite edge fixed for lateral and vertical anchors at %f rad",
    (angle) => {
      const factor = 0.5;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const oldBox = {
        x: 120,
        y: 80,
        width: 760 * factor,
        height: 520 * factor,
        rotation: angle,
      };
      for (const anchor of ["middle-left", "middle-right", "top-center", "bottom-center"]) {
        const lateral = anchor === "middle-left" || anchor === "middle-right";
        const newW = lateral ? oldBox.width - 40 : oldBox.width;
        const newH = lateral ? oldBox.height : oldBox.height - 40;
        // newBox anclado como Konva (borde opuesto fijo, incluida rotación).
        const dw = oldBox.width - newW;
        const dh = oldBox.height - newH;
        const horizontal = anchor.endsWith("right") ? 1 : anchor.endsWith("left") ? -1 : 0;
        const vertical = anchor.startsWith("bottom") ? 1 : anchor.startsWith("top") ? -1 : 0;
        const anchored = {
          x: oldBox.x + (horizontal === -1 ? dw * cos : 0) - (vertical === -1 ? dh * sin : 0),
          y: oldBox.y + (horizontal === -1 ? dw * sin : 0) + (vertical === -1 ? dh * cos : 0),
          width: newW,
          height: newH,
          rotation: angle,
        };
        const next = clampSurveyTransformBox(
          oldBox,
          oldBox,
          anchored,
          anchor,
          DESIGN_SIZE,
          factor,
        );
        // Oráculo independiente: trigonometría directa.
        const before = independentOppositePoint(oldBox, anchor);
        const after = independentOppositePoint(next, anchor);
        expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(
          1e-6,
        );
      }
    },
  );

  it.each(angles)(
    "keeps the opposite corner fixed for corner anchors at %f rad",
    (angle) => {
      const factor = 0.5;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const oldBox = {
        x: 120,
        y: 80,
        width: 760 * factor,
        height: 520 * factor,
        rotation: angle,
      };
      for (const anchor of ["top-left", "top-right", "bottom-left", "bottom-right"]) {
        const newW = oldBox.width + 30;
        const newH = oldBox.height + 30;
        const dw = oldBox.width - newW;
        const dh = oldBox.height - newH;
        const horizontal = anchor.endsWith("right") ? 1 : anchor.endsWith("left") ? -1 : 0;
        const vertical = anchor.startsWith("bottom") ? 1 : anchor.startsWith("top") ? -1 : 0;
        const anchored = {
          x: oldBox.x + (horizontal === -1 ? dw * cos : 0) - (vertical === -1 ? dh * sin : 0),
          y: oldBox.y + (horizontal === -1 ? dw * sin : 0) + (vertical === -1 ? dh * cos : 0),
          width: newW,
          height: newH,
          rotation: angle,
        };
        const next = clampSurveyTransformBox(
          oldBox,
          oldBox,
          anchored,
          anchor,
          DESIGN_SIZE,
          factor,
        );
        const before = independentOppositePoint(oldBox, anchor);
        const after = independentOppositePoint(next, anchor);
        expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(
          1e-6,
        );
      }
    },
  );

  it.each(angles)(
    "keeps the opposite point fixed when the clamp engages at %f rad",
    (angle) => {
      // El clamp corrige el tamaño respecto al newBox de Konva: el borde
      // opuesto debe seguir fijo también bajo clamp.
      const factor = 1;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const oldBox = {
        x: 120,
        y: 80,
        width: 760,
        height: 520,
        rotation: angle,
      };
      for (const anchor of ["middle-left", "top-center", "top-left"]) {
        const lateral = anchor === "middle-left";
        const newW = lateral ? 100 : oldBox.width; // bajo el mínimo
        const newH = lateral ? oldBox.height : 60; // bajo el mínimo
        const dw = oldBox.width - newW;
        const dh = oldBox.height - newH;
        const horizontal = anchor.endsWith("right") ? 1 : anchor.endsWith("left") ? -1 : 0;
        const vertical = anchor.startsWith("bottom") ? 1 : anchor.startsWith("top") ? -1 : 0;
        const anchored = {
          x: oldBox.x + (horizontal === -1 ? dw * cos : 0) - (vertical === -1 ? dh * sin : 0),
          y: oldBox.y + (horizontal === -1 ? dw * sin : 0) + (vertical === -1 ? dh * cos : 0),
          width: newW,
          height: newH,
          rotation: angle,
        };
        const next = clampSurveyTransformBox(
          oldBox,
          oldBox,
          anchored,
          anchor,
          DESIGN_SIZE,
          factor,
        );
        const before = independentOppositePoint(oldBox, anchor);
        const after = independentOppositePoint(next, anchor);
        expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(
          1e-6,
        );
      }
    },
  );
});
describe("oppositeAnchorPoint angular units (H-07)", () => {
  it("uses radians directly", () => {
    const box = { x: 100, y: 100, width: 760, height: 520, rotation: Math.PI / 2 };
    const point = oppositeAnchorPoint(box, "middle-left");
    // Punto derecho-medio (760, 260) con el marco rotado 90°:
    // x = 100 - 260 = -160; y = 100 + 760 = 860.
    expect(point.x).toBeCloseTo(-160, 6);
    expect(point.y).toBeCloseTo(860, 6);
  });
});
