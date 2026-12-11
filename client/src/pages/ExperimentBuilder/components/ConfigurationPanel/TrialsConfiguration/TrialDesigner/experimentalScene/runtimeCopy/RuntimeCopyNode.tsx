import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { useExperimentID } from "../../../../../../hooks/useExperimentID";
import { resolveMediaPreviewUrl } from "../../../../../../utils/resolveMediaPreviewUrl";
import type { HtmlSceneNode, HtmlSceneNodeMetric } from "../sceneModel";
import { renderRuntimeCopy } from "../runtimePreviewDom";
import { getApiBaseUrl } from "../../../../../../../../lib/apiBaseUrl";
import type { UploadedFile } from "../../../../../../utils/mapFileToUrl";
import { getComponentMediaField } from "../../../../../../utils/codegen/mediaFields";
import type { CsvRow } from "../../../Csv/useCsvData";
import { isLikertEnabled } from "../../sliderLikertConfig";
import type { SurveyResizeOverlay } from "../surveyResizeTransaction";

const API_URL = getApiBaseUrl();

interface Props {
  isDomActive: boolean;
  isSelected: boolean;
  isTextEditing: boolean;
  node: HtmlSceneNode;
  onMeasure: (id: string, metric: HtmlSceneNodeMetric) => void;
  uploadedFiles: UploadedFile[];
  csvPreviewRow?: CsvRow;
  /** Overlay efímero del gesto F3 para este nodo (null si no hay gesto). */
  transientSurvey?: SurveyResizeOverlay | null;
}

