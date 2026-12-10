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
