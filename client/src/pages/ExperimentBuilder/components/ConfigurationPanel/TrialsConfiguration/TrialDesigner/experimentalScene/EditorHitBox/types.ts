import type { PreviewViewport, TrialComponent } from "../../types";
import type { SnapHandlers } from "../../snapKonvaNode";
import type { HtmlSceneNodeMetric } from "../sceneModel";
import type { SurveyResizeOverlay } from "../surveyResizeTransaction";

export type EditorHitBoxProps = SnapHandlers & {
  shapeProps: TrialComponent;
  previewViewport?: PreviewViewport;
  isSelected: boolean;
  onSelect: () => void;
  onChange: (newAttrs: any) => void;
  onActivateDom?: () => void;
  onEditText?: () => void;
  metric?: HtmlSceneNodeMetric;
  onResizeOverlayChange?: (overlay: SurveyResizeOverlay | null) => void;
  /** Cierre seguro de la transacción (estado congelado del rect, refs). */
  onGestureClosed?: () => void;
  /** Ejes EFECTIVAMENTE modificados del gesto (H-13/H-15). */
  onEffectiveAxesChange?: (axes: {
    horizontal: boolean;
    vertical: boolean;
  }) => void;
};
