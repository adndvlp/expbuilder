import { useCallback, useEffect, useRef, useState } from "react";
import { Group, Rect, Transformer } from "react-konva";
import Konva from "konva";
import { getHtmlSceneNode } from "./sceneModel";
import type { EditorHitBoxProps as Props } from "./EditorHitBox/types";
import { useSurveyResize } from "./EditorHitBox/useSurveyResize";
import { commitGenericTransform } from "./EditorHitBox/genericTransformEnd";
import { createDragHandlers } from "./EditorHitBox/dragHandlers";
import { surveyBoundBox } from "./EditorHitBox/surveyBoundBox";

export default function EditorHitBox({
  shapeProps,
  previewViewport,
  isSelected,
  onSelect,
  onChange,
  onActivateDom,
  onEditText,
  onSnap,
  onGuidesChange,
  onResizeOverlayChange,
  metric,
}: Props) {
  const groupRef = useRef<Konva.Group>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const surveyGestureRef = useRef(false);
  // Nodo congelado al inicio del gesto (estado para el render): el rect de
  // selección y el offset del grupo no deben re-medirse desde el DOM
  // redimensionado (bucle ResizeObserver ↔ transformer). La escala de Konva
  // aplica el tamaño transitorio.
  const [gestureNode, setGestureNode] = useState<ReturnType<
    typeof getHtmlSceneNode
  > | null>(null);
  // Ejes EFECTIVAMENTE modificados del gesto (H-13/H-15): el re-render de
  // React aplica la métrica de reflow en los ejes NO modificados (Auto), y
  // congela SOLO los ejes con cambio real — un tirador diagonal que cambia
  // únicamente el ancho deja el alto Auto libre para refluir.
  const [effectiveAxes, setEffectiveAxes] = useState<{
    horizontal: boolean;
    vertical: boolean;
  } | null>(null);
  // Factor estable stage-px → px lógicos capturado al INICIO del gesto (H-01):
  // los boxes del transformer viven en px de stage; oldBox ya transformado no
  // debe usarse como referencia del factor.
  const boxScaleRef = useRef(1);
  // Caja del INICIO del gesto (px de stage): referencia estable para la
  // decisión de movimiento efectivo por eje (H-17). Se captura en la primera
  // llamada del boundBoxFunc, antes de cualquier transformación.
  const startBoxRef = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
  } | null>(null);
  // Puntero al INICIO del gesto (px de stage) y ejes alguna vez movidos:
  // la decisión de cambio efectivo se proyecta sobre los ejes locales de
  // inicio (F3-r6), inmune al reflow que contamina los boxes de Konva.
  const startPointerRef = useRef<{ x: number; y: number } | null>(null);
  const everMovedRef = useRef({ horizontal: false, vertical: false });
  // Caja inicial del gesto (px de stage): referencia estable para el anclaje
  // del borde opuesto (H-03) — los oldBox de Konva derivan frame a frame.

  // Callback estable: evita que el efecto de limpieza del hook se re-ejecute
  // en cada render (cancelaría el transform en curso, incluida la rotación).
  const handleGestureClosed = useCallback(() => {
    surveyGestureRef.current = false;
    setGestureNode(null);
    setEffectiveAxes(null);
  }, []);
  const resizeSurvey = useSurveyResize(
    {
      shapeProps,
      previewViewport,
      isSelected,
      onChange,
      onSnap,
      onGuidesChange,
      onResizeOverlayChange,
      onGestureClosed: handleGestureClosed,
      onEffectiveAxesChange: setEffectiveAxes,
    },
    groupRef,
    trRef,
  );
  const pendingDragRef = useRef<{ x: number; y: number } | null>(null);
  const dragFrameRef = useRef<number | null>(null);
  const node = getHtmlSceneNode(
    shapeProps,
    previewViewport,
    metric ? { [shapeProps.id]: metric } : undefined,
  );
  const rectNode = gestureNode ?? node;
  // Reflow en vivo de los ejes Auto (SDD §5.3): durante el gesto, los ejes
  // INACTIVOS/Auto toman la métrica medida del DOM; los ejes activos conservan
  // el nodo congelado (su tamaño lo gobierna la escala del grupo). El offset
  // centrado se recalcula con las mismas dimensiones para conservar el centro.
  const liveRect =
    gestureNode && metric && effectiveAxes
      ? {
          width: effectiveAxes.horizontal ? gestureNode.width : metric.width,
          height: effectiveAxes.vertical ? gestureNode.height : metric.height,
        }
      : null;


  useEffect(() => {
    // Durante el gesto en vivo del Survey no se re-asigna el transformer:
    // las re-mediciones del DOM (reflow de ejes Auto) no deben reiniciarlo.
    if (
      isSelected &&
      trRef.current &&
      groupRef.current &&
      !surveyGestureRef.current
    ) {
      trRef.current.nodes([groupRef.current]);
      trRef.current.getLayer()?.batchDraw();
    }
  }, [isSelected, node?.height, node?.width]);

  useEffect(() => {
    return () => {
      if (dragFrameRef.current !== null) {
        cancelAnimationFrame(dragFrameRef.current);
      }
    };
  }, []);

  if (!node) return null;

  const {
    handleDragMove,
    handleDragEnd,
  } = createDragHandlers({
    shapeProps,
    node,
    onSnap,
    onGuidesChange,
    onChange,
    pendingDragRef,
    dragFrameRef,
  });

  const handleDblClick = (event: Konva.KonvaEventObject<MouseEvent>) => {
    event.cancelBubble = true;
    event.evt.preventDefault();
    onSelect();
    if (shapeProps.type === "TextComponent") {
      onEditText?.();
    } else {
      onActivateDom?.();
    }
  };

  const handleTransformStart = () => {
    if (shapeProps.type !== "SurveyComponent") return;
    // El rotater usa el flujo nativo de Konva: no inicia el gesto de resize
    // (no debe congelarse el nodo ni cancelarse la rotación en curso).
    if ((trRef.current?.getActiveAnchor() ?? "") === "rotater") return;
    surveyGestureRef.current = true;
    setGestureNode(node);
    setEffectiveAxes(null);
    startBoxRef.current = null;
    startPointerRef.current =
      groupRef.current?.getStage?.()?.getPointerPosition() ?? null;
    everMovedRef.current = { horizontal: false, vertical: false };
    // Factor estable capturado al INICIO del gesto (H-01/H-08): la escala
    // absoluta del contenedor de escena (API pública, sin depender de
    // _getNodeRect ni del trazo del nodo — el Transformer usa ignoreStroke).
    // La escala propia del objeto es 1 en este instante. Nunca se recalcula
    // desde el oldBox ya transformado.
    boxScaleRef.current = groupRef.current?.getAbsoluteScale()?.x || 1;
    resizeSurvey.start(node);
  };

  const handleTransform = () => {
    if (shapeProps.type !== "SurveyComponent") return;
    resizeSurvey.move();
  };

  const handleTransformEnd = () => {
    if (shapeProps.type === "SurveyComponent") {
      // H-14: la rotación nativa del rotater tiene su propia ruta de
      // finalización, diferenciada del resize — confirma la rotación REAL del
      // grupo Konva, conserva Width/Height (config intacta) y registra una
      // única operación de historial + autosave vía onChange. No consulta
      // closedRef (no es un commit tardío de resize).
      const anchor = trRef.current?.getActiveAnchor() ?? "";
      const group = groupRef.current;
      if (anchor === "rotater" && group) {
        const liveRotation = group.rotation();
        if (Math.abs(liveRotation - (shapeProps.rotation || 0)) >= 0.5) {
          onChange({
            x: group.x(),
            y: group.y(),
            rotation: liveRotation,
          });
        }
        return;
      }
      surveyGestureRef.current = false;
      setGestureNode(null);
      return resizeSurvey.end();
    }
    commitGenericTransform({
      shapeProps,
      node,
      groupRef,
      onChange,
      onSnap,
      onGuidesChange,
    });
  };

  return (
    <>
      <Group
        id={shapeProps.id}
        name="designer-component"
        ref={groupRef}
        x={shapeProps.x}
        y={shapeProps.y}
        rotation={shapeProps.rotation || 0}
        offsetX={(liveRect?.width ?? rectNode?.width ?? node.width) / 2}
        offsetY={(liveRect?.height ?? rectNode?.height ?? node.height) / 2}
        draggable
        onClick={onSelect}
        onTap={onSelect}
        onDblClick={handleDblClick}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onTransformStart={handleTransformStart}
        onTransform={handleTransform}
        onTransformEnd={handleTransformEnd}
      >
        <Rect
          x={0}
          y={0}
          width={liveRect?.width ?? rectNode?.width ?? node.width}
          height={liveRect?.height ?? rectNode?.height ?? node.height}
          fill="rgba(0,0,0,0.001)"
          stroke={isSelected ? "#1d4ed8" : "transparent"}
          strokeWidth={isSelected ? 2 : 0}
          dash={isSelected ? [] : [4, 4]}
        />
      </Group>

      {isSelected && (
        <Transformer
          ref={trRef}
          flipEnabled={false}
          resizeEnabled={
            shapeProps.type !== "HtmlComponent" &&
            shapeProps.type !== "FileUploadResponseComponent"
          }
          keepRatio={shapeProps.type !== "SurveyComponent"}
          ignoreStroke={shapeProps.type === "SurveyComponent"}
          anchorDragBoundFunc={
            shapeProps.type === "SurveyComponent"
              ? resizeSurvey.compensateAnchorDrag
              : undefined
          }
          boundBoxFunc={(oldBox, newBox) => {
            const minimum = shapeProps.type === "SurveyComponent" ? 1 : 20;
            if (
              Math.abs(newBox.width) < minimum ||
              Math.abs(newBox.height) < minimum
            ) {
              return oldBox;
            }
            if (shapeProps.type !== "SurveyComponent") return newBox;
            // F3: clamp y conservación del borde opuesto durante el gesto.
            // Los boxes de Konva viven en px de stage; los límites lógicos se
            // convierten con el factor estable capturado al inicio del gesto
            // (H-01), nunca derivado del oldBox ya transformado.
            return surveyBoundBox({
              oldBox,
              newBox,
              startBoxRef,
              startPointerRef,
              everMovedRef,
              boxScaleRef,
              groupRef,
              trRef,
              previewViewport,
            });          }}
        />
      )}
    </>
  );
}
