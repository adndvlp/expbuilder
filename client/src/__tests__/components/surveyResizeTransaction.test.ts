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

describe("clampSurveyTransformBox multi-frame stability (H-01)", () => {
  it("keeps the minimum clamp exact across consecutive transformed frames", () => {
    // H-01: el factor es estable (capturado al inicio, p. ej. escala de la
    // escena); el oldBox de cada frame ya viene transformado y NO debe
    // recalcular el factor (el cálculo antiguo derivaba 280→221).
    const factor = 89.65625 / 302;
    const minWidth = 280 * factor;
    const minHeight = 160 * factor;
    let oldBox = {
      x: 100,
      y: 200,
      width: 760 * factor,
      height: 520 * factor,
      rotation: 0,
    };
    for (let frame = 0; frame < 4; frame++) {
      const shrunk = {
        x: oldBox.x,
        y: oldBox.y,
        width: 40, // muy por debajo del mínimo lógico en px de stage
        height: 40,
        rotation: 0,
      };
      const next = clampSurveyTransformBox(
        oldBox,
        oldBox,
        shrunk,
        "bottom-right",
        DESIGN_SIZE,
        factor,
      );
      expect(next.width).toBeCloseTo(minWidth, 5);
      expect(next.height).toBeCloseTo(minHeight, 5);
      oldBox = next;
    }
  });

  it("keeps the maximum clamp exact across consecutive transformed frames", () => {
    const factor = 89.65625 / 302;
    const maxWidth = DESIGN_SIZE.width * factor;
    const maxHeight = DESIGN_SIZE.height * factor;
    let oldBox = {
      x: 100,
      y: 200,
      width: 760 * factor,
      height: 520 * factor,
      rotation: 0,
    };
    for (let frame = 0; frame < 4; frame++) {
      const grown = {
        x: oldBox.x,
        y: oldBox.y,
        width: 5000, // muy por encima del máximo lógico en px de stage
        height: 5000,
        rotation: 0,
      };
      const next = clampSurveyTransformBox(
        oldBox,
        oldBox,
        grown,
        "bottom-right",
        DESIGN_SIZE,
        factor,
      );
      expect(next.width).toBeCloseTo(maxWidth, 5);
      expect(next.height).toBeCloseTo(maxHeight, 5);
      oldBox = next;
    }
  });
});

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

describe("resolveAxisValue shared normalization (H-04)", () => {
  it("treats valid numeric strings as explicit sizes", () => {
    expect(resolveAxisValue("760", "survey_width", DESIGN_SIZE)).toBe(760);
    expect(resolveAxisValue(" 520.4 ", "survey_height", DESIGN_SIZE)).toBe(520);
  });

  it("treats invalid or absent values as Auto", () => {
    for (const invalid of [undefined, null, "", "  ", "Auto", false, 0, -10, NaN, Infinity]) {
      expect(resolveAxisValue(invalid, "survey_width", DESIGN_SIZE)).toBeNull();
    }
  });

  it("clamps out-of-range values with the shared rules", () => {
    expect(resolveAxisValue(1, "survey_width", DESIGN_SIZE)).toBe(280);
    expect(resolveAxisValue(99999, "survey_height", DESIGN_SIZE)).toBe(1450);
  });

  it("unwraps persisted {source, value} entries", () => {
    expect(
      resolveAxisValue({ source: "typed", value: 760 }, "survey_width", DESIGN_SIZE),
    ).toBe(760);
    expect(
      resolveAxisValue({ source: "typed", value: "520" }, "survey_height", DESIGN_SIZE),
    ).toBe(520);
    expect(resolveAxisValue({ source: "none" }, "survey_width", DESIGN_SIZE)).toBeNull();
  });
});