export default function RuntimeCopyNode({
  node,
  uploadedFiles,
  csvPreviewRow,
  isSelected,
  isDomActive,
  isTextEditing,
  onMeasure,
  transientSurvey,
}: Props) {
  const experimentID = useExperimentID();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const surveyLayoutRef =
    useRef<ReturnType<typeof renderRuntimeCopy>["updateSurveyLayout"]>(
      undefined,
    );
  const transientRef = useRef(transientSurvey);
  useLayoutEffect(() => {
    transientRef.current = transientSurvey;
  }, [transientSurvey]);
  const { survey_width, survey_height, min_width } =
    node.component.config ?? {};
  const isSurvey = node.type === "SurveyComponent";
  const usesCsvRow =
    isSurvey ||
    node.type === "HtmlComponent" ||
    node.type === "ButtonResponseComponent" ||
    Object.keys(node.component.config ?? {}).some((field) =>
      getComponentMediaField(node.type, field),
    ) ||
    (node.type === "SliderResponseComponent" &&
      isLikertEnabled(node.component.config));
  const previewRow = usesCsvRow ? csvPreviewRow : undefined;
  const renderSignature = useMemo(
    () => getRuntimeRenderSignature(node),
    [node],
  );
  // Durante el gesto la posición del centro es transitoria (snapping incluido).
  const displayX = transientSurvey ? transientSurvey.x : node.x;
  const displayY = transientSurvey ? transientSurvey.y : node.y;

  useLayoutEffect(() => {
    const host = hostRef.current!;
    host.innerHTML = "";
    let rendered: ReturnType<typeof renderRuntimeCopy> | null = null;
    try {
      rendered = renderRuntimeCopy(
        host,
        node.component,
        node.previewViewport,
        (value, mediaType) =>
          resolveMediaPreviewUrl(value, {
            apiUrl: API_URL,
            experimentID,
            uploadedFiles: isSurvey || mediaType ? undefined : uploadedFiles,
            mediaType,
          }),
        { row: previewRow, uploadedFiles },
      );
    } catch (error) {
      // User-authored component configs must never take the editor down: a
      // broken component is shown as a local fallback instead of throwing
      // during the layout effect (which would hit the app ErrorBoundary).
      console.error(
        "[TrialDesigner] Runtime copy failed to render:",
        node.component.type,
        error,
      );
      host.appendChild(createRuntimeCopyErrorMessage(node.component.type));
    }
    surveyLayoutRef.current = rendered?.updateSurveyLayout;
    return () => {
      surveyLayoutRef.current = undefined;
      rendered?.destroy();
    };
  }, [
    experimentID,
    isSurvey,
    node.id,
    node.previewViewport,
    renderSignature,
    previewRow,
    uploadedFiles,
  ]);

  useLayoutEffect(() => {
    // F3: durante el gesto, los tamaños transitorios del overlay reemplazan la
    // configuración persistida solo para la representación; el modelo y el
    // estado persistido no se tocan (misma instancia de SurveyModel).
    surveyLayoutRef.current?.({
      survey_width: transientSurvey
        ? transientSurvey.survey_width
        : survey_width,
      survey_height: transientSurvey
        ? transientSurvey.survey_height
        : survey_height,
      min_width,
    });
  }, [survey_width, survey_height, min_width, transientSurvey]);

  useEffect(() => {
    const host = hostRef.current!;
    const measure = () => {
      const transient = transientRef.current;
      // Con ambos ejes controlados por el gesto no se informa la medición
      // (evita el ciclo ResizeObserver ↔ transformer). Con un eje Auto se
      // permite: el reflow natural alimenta la selección en vivo (SDD §5.3).
      if (
        transient &&
        transient.survey_width !== null &&
        transient.survey_height !== null
      ) {
        return;
      }
      const content = host.firstElementChild as HTMLElement | null;
      if (!content) return;
      const rect = content.getBoundingClientRect();
      const width = Math.ceil(
        content.offsetWidth || content.scrollWidth || rect.width,
      );
      const height = Math.ceil(
        content.offsetHeight || content.scrollHeight || rect.height,
      );
      if (width > 0 && height > 0) onMeasure(node.id, { width, height });
    };

    const observer = new ResizeObserver(measure);
    observer.observe(host);
    if (host.firstElementChild) observer.observe(host.firstElementChild);
    const frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [node.id, onMeasure, renderSignature, previewRow, uploadedFiles]);

  // Al terminar el gesto, medir una vez para sincronizar métricas y selección.
  useEffect(() => {
    if (transientSurvey) return;
    const host = hostRef.current;
    const content = host?.firstElementChild as HTMLElement | null;
    if (!content) return;
    const frame = requestAnimationFrame(() => {
      const rect = content.getBoundingClientRect();
      const width = Math.ceil(
        content.offsetWidth || content.scrollWidth || rect.width,
      );
      const height = Math.ceil(
        content.offsetHeight || content.scrollHeight || rect.height,
      );
      if (width > 0 && height > 0) onMeasure(node.id, { width, height });
    });
    return () => cancelAnimationFrame(frame);
  }, [transientSurvey, node.id, onMeasure]);
  const hideRuntimeText =
    node.type === "TextComponent" && (isSelected || isTextEditing);
  return (
    <div
      data-scene-node-id={node.id}
      style={{
        position: "absolute",
        left: displayX,
        top: displayY,
        width: "max-content",
        height: "max-content",
        transform: `translate(-50%, -50%) rotate(${node.rotation}deg)`,
        transformOrigin: "50% 50%",
        pointerEvents: isDomActive ? "auto" : "none",
        boxSizing: "border-box",
        overflow: "visible",
        zIndex: node.zIndex,
        opacity: hideRuntimeText ? 0 : 1,
        outline: isDomActive
          ? "2px solid rgba(14, 165, 233, 0.55)"
          : isSelected
            ? "2px solid rgba(29, 78, 216, 0.45)"
            : "none",
      }}
    >
      <div
        ref={hostRef}
        data-scene-node-content="true"
        className="dynamic-runtime-copy"
        style={
          {
            width: "max-content",
            height: "max-content",
            overflow: "visible",
            pointerEvents: isDomActive ? "auto" : "none",
            textAlign: "left",
            color: "#000000",
            fontFamily: '"Open Sans", Arial, sans-serif',
            fontSize: node.type === "HtmlComponent" ? "18px" : undefined,
            lineHeight: node.type === "HtmlComponent" ? "1.6em" : undefined,
            "--neutral-mid": "transparent",
            "--neutral-light": "transparent",
          } as CSSProperties
        }
      />
    </div>
  );
}

function createRuntimeCopyErrorMessage(componentType: string): HTMLElement {
  const message = document.createElement("div");
  message.dataset.runtimeCopyError = "true";
  message.textContent = `${componentType} could not be rendered. Check its configuration.`;
  message.style.cssText = [
    "border: 2px dashed #dc2626",
    "border-radius: 6px",
    "padding: 12px 16px",
    "color: #dc2626",
    "font-family: Arial, sans-serif",
    "font-size: 13px",
    "line-height: 1.4",
    "max-width: 260px",
    "text-align: center",
  ].join(";");
  return message;
}

function getRuntimeRenderSignature(node: HtmlSceneNode) {
  const { component } = node;
  const contentConfig = { ...(component.config || {}) };
  delete contentConfig.coordinates;
  delete contentConfig.rotation;
  delete contentConfig.zIndex;
  const isSurvey = component.type === "SurveyComponent";
  if (isSurvey) {
    delete contentConfig.survey_width;
    delete contentConfig.survey_height;
    delete contentConfig.min_width;
  }
  return JSON.stringify({
    id: component.id,
    type: component.type,
    config: contentConfig,
    width: isSurvey ? undefined : component.width,
    height: isSurvey ? undefined : component.height,
    inputWidth: component.inputWidth,
    inputFontSize: component.inputFontSize,
    textFontSize: component.textFontSize,
    buttonFontSize: component.buttonFontSize,
  });
}
