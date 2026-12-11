import type { MutableRefObject, RefObject } from "react";
import type Konva from "konva";
import { computeGestureFrame } from "../../surveyResizeTransaction";
import type { GestureSnapshot } from "../../surveyResizeTransaction";
import type { EditorHitBoxProps } from "../types";
import type { ViewportSize } from "../../../../../../../../../../../shared/dynamic-layout/geometry";

type Position = { x: number; y: number };

export function getSurveyResizeFrame({
  snapshot,
  group,
  offset,
  previewViewport,
  componentId,
  onSnap,
}: {
  snapshot: GestureSnapshot;
  group: Konva.Group;
  offset: Position;
  previewViewport: ViewportSize | undefined;
  componentId: string;
  onSnap: EditorHitBoxProps["onSnap"];
}) {
  const scaleX = group.scaleX();
  const scaleY = group.scaleY();
  const frame = computeGestureFrame(
    snapshot,
    scaleX,
    scaleY,
    previewViewport ?? { width: 2560, height: 1450 },
  );
  const rawCenter = { x: group.x() - offset.x, y: group.y() - offset.y };
  if (frame.width === null && frame.height === null) {
    return { ...frame, rawCenter, center: rawCenter, guides: [] };
  }

  const width = frame.width ?? snapshot.startWidth;
  const height = frame.height ?? snapshot.startHeight;
  // Keep the opposite edge in place when converting the raw size to logical pixels.
  const dx = (snapshot.horizontal * (width - snapshot.startWidth * scaleX)) / 2;
  const dy = (snapshot.vertical * (height - snapshot.startHeight * scaleY)) / 2;
  const angle = (snapshot.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const roundedCenter = {
    x: rawCenter.x + dx * cos - dy * sin,
    y: rawCenter.y + dx * sin + dy * cos,
  };
  const snap = onSnap?.(
    {
      id: componentId,
      ...roundedCenter,
      width,
      height,
      rotation: snapshot.rotation,
    },
    { node: group, interaction: "transform" },
  );
  return {
    ...frame,
    rawCenter,
    center: snap ? { x: snap.x, y: snap.y } : roundedCenter,
    guides: snap?.guides ?? [],
  };
}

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
  visualOffsetRef: MutableRefObject<Position>;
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
    visualOffsetRef,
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
  const frame = getSurveyResizeFrame({
    snapshot,
    group,
    offset: visualOffsetRef.current,
    previewViewport,
    componentId: shapeProps.id,
    onSnap,
  });
  visualOffsetRef.current = {
    x: frame.center.x - frame.rawCenter.x,
    y: frame.center.y - frame.rawCenter.y,
  };
  group.position(frame.center);
  onGuidesChange?.(frame.guides);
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
    ...frame.center,
    survey_width: frame.overlayWidth,
    survey_height: frame.overlayHeight,
  });
}
