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
/**
 * Oráculo INDEPENDIENTE del helper de producción (H-07): trigonometría directa
 * para el punto del borde/esquina opuesto al ancla en el marco rotado.
 * `rotation` en RADIANES (boxes del Transformer de Konva).
 */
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

describe("resolveGestureAxes", () => {
  it.each([
    ["top-left", { horizontal: -1, vertical: -1 }],
    ["top-center", { horizontal: 0, vertical: -1 }],
    ["top-right", { horizontal: 1, vertical: -1 }],
    ["middle-left", { horizontal: -1, vertical: 0 }],
    ["middle-right", { horizontal: 1, vertical: 0 }],
    ["bottom-left", { horizontal: -1, vertical: 1 }],
    ["bottom-center", { horizontal: 0, vertical: 1 }],
    ["bottom-right", { horizontal: 1, vertical: 1 }],
  ] as const)("maps the %s handle to the active axes", (anchor, expected) => {
    expect(resolveGestureAxes(anchor)).toEqual(expected);
  });

  it("maps an unknown anchor to no active axis", () => {
    expect(resolveGestureAxes("")).toEqual({ horizontal: 0, vertical: 0 });
  });
});
describe("clampSurveyTransformBox", () => {
  const oldBox = { x: 100, y: 200, width: 760, height: 520, rotation: 0 };

  it("keeps the left edge fixed when dragging from the right handle", () => {
    const box = clampSurveyTransformBox(
      oldBox,
      oldBox,
      { x: 100, y: 200, width: 900, height: 520, rotation: 0 },
      "middle-right",
      DESIGN_SIZE,
    );
    expect(box).toEqual({ ...oldBox, width: 900 });
  });

  it("keeps the right edge fixed when dragging from the left handle", () => {
    // newBox de Konva ya ancla el borde derecho: x = 100 + 760 - 500.
    const anchored = { x: 100 + 760 - 500, y: 200, width: 500, height: 520, rotation: 0 };
    const box = clampSurveyTransformBox(
      oldBox,
      oldBox,
      anchored,
      "middle-left",
      DESIGN_SIZE,
    );
    expect(box.x).toBe(360);
    expect(box.width).toBe(500);
  });

  it("keeps the top edge fixed when dragging from the bottom handle", () => {
    const box = clampSurveyTransformBox(
      oldBox,
      oldBox,
      { x: 100, y: 200, width: 760, height: 700, rotation: 0 },
      "bottom-center",
      DESIGN_SIZE,
    );
    expect(box.y).toBe(200);
    expect(box.height).toBe(700);
  });

  it("keeps the bottom edge fixed when dragging from the top handle", () => {
    // newBox de Konva ya ancla el borde inferior: y = 200 + 520 - 700.
    const anchored = { x: 100, y: 20, width: 760, height: 700, rotation: 0 };
    const box = clampSurveyTransformBox(
      oldBox,
      oldBox,
      anchored,
      "top-center",
      DESIGN_SIZE,
    );
    expect(box.y).toBe(20);
    expect(box.height).toBe(700);
  });

  it("clamps active axes to the survey minimums and scene maximums", () => {
    const below = clampSurveyTransformBox(
      oldBox,
      oldBox,
      { x: 100, y: 200, width: 100, height: 90, rotation: 0 },
      "bottom-right",
      DESIGN_SIZE,
    );
    expect(below.width).toBe(280);
    expect(below.height).toBe(160);
    expect(below.x).toBe(100); // borde izquierdo fijo
    expect(below.y).toBe(200); // borde superior fijo

    const above = clampSurveyTransformBox(
      oldBox,
      oldBox,
      { x: 100, y: 200, width: 4000, height: 4000, rotation: 0 },
      "bottom-right",
      DESIGN_SIZE,
    );
    expect(above.width).toBe(DESIGN_SIZE.width);
    expect(above.height).toBe(DESIGN_SIZE.height);
  });

  it("lets the inactive axis follow the current node box (reflow natural)", () => {
    // El eje inactivo sigue la caja ACTUAL del nodo (oldBox = reflow).
    const lateral = clampSurveyTransformBox(
      { x: 100, y: 200, width: 760, height: 328, rotation: 0 },
      { x: 100, y: 200, width: 760, height: 328, rotation: 0 },
      { x: 100, y: 200, width: 300, height: 328, rotation: 0 },
      "middle-right",
      DESIGN_SIZE,
    );
    expect(lateral.height).toBe(328); // el tirador lateral no fija el alto
    expect(lateral.width).toBe(300);

    const vertical = clampSurveyTransformBox(
      { x: 100, y: 200, width: 700, height: 520, rotation: 0 },
      { x: 100, y: 200, width: 700, height: 520, rotation: 0 },
      { x: 100, y: 200, width: 700, height: 700, rotation: 0 },
      "top-center",
      DESIGN_SIZE,
    );
    expect(vertical.width).toBe(700); // el tirador superior no fija el ancho
    expect(vertical.height).toBe(700);
  });

  it("H-09 repro: keeps the Auto-axis center during reflow", () => {
    // Auditoría: ancla middle-right, ancho 760→420, alto Auto 392→492 con el
    // nodo ya centrado (y=50). Centro inicial y final: 296.
    const oldBox = { x: 100, y: 50, width: 760, height: 492, rotation: 0 };
    const newBox = { ...oldBox, width: 420 };
    const box = clampSurveyTransformBox(
      oldBox,
      oldBox,
      newBox,
      "middle-right",
      DESIGN_SIZE,
    );
    expect(box.y).toBe(50);
    expect(box.height).toBe(492);
    expect(box.y + box.height / 2).toBe(296);
  });

  it("H-09 repro: keeps the Auto-width center during reflow", () => {
    // Caso simétrico: ancla bottom-center, alto activo, ancho Auto en reflow.
    const oldBox = { x: 60, y: 100, width: 820, height: 392, rotation: 0 };
    const newBox = { ...oldBox, height: 300 };
    const box = clampSurveyTransformBox(
      oldBox,
      oldBox,
      newBox,
      "bottom-center",
      DESIGN_SIZE,
    );
    expect(box.x).toBe(60);
    expect(box.width).toBe(820);
    expect(box.x + box.width / 2).toBe(470);
  });

  it("H-07 exact repro: keeps the opposite right-top point at rotation=pi/4", () => {
    // Caja inicial 100,100 760x520, rotación π/4 (RADIANES), ancla
    // middle-left, ancho final 500, escala de escena 1. El punto derecho
    // superior debe conservarse en (637.40115, 637.40115).
    const reference = {
      x: 100,
      y: 100,
      width: 760,
      height: 520,
      rotation: Math.PI / 4,
    };
    const shrink = reference.width - 500;
    const cos = Math.cos(Math.PI / 4);
    const sin = Math.sin(Math.PI / 4);
    const anchored = {
      x: reference.x + shrink * cos,
      y: reference.y + shrink * sin,
      width: 500,
      height: 520,
      rotation: Math.PI / 4,
    };
    const next = clampSurveyTransformBox(
      reference,
      reference,
      anchored,
      "middle-left",
      DESIGN_SIZE,
      1,
    );
    const before = independentOppositePoint(reference, "middle-left", "min");
    const after = independentOppositePoint(next, "middle-left", "min");
    expect(before.x).toBeCloseTo(637.40115, 4);
    expect(before.y).toBeCloseTo(637.40115, 4);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(
      1e-6,
    );
  });

  it("preserves rotation on the returned box", () => {
    const box = clampSurveyTransformBox(
      { x: 100, y: 100, width: 400, height: 300, rotation: Math.PI / 4 },
      { x: 100, y: 100, width: 400, height: 300, rotation: Math.PI / 4 },
      { x: 120, y: 120, width: 200, height: 150, rotation: Math.PI / 4 },
      "bottom-right",
      DESIGN_SIZE,
      1,
    );
    expect(box.rotation).toBe(Math.PI / 4);
  });
});