describe("computeGestureFrame Auto-axis coherence (H-04/H-10)", () => {
  const viewport = DESIGN_SIZE;

  it("does not convert an unchanged Auto height with a corner handle and horizontal-only movement", () => {
    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 392 }),
      "bottom-right",
      760,
      null,
    );
    const frame = computeGestureFrame(snapshot, 900 / 760, 1, viewport);
    expect(frame.width).toBe(900);
    expect(frame.height).toBeNull(); // sin cambio efectivo → sin valor
    expect(frame.overlayWidth).toBe(900);
    expect(frame.overlayHeight).toBeNull(); // Auto conservado
    expect(frame.unchanged).toBe(false);
  });

  it("does not convert an unchanged Auto width with a corner handle and vertical-only movement", () => {
    const snapshot = captureGestureSnapshot(
      node({ width: 620, height: 392 }),
      "bottom-right",
      null,
      null,
    );
    const frame = computeGestureFrame(snapshot, 1, 600 / 392, viewport);
    expect(frame.width).toBeNull();
    expect(frame.overlayWidth).toBeNull();
    expect(frame.height).toBe(600);
    expect(frame.overlayHeight).toBe(600);
  });

  it("keeps an explicit axis at its original value when the corner drag only moves the other axis", () => {
    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 520 }),
      "bottom-right",
      760,
      520,
    );
    const frame = computeGestureFrame(snapshot, 900 / 760, 1, viewport);
    expect(frame.overlayWidth).toBe(900);
    expect(frame.overlayHeight).toBe(520); // explícito original, sin cambios
  });

  it("detects a drag that returns to the initial size as unchanged", () => {
    const snapshot = captureGestureSnapshot(node(), "bottom-right", 760, 520);
    const frame = computeGestureFrame(snapshot, 1, 1, viewport);
    expect(frame.unchanged).toBe(true);
    expect(frame.width).toBeNull();
    expect(frame.height).toBeNull();
    expect(frame.overlayWidth).toBe(760);
    expect(frame.overlayHeight).toBe(520);
  });

  it("keeps the overlay coherent with the final commit detection", () => {
    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 392 }),
      "bottom-right",
      760,
      null,
    );
    const barelyChanged = computeGestureFrame(
      snapshot,
      760.3 / 760,
      392.2 / 392,
      viewport,
    );
    expect(barelyChanged.unchanged).toBe(true);
    expect(barelyChanged.overlayWidth).toBe(760);
    expect(barelyChanged.overlayHeight).toBeNull();
  });

  it("H-10: does not clamp an Auto axis below the minimum without effective movement", () => {
    // Caso de la auditoría: ancho explícito 760, alto Auto MEDIDO en 140
    // (inferior al mínimo), ancla bottom-right, sin movimiento (escalas 1).
    // No debe devolver overlayHeight=160 ni unchanged=false.
    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 140 }),
      "bottom-right",
      760,
      null,
    );
    const frame = computeGestureFrame(snapshot, 1, 1, viewport);
    expect(frame.height).toBeNull();
    expect(frame.overlayHeight).toBeNull();
    expect(frame.unchanged).toBe(true);
  });

  it("H-10: only clamps the axis that actually changed below the minimum", () => {
    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 140 }),
      "bottom-right",
      760,
      null,
    );
    // Movimiento exclusivo horizontal: el alto natural (140 < 160) NO se
    // convierte en explícito.
    const frame = computeGestureFrame(snapshot, 2, 1, viewport);
    expect(frame.width).toBe(1520);
    expect(frame.overlayWidth).toBe(1520);
    expect(frame.height).toBeNull();
    expect(frame.overlayHeight).toBeNull();
    expect(frame.unchanged).toBe(false);

    // Movimiento vertical efectivo: el alto se limita al mínimo SOLO ahora.
    const vertical = computeGestureFrame(snapshot, 1, 2, viewport);
    expect(vertical.width).toBeNull();
    expect(vertical.height).toBe(280); // 140*2 = 280 (>= 160, sin clamp)
    expect(vertical.overlayHeight).toBe(280);
  });
});

