import { useCallback, useEffect, useMemo, useRef } from "react";
import type { PreviewViewport, TrialComponent } from "../types";
import type { CsvRow } from "../../Csv/useCsvData";
import {
  getHtmlSceneNodes,
  type HtmlSceneMetrics,
  type HtmlSceneNodeMetric,
} from "./sceneModel";
import RuntimeCopyNode from "./runtimeCopy/RuntimeCopyNode";
import { RUNTIME_COPY_STYLES } from "./runtimeCopy/styles";
import type { SurveyResizeOverlay } from "./surveyResizeTransaction";

type Props = {
  components: TrialComponent[];
  previewViewport: PreviewViewport;
  stageScale: number;
  metrics: HtmlSceneMetrics;
  uploadedFiles?: any[];
  csvPreviewRow?: CsvRow;
  onMetricsChange: (metrics: HtmlSceneMetrics) => void;
  selectedId?: string | null;
  activeDomId?: string | null;
  editingTextId?: string | null;
  surveyResizeOverlay?: SurveyResizeOverlay | null;
};

export default function ExperimentalHtmlSceneLayer({
  components,
  previewViewport,
  stageScale,
  metrics,
  uploadedFiles = [],
  csvPreviewRow,
  onMetricsChange,
  selectedId,
  activeDomId,
  editingTextId,
  surveyResizeOverlay,
}: Props) {
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const nodes = useMemo(
    () => getHtmlSceneNodes(components, previewViewport, metrics),
    [components, previewViewport, metrics],
  );
  const handleMeasure = useCallback(
    (id: string, metric: HtmlSceneNodeMetric) => {
      const current = metricsRef.current;
      const previous = current[id];
      if (
        previous &&
        Math.abs(previous.width - metric.width) <= 0.5 &&
        Math.abs(previous.height - metric.height) <= 0.5
      ) {
        return;
      }
      const next = { ...current, [id]: metric };
      metricsRef.current = next;
      onMetricsChange(next);
    },
    [onMetricsChange],
  );

  useEffect(() => {
    const ids = new Set(nodes.map((node) => node.id));
    const staleIds = Object.keys(metricsRef.current).filter(
      (id) => !ids.has(id),
    );
    if (staleIds.length === 0) return;
    const next = { ...metricsRef.current };
    staleIds.forEach((id) => delete next[id]);
    metricsRef.current = next;
    onMetricsChange(next);
  }, [nodes, onMetricsChange]);

  if (nodes.length === 0) return null;
  return (
    <div
      data-html-scene-overlay="true"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: previewViewport.width,
        height: previewViewport.height,
        transform: `scale(${stageScale})`,
        transformOrigin: "top left",
        pointerEvents: "none",
        zIndex: activeDomId ? 5 : 3,
        overflow: "hidden",
        textAlign: "left",
        containerType: "size",
      }}
    >
      <style>{RUNTIME_COPY_STYLES}</style>
      {nodes.map((node) => (
        <RuntimeCopyNode
          key={node.id}
          node={node}
          uploadedFiles={uploadedFiles}
          csvPreviewRow={csvPreviewRow}
          isSelected={selectedId === node.id}
          isDomActive={activeDomId === node.id}
          isTextEditing={editingTextId === node.id}
          onMeasure={handleMeasure}
          transientSurvey={
            surveyResizeOverlay?.componentId === node.id
              ? surveyResizeOverlay
              : null
          }
        />
      ))}
    </div>
  );
}
