import type { MutableRefObject, RefObject } from "react";
import type Konva from "konva";
import { clampSurveyTransformBox } from "../surveyResizeTransaction";
import type { ViewportSize } from "../../../../../../../../../../shared/dynamic-layout/geometry";

type Box = { x: number; y: number; width: number; height: number; rotation: number };

/**
 * boundBoxFunc del Survey (SDD §5.3): clamp en px lógicos, borde opuesto fijo
 * y decisión de movimiento efectivo por proyección del puntero sobre los ejes
 * locales de inicio (F3-r6). Extraído de EditorHitBox por el límite de líneas
 * del CI, sin cambios de comportamiento.
 */
export function surveyBoundBox(args: {
  oldBox: Box;
  newBox: Box;
  startBoxRef: MutableRefObject<Box | null>;
  startPointerRef: MutableRefObject<{ x: number; y: number } | null>;
  everMovedRef: MutableRefObject<{ horizontal: boolean; vertical: boolean }>;
  boxScaleRef: MutableRefObject<number>;
  groupRef: RefObject<Konva.Group | null>;
  trRef: RefObject<Konva.Transformer | null>;
  previewViewport: ViewportSize | undefined;
}) {
  const {
    oldBox,
    newBox,
    startBoxRef,
    startPointerRef,
    everMovedRef,
    boxScaleRef,
    groupRef,
    trRef,
    previewViewport,
  } = args;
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
}
