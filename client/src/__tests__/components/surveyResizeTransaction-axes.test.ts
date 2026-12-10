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