describe("clamp + computeGestureFrame composition (H-13)", () => {
  const viewport = DESIGN_SIZE;

  it("exact audit repro: width-only corner drag keeps an unchanged below-min Auto height", () => {
    const original = { x: 100, y: 100, width: 760, height: 140, rotation: 0 };
    const proposed = { ...original, width: 900 };
    const clamped = clampSurveyTransformBox(
      original,
      original,
      proposed,
      "bottom-right",
      viewport,
      1,
    );
    // El alto no se movió: NO se aplica el mínimo (se conserva 140).
    expect(clamped).toEqual({ x: 100, y: 100, width: 900, height: 140, rotation: 0 });

    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 140 }),
      "bottom-right",
      760,
      null,
    );
    const frame = computeGestureFrame(
      snapshot,
      clamped.width / 760,
      clamped.height / 140,
      viewport,
    );
    expect(frame.width).toBe(900);
    expect(frame.height).toBeNull();
    expect(frame.overlayWidth).toBe(900);
    expect(frame.overlayHeight).toBeNull(); // Auto sin modificación
    expect(frame.unchanged).toBe(false);
  });

  it("symmetric case: vertical-only movement keeps an unchanged below-min Auto width", () => {
    const original = { x: 100, y: 100, width: 140, height: 520, rotation: 0 };
    const proposed = { ...original, height: 700 };
    const clamped = clampSurveyTransformBox(
      original,
      original,
      proposed,
      "bottom-right",
      viewport,
      1,
    );
    expect(clamped).toEqual({ x: 100, y: 100, width: 140, height: 700, rotation: 0 });

    const snapshot = captureGestureSnapshot(
      node({ width: 140, height: 520 }),
      "bottom-right",
      null,
      520,
    );
    const frame = computeGestureFrame(
      snapshot,
      clamped.width / 140,
      clamped.height / 520,
      viewport,
    );
    expect(frame.width).toBeNull();
    expect(frame.overlayWidth).toBeNull(); // Width Auto sin modificación
    expect(frame.height).toBe(700);
    expect(frame.overlayHeight).toBe(700);
    expect(frame.unchanged).toBe(false);
  });

  it("return to the initial geometry leaves both axes unchanged", () => {
    const original = { x: 100, y: 100, width: 760, height: 140, rotation: 0 };
    const clamped = clampSurveyTransformBox(
      original,
      original,
      { ...original },
      "bottom-right",
      viewport,
      1,
    );
    expect(clamped).toEqual(original);

    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 140 }),
      "bottom-right",
      760,
      null,
    );
    const frame = computeGestureFrame(snapshot, 1, 1, viewport);
    expect(frame.unchanged).toBe(true);
    expect(frame.overlayWidth).toBe(760);
    expect(frame.overlayHeight).toBeNull();
  });

  it("H-17 exact audit repro: returning to the initial dimension restores Auto", () => {
    // Secuencia multi-frame real: mover el alto a 220 y REGRESAR a 140
    // (Auto bajo el mínimo). El segundo fotograma debe devolver 140 y la
    // escala hacia computeGestureFrame permanece en 1 (unchanged).
    const start = { x: 100, y: 100, width: 760, height: 140, rotation: 0 };
    const moved = clampSurveyTransformBox(
      start,
      start,
      { ...start, height: 220 },
      "bottom-right",
      viewport,
      1,
    );
    expect(moved.height).toBe(220);

    const returned = clampSurveyTransformBox(
      start, // referencia estable del INICIO
      moved, // oldBox del fotograma previo (ya transformado)
      { ...start }, // propuesta de regreso al origen
      "bottom-right",
      viewport,
      1,
      { horizontal: false, vertical: false }, // sin movimiento AHORA
      { horizontal: false, vertical: true }, // pero el alto SÍ se movió antes
    );
    expect(returned.height).toBe(140); // recupera el valor original (Auto)

    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 140 }),
      "bottom-right",
      760,
      null,
    );
    const frame = computeGestureFrame(
      snapshot,
      returned.width / 760,
      returned.height / 140,
      viewport,
    );
    expect(frame.width).toBeNull();
    expect(frame.height).toBeNull();
    expect(frame.overlayWidth).toBe(760);
    expect(frame.overlayHeight).toBeNull(); // Height Auto conservado
    expect(frame.unchanged).toBe(true);
  });

  it("H-17 symmetric: returning the Auto width to its below-min origin restores Auto", () => {
    const start = { x: 100, y: 100, width: 140, height: 520, rotation: 0 };
    const moved = clampSurveyTransformBox(
      start,
      start,
      { ...start, width: 300 },
      "bottom-right",
      viewport,
      1,
    );
    expect(moved.width).toBe(300);
    const returned = clampSurveyTransformBox(
      start,
      moved,
      { ...start },
      "bottom-right",
      viewport,
      1,
      { horizontal: false, vertical: false },
      { horizontal: true, vertical: false },
    );
    expect(returned.width).toBe(140);

    const snapshot = captureGestureSnapshot(
      node({ width: 140, height: 520 }),
      "bottom-right",
      null,
      520,
    );
    const frame = computeGestureFrame(
      snapshot,
      returned.width / 140,
      returned.height / 520,
      viewport,
    );
    expect(frame.width).toBeNull();
    expect(frame.overlayWidth).toBeNull();
    expect(frame.height).toBeNull();
    expect(frame.overlayHeight).toBe(520);
    expect(frame.unchanged).toBe(true);
  });

  it("H-17: one axis returning to origin while the other keeps an effective change", () => {
    const start = { x: 100, y: 100, width: 760, height: 140, rotation: 0 };
    // El ancho sigue movido (900) y el alto regresa al origen (140).
    const returned = clampSurveyTransformBox(
      start,
      { ...start, width: 900, height: 220 },
      { ...start, width: 900, height: 140 },
      "bottom-right",
      viewport,
      1,
      { horizontal: true, vertical: false }, // el ancho sigue movido
      { horizontal: true, vertical: true }, // el alto se movió antes
    );
    expect(returned.width).toBe(900);
    expect(returned.height).toBe(140); // Auto restaurado

    const snapshot = captureGestureSnapshot(
      node({ width: 760, height: 140 }),
      "bottom-right",
      760,
      null,
    );
    const frame = computeGestureFrame(
      snapshot,
      returned.width / 760,
      returned.height / 140,
      viewport,
    );
    expect(frame.width).toBe(900);
    expect(frame.overlayWidth).toBe(900);
    expect(frame.height).toBeNull();
    expect(frame.overlayHeight).toBeNull();
    expect(frame.unchanged).toBe(false);
  });

  it("still clamps an axis the user actually moved below the minimum", () => {
    const original = { x: 100, y: 100, width: 300, height: 140, rotation: 0 };
    const proposed = { ...original, height: 90 };
    const clamped = clampSurveyTransformBox(
      original,
      original,
      proposed,
      "bottom-right",
      viewport,
      1,
    );
    expect(clamped.height).toBe(160); // movimiento real → límite aplicado
    expect(clamped.width).toBe(300);
  });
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
