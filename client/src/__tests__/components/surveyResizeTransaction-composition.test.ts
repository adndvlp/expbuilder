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
