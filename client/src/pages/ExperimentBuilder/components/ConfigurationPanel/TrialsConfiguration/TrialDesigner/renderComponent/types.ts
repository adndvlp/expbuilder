import type React from "react";
import type { CanvasGuide } from "../editorGuides";
import type { SnapHandlers } from "../snapKonvaNode";
import type { HtmlSceneMetrics } from "../experimentalScene/sceneModel";
import type { SurveyResizeOverlay } from "../experimentalScene/surveyResizeTransaction";
import type { PreviewViewport, TrialComponent } from "../types";

export type RenderComponentProps = {
  comp: TrialComponent;
  setComponents: React.Dispatch<React.SetStateAction<TrialComponent[]>>;
  toJsPsychCoords: (x: number, y: number) => { x: number; y: number };
  selectedId: string | null;
  selectedIds?: string[];
  onAutoSave: ((config: any) => void) | undefined;
  generateConfigFromComponents: (
    comps: TrialComponent[],
  ) => Record<string, any>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  components: TrialComponent[];
  uploadedFiles?: any[];
  previewViewport?: PreviewViewport;
  htmlSceneMetrics?: HtmlSceneMetrics;
  setActiveDomId?: React.Dispatch<React.SetStateAction<string | null>>;
  editingTextId?: string | null;
  onEditTextStart?: (id: string) => void;
  onRecordHistory?: () => void;
  shouldSkipMutation?: () => boolean;
  onSnap?: SnapHandlers["onSnap"];
  onGuidesChange?: (guides: CanvasGuide[]) => void;
  onResizeOverlayChange?: (overlay: SurveyResizeOverlay | null) => void;
};
