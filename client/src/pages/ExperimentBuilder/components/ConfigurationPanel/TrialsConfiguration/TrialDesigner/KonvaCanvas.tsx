import React from "react";
import { ComponentType, TrialComponent, PreviewViewport } from "./types";
import type { ExperimentAppearance } from "../../../../appearance";
import { Stage, Layer, Rect, Group } from "react-konva";
import type Konva from "konva";
import type { CsvRow } from "../Csv/useCsvData";
import AlignmentGuidesLayer from "./AlignmentGuidesLayer";
import ExperimentalHtmlSceneLayer from "./experimentalScene/ExperimentalHtmlSceneLayer";
import { HtmlSceneMetrics } from "./experimentalScene/sceneModel";
import { CanvasGuide } from "./editorGuides";
import TextEditingOverlay from "./TextEditingOverlay";
import CanvasBackdrop from "./KonvaCanvas/CanvasBackdrop";
import { findTopComponentAtPoint } from "./KonvaCanvas/hitTesting";
import { createViewportGrid } from "./editorGrid";
import ViewportGridOverlay from "./ViewportGridOverlay";
import {
  DESIGN_SIZE,
  fitScene,
} from "../../../../../../../../shared/dynamic-layout/scene";
import type { SurveyResizeOverlay } from "./experimentalScene/surveyResizeTransaction";

// Extra canvas space (in stage coords) so Transformer handles at node edges
// are never clipped by the canvas boundary.
export const HANDLE_PAD = 10;

export type CanvasContextMenuRequest = {
  clientX: number;
  clientY: number;
  canvasX: number;
  canvasY: number;
  componentId: string | null;
};

