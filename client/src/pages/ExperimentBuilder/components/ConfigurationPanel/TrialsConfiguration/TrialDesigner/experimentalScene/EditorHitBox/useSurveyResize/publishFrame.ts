import type { MutableRefObject, RefObject } from "react";
import type Konva from "konva";
import { computeGestureFrame } from "../../surveyResizeTransaction";
import type { GestureSnapshot } from "../../surveyResizeTransaction";
import type { EditorHitBoxProps } from "../types";
import type { ViewportSize } from "../../../../../../../../../../../shared/dynamic-layout/geometry";

/**
 * Un fotograma del gesto en vivo (SDD §5.3): calcula el frame desde el
 * snapshot inicial, publica las guías de snapping y el overlay efímero de la
 * copia DOM, y comunica los ejes EFECTIVAMENTE modificados. Sin tocar la
 * configuración persistida, el historial ni el autosave. Extraído de
 * useSurveyResize por el límite de líneas del CI, sin cambios de
 * comportamiento.
 */
export function publishResizeFrame(args: {
  rafRef: MutableRefObject<number | null>;
  snapshotRef: MutableRefObject<GestureSnapshot | null>;
  groupRef: RefObject<Konva.Group | null>;
  shapeProps: Pick<EditorHitBoxProps, "shapeProps">["shapeProps"];
  previewViewport: ViewportSize | undefined;
  onSnap: EditorHitBoxProps["onSnap"];
  onGuidesChange: EditorHitBoxProps["onGuidesChange"];
  onResizeOverlayChange: EditorHitBoxProps["onResizeOverlayChange"];
  ownsOverlayRef: MutableRefObject<boolean>;
  cancelled: MutableRefObject<boolean>;
  closedRef: MutableRefObject<boolean>;
  lastEffectiveRef: MutableRefObject<{
    horizontal: boolean;
    vertical: boolean;
  }>;
  onEffectiveAxesChange: EditorHitBoxProps["onEffectiveAxesChange"];
}) {
  const {
    rafRef,
    snapshotRef,
    groupRef,
    shapeProps,
    previewViewport,
    onSnap,
    onGuidesChange,
    onResizeOverlayChange,
    ownsOverlayRef,
    cancelled,
    closedRef,
    lastEffectiveRef,
    onEffectiveAxesChange,
  } = args;
  rafRef.current = null;
  const snapshot = snapshotRef.current;
  const group = groupRef.current;
  if (!snapshot || !group || cancelled.current || closedRef.current) return;
  const frame = computeGestureFrame(
    snapshot,
    group.scaleX(),
    group.scaleY(),
    previewViewport ?? { width: 2560, height: 1450 },
  );
  // Guías de snapping en vivo sin mover el nodo: aplicar la corrección de
  // posición en cada fotograma pelearía con el transformador de Konva y
  // acumularía deriva. La posición transitoria es la de Konva (el borde
  // opuesto lo fija boundBoxFunc) y el snap se aplica al confirmar.
  const snapResult = onSnap?.(
    {
      id: shapeProps.id,
      x: group.x(),
      y: group.y(),
      width: frame.width ?? snapshot.startWidth,
      height: frame.height ?? snapshot.startHeight,
      rotation: group.rotation(),
    },
    { node: group, interaction: "transform" },
  );
  onGuidesChange?.(snapResult?.guides ?? []);
  ownsOverlayRef.current = true;
  // H-15: publicar los ejes EFECTIVAMENTE modificados (no los habilitados
  // por el tirador): un tirador diagonal que solo cambia el ancho deja el
  // alto Auto libre para refluir y medirse.
  const effective = {
    horizontal: frame.width !== null,
    vertical: frame.height !== null,
  };
  if (
    effective.horizontal !== lastEffectiveRef.current.horizontal ||
    effective.vertical !== lastEffectiveRef.current.vertical
  ) {
    lastEffectiveRef.current = effective;
    onEffectiveAxesChange?.(effective);
  }
  onResizeOverlayChange?.({
    componentId: shapeProps.id,
    x: group.x(),
    y: group.y(),
    survey_width: frame.overlayWidth,
    survey_height: frame.overlayHeight,
  });
}
