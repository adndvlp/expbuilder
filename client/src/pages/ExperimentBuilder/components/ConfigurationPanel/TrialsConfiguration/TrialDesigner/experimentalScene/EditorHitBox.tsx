import { useCallback, useEffect, useRef, useState } from "react";
import { Group, Rect, Transformer } from "react-konva";
import Konva from "konva";
import { snapKonvaNode } from "../snapKonvaNode";
import { getConfigValue, getHtmlSceneNode } from "./sceneModel";
import type { EditorHitBoxProps as Props } from "./EditorHitBox/types";
import { useSurveyResize } from "./EditorHitBox/useSurveyResize";
import { clampSurveyTransformBox } from "./surveyResizeTransaction";

function numberOr(value: any, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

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

  const flushDragMove = () => {
    dragFrameRef.current = null;
    const pending = pendingDragRef.current;
    if (!pending) return;
    pendingDragRef.current = null;
    onChange({
      x: pending.x,
      y: pending.y,
      __transient: true,
    });
  };

  const handleDragMove = (event: Konva.KonvaEventObject<DragEvent>) => {
    const snapped = snapKonvaNode({
      node: event.target,
      id: shapeProps.id,
      width: node.width,
      height: node.height,
      onSnap,
      onGuidesChange,
    });

    pendingDragRef.current = {
      x: snapped.x,
      y: snapped.y,
    };

    if (dragFrameRef.current === null) {
      dragFrameRef.current = requestAnimationFrame(flushDragMove);
    }
  };

  const handleDragEnd = (event: Konva.KonvaEventObject<DragEvent>) => {
    if (dragFrameRef.current !== null) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
    pendingDragRef.current = null;

    const snapped = snapKonvaNode({
      node: event.target,
      id: shapeProps.id,
      width: node.width,
      height: node.height,
      onSnap,
      onGuidesChange,
    });
    onGuidesChange?.([]);

    onChange({
      x: snapped.x,
      y: snapped.y,
    });
  };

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
      return resizeSurvey.end(node);
    }
    const group = groupRef.current;
    if (!group) return;

    const scaleX = group.scaleX();
    const scaleY = group.scaleY();
    group.scaleX(1);
    group.scaleY(1);

    const update: Record<string, any> = {
      ...shapeProps,
      x: group.x(),
      y: group.y(),
      rotation: group.rotation(),
    };

    if (shapeProps.type === "SketchpadComponent") {
      const isCircle =
        String(getConfigValue(shapeProps, "canvas_shape", "rectangle")) ===
        "circle";
      const nextWidth = Math.max(50, node.width * scaleX);
      const nextHeight = Math.max(50, node.height * scaleY);
      update.width = 0;
      update.height = 0;
      update.config = {
        ...shapeProps.config,
        ...(isCircle
          ? {
              canvas_diameter: {
                source: "typed",
                value: Math.round(Math.max(nextWidth, nextHeight)),
              },
            }
          : {
              canvas_width: {
                source: "typed",
                value: Math.round(nextWidth),
              },
              canvas_height: {
                source: "typed",
                value: Math.round(nextHeight),
              },
            }),
      };
    } else if (shapeProps.type === "HtmlComponent") {
      // Keep the manual box size: the runtime honors explicit width/height
      // and otherwise caps content to the canvas, so resizing must persist.
      update.width = Math.max(40, node.width * scaleX);
      update.height = Math.max(20, node.height * scaleY);
    } else if (shapeProps.type === "FileUploadResponseComponent") {
      update.width = 0;
      update.height = 0;
    } else if (shapeProps.type === "InputResponseComponent") {
      // Resizing the box resizes the input only: the font size stays as
      // configured and the box grows/shrinks with the drag.
      update.inputWidth = Math.max(40, node.width * scaleX);
      update.inputHeight = Math.max(20, node.height * scaleY);
    } else {
      update.width = Math.max(40, node.width * scaleX);
      update.height = Math.max(20, node.height * scaleY);
    }

    if (shapeProps.type === "TextComponent") {
      const fontSize = numberOr(
        shapeProps.textFontSize ?? getConfigValue(shapeProps, "font_size", 16),
        16,
      );
      update.textFontSize = Math.max(1, Math.round(fontSize * scaleY));
    }

    if (shapeProps.type === "ButtonResponseComponent") {
      const fontSize = numberOr(
        shapeProps.buttonFontSize ??
          getConfigValue(shapeProps, "button_font_size", 14),
        14,
      );
      update.buttonFontSize = Math.max(6, Math.round(fontSize * scaleY));
      update.width = Math.max(50, node.width * scaleX);
      update.height = Math.max(20, node.height * scaleY);
    }

    if (shapeProps.type === "SliderResponseComponent") {
      update.width = Math.max(150, node.width * scaleX);
      update.height = Math.max(80, node.height * scaleY);
    }

    const snapWidth =
      typeof update.width === "number" && update.width > 0
        ? update.width
        : Math.max(20, node.width * scaleX);
    const snapHeight =
      typeof update.height === "number" && update.height > 0
        ? update.height
        : Math.max(20, node.height * scaleY);
    const snapped = snapKonvaNode({
      interaction: "transform",
      node: group,
      id: shapeProps.id,
      width: snapWidth,
      height: snapHeight,
      onSnap,
      onGuidesChange,
    });
    update.x = snapped.x;
    update.y = snapped.y;
    onGuidesChange?.([]);

    onChange(update);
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
            // Referencia estable del inicio del gesto: el oldBox de la PRIMERA
            // llamada del boundBoxFunc (antes de aplicar transformación alguna).
            if (startBoxRef.current === null) {
              startBoxRef.current = oldBox;
            }
            // F3-r6: movimiento efectivo = proyección del desplazamiento real
            // del puntero (desde el inicio del gesto) sobre los ejes locales
            // originales. Inmune al reflow que contamina newBox.
            const minMove = 0.5 * boxScaleRef.current;
            const pointer =
              groupRef.current?.getStage?.()?.getPointerPosition() ?? null;
            const startPointer = startPointerRef.current;
            let horizontalMoved = false;
            let verticalMoved = false;
            if (pointer && startPointer && startBoxRef.current) {
              const radians = startBoxRef.current.rotation; // radianes (box)
              const cos = Math.cos(radians);
              const sin = Math.sin(radians);
              const dx = pointer.x - startPointer.x;
              const dy = pointer.y - startPointer.y;
              // Proyecciones sobre los ejes locales del marco inicial.
              const du = dx * cos + dy * sin;
              const dv = -dx * sin + dy * cos;
              horizontalMoved = Math.abs(du) >= minMove;
              verticalMoved = Math.abs(dv) >= minMove;
            }
            if (horizontalMoved) everMovedRef.current.horizontal = true;
            if (verticalMoved) everMovedRef.current.vertical = true;
            return clampSurveyTransformBox(
              startBoxRef.current,
              oldBox,
              newBox,
              trRef.current?.getActiveAnchor() ?? "",
              previewViewport ?? { width: 2560, height: 1450 },
              boxScaleRef.current,
              { horizontal: horizontalMoved, vertical: verticalMoved },
              everMovedRef.current,
            );
          }}
        />
      )}
    </>
  );
}