type Props = {
  onCanvasPointerDown?: (
    event: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => void;
  gridEnabled?: boolean;
  onCanvasDragStart?: (event: Konva.KonvaEventObject<DragEvent>) => void;
  onCanvasDragEnd?: () => void;
  onCanvasDragCancel?: () => void;
  canvasContainerRef: React.RefObject<HTMLDivElement | null>;
  CANVAS_WIDTH: number;
  CANVAS_HEIGHT: number;
  stageScale: number;
  viewportWidth?: number;
  viewportHeight?: number;
  onDrop: (
    e: React.DragEvent<Element>,
    fileUrl: string,
    type: ComponentType,
  ) => void;
  stageRef: React.RefObject<Konva.Stage | null>;
  selectedId: string | null;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  components: TrialComponent[];
  uploadedFiles?: any[];
  csvPreviewRow?: CsvRow;
  activeGuides: CanvasGuide[];
  onGuidesChange: (guides: CanvasGuide[]) => void;
  editingTextId: string | null;
  onCommitTextEdit: (id: string, text: string) => void;
  onCancelTextEdit: () => void;
  onCanvasContextMenu: (request: CanvasContextMenuRequest) => void;
  onRenderComponent: (
    comp: TrialComponent,
    metrics: HtmlSceneMetrics,
    setActiveDomId: React.Dispatch<React.SetStateAction<string | null>>,
    onResizeOverlayChange?: (overlay: SurveyResizeOverlay | null) => void,
  ) => React.ReactNode;
  previewViewport: PreviewViewport;
  appearance: ExperimentAppearance;
};

function KonvaCanvas({
  onCanvasPointerDown,
  gridEnabled = true,
  onCanvasDragStart,
  onCanvasDragEnd,
  onCanvasDragCancel,
  canvasContainerRef,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  stageScale,
  viewportWidth,
  viewportHeight,
  onDrop,
  stageRef,
  selectedId,
  setSelectedId,
  components,
  uploadedFiles = [],
  csvPreviewRow,
  activeGuides,
  onGuidesChange,
  editingTextId,
  onCommitTextEdit,
  onCancelTextEdit,
  onCanvasContextMenu,
  onRenderComponent,
  previewViewport,
  appearance,
}: Props) {
  const frameFit = stageScale / (fitScene(previewViewport)?.scale || 1);
  const grid = React.useMemo(() => createViewportGrid(DESIGN_SIZE), []);
  const [htmlSceneMetrics, setHtmlSceneMetrics] =
    React.useState<HtmlSceneMetrics>({});
  const [activeDomId, setActiveDomId] = React.useState<string | null>(null);
  // Overlay efímero del gesto de redimensionamiento en vivo (F3): actualiza la
  // copia DOM y la geometría sin tocar la configuración persistida ni el
  // historial. Identidad estable para no re-renderizar por cada fotograma más
  // allá del subárbol del canvas.
  const [surveyResizeOverlay, setSurveyResizeOverlay] =
    React.useState<SurveyResizeOverlay | null>(null);
  const handleResizeOverlay = React.useCallback(
    (overlay: SurveyResizeOverlay | null) => setSurveyResizeOverlay(overlay),
    [],
  );
  const editingTextComponent =
    components.find((component) => component.id === editingTextId) ?? null;

  return (
    <div
      ref={canvasContainerRef}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        overflow: "auto",
        background: "var(--neutral-light)",
        position: "relative",
      }}
    >
      <div
        data-designer-viewport="true"
        style={{
          width: viewportWidth ?? previewViewport.width * frameFit,
          height: viewportHeight ?? previewViewport.height * frameFit,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: appearance.backgroundColor,
        }}
      >
        <div
          data-designer-scene="true"
          style={{
            position: "relative",
            flexShrink: 0,
            width: `${CANVAS_WIDTH * stageScale}px`,
            height: `${CANVAS_HEIGHT * stageScale}px`,
          }}
          onPointerLeave={() => onGuidesChange([])}
          onPointerUpCapture={() => onGuidesChange([])}
          onPointerCancel={() => {
            onCanvasDragCancel?.();
            onGuidesChange([]);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            const point = {
              x: (event.clientX - rect.left) / stageScale,
              y: (event.clientY - rect.top) / stageScale,
            };

            onCanvasContextMenu({
              clientX: event.clientX,
              clientY: event.clientY,
              canvasX: point.x,
              canvasY: point.y,
              componentId: findTopComponentAtPoint(
                components,
                htmlSceneMetrics,
                point,
              ),
            });
          }}
          onPointerDownCapture={(event) => {
            if (!activeDomId) return;
            const target = event.target as Element | null;
            const activeNode = target?.closest?.("[data-scene-node-id]");
            if (
              !activeNode ||
              (activeNode as HTMLElement).dataset.sceneNodeId !== activeDomId
            ) {
              setActiveDomId(null);
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            const fileUrl = e.dataTransfer.getData("fileUrl");
            const type = e.dataTransfer.getData("type") as ComponentType;
            if (fileUrl && type) {
              onDrop(e, fileUrl, type);
            }
          }}
        >
          <CanvasBackdrop backgroundColor={appearance.backgroundColor} />
          {gridEnabled && (
            <ViewportGridOverlay grid={grid} viewport={DESIGN_SIZE} />
          )}

          <ExperimentalHtmlSceneLayer
            components={components}
            previewViewport={DESIGN_SIZE}
            stageScale={stageScale}
            metrics={htmlSceneMetrics}
            uploadedFiles={uploadedFiles}
            csvPreviewRow={csvPreviewRow}
            onMetricsChange={setHtmlSceneMetrics}
            selectedId={selectedId}
            activeDomId={activeDomId}
            editingTextId={editingTextId}
            surveyResizeOverlay={surveyResizeOverlay}
          />

          <TextEditingOverlay
            component={editingTextComponent}
            stageScale={stageScale}
            canvasWidth={CANVAS_WIDTH}
            onCommit={(text) => {
              if (!editingTextComponent) return;
              onCommitTextEdit(editingTextComponent.id, text);
            }}
            onCancel={onCancelTextEdit}
          />

          {/*
          Stage layer: offset by -HANDLE_PAD*stageScale so canvas pixel 0 sits
          HANDLE_PAD*stageScale px to the left/top of the wrapper origin.
          All content lives in a Group(x=HANDLE_PAD, y=HANDLE_PAD), which maps
          Group-local (0,0) → canvas pixel (HANDLE_PAD*stageScale, ...) → CSS (0, 0)
          relative to wrapper. Handles at node edges therefore have HANDLE_PAD px
          of canvas room on every side and are never canvas-clipped.
        */}
          <div
            style={{
              position: "absolute",
              left: -HANDLE_PAD * stageScale,
              top: -HANDLE_PAD * stageScale,
              overflow: "visible",
              zIndex: 4,
            }}
          >
            <Stage
              ref={stageRef}
              width={(CANVAS_WIDTH + 2 * HANDLE_PAD) * stageScale}
              height={(CANVAS_HEIGHT + 2 * HANDLE_PAD) * stageScale}
              scaleX={stageScale}
              scaleY={stageScale}
              onDragStart={onCanvasDragStart}
              onDragEnd={onCanvasDragEnd}
              onMouseDown={onCanvasPointerDown}
              onTouchStart={onCanvasPointerDown}
              onClick={(e) => {
                if (e.target === e.target.getStage()) {
                  setActiveDomId(null);
                  setSelectedId(null);
                  onGuidesChange([]);
                }
              }}
            >
              <Layer>
                <Group name="designer-scene" x={HANDLE_PAD} y={HANDLE_PAD}>
                  <Rect
                    x={0}
                    y={0}
                    width={CANVAS_WIDTH}
                    height={CANVAS_HEIGHT}
                    fill="rgba(0,0,0,0)"
                    cornerRadius={8 / stageScale}
                    listening={false}
                  />
                  {[...components]
                    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
                    .map((comp) =>
                      onRenderComponent(
                        comp,
                        htmlSceneMetrics,
                        setActiveDomId,
                        handleResizeOverlay,
                      ),
                    )}
                  <AlignmentGuidesLayer
                    guides={activeGuides}
                    stageScale={stageScale}
                    viewport={DESIGN_SIZE}
                  />
                </Group>
              </Layer>
            </Stage>
          </div>
        </div>
      </div>
    </div>
  );
}

export default KonvaCanvas;
