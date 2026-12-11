import { useCallback, useEffect, useRef, type RefObject } from "react";
import type Konva from "konva";
import { typedValue } from "../../componentConfigUpdates";
import type { HtmlSceneNode } from "../sceneModel";
import {
  captureGestureSnapshot,
  resolveAxisValue,
  type GestureSnapshot,
} from "../surveyResizeTransaction";
import {
  getSurveyResizeFrame,
  publishResizeFrame,
} from "./useSurveyResize/publishFrame";
import type { EditorHitBoxProps } from "./types";

/**
 * Redimensionamiento en vivo del Survey (SDD §5.3, F3):
 * - onTransformStart captura una única referencia estable del gesto.
 * - onTransform calcula cada fotograma desde esa base (máx. 1 por frame vía
 *   requestAnimationFrame) y publica un overlay efímero para la copia DOM, sin
 *   tocar la configuración persistida, el historial ni el autosave.
 * - onTransformEnd confirma en UNA operación (historial + autosave únicos).
 * - Cancelación (Escape/blur/touchcancel/deselección/desmontaje): cierre ÚNICO
 *   con restauración completa de geometría, invalida RAF y commits tardíos,
 *   limpia el estado del gesto y retira SOLO el overlay propio.
 */
export function useSurveyResize(
  {
    shapeProps,
    isSelected,
    previewViewport,
    onSnap,
    onGuidesChange,
    onChange,
    onResizeOverlayChange,
    onGestureClosed,
    onEffectiveAxesChange,
  }: Pick<
    EditorHitBoxProps,
    | "shapeProps"
    | "isSelected"
    | "previewViewport"
    | "onSnap"
    | "onGuidesChange"
    | "onChange"
    | "onResizeOverlayChange"
    | "onGestureClosed"
    | "onEffectiveAxesChange"
  >,
  groupRef: RefObject<Konva.Group | null>,
  transformerRef: RefObject<Konva.Transformer | null>,
) {
  const isSurvey = shapeProps.type === "SurveyComponent";
  const snapshotRef = useRef<GestureSnapshot | null>(null);
  const visualOffsetRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);
  const cancelled = useRef(false);
  /** Transacción cerrada: ningún commit tardío tras cancelar/desmontar. */
  const closedRef = useRef(false);
  /** Solo el gesto que publicó overlay puede retirarlo. */
  const ownsOverlayRef = useRef(false);
  /** Últimos ejes efectivos publicados (evita re-renders redundantes). */
  const lastEffectiveRef = useRef({ horizontal: false, vertical: false });

  const cancelPendingFrame = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  /** Cierre único de la transacción (H-11). `mode = "cancel"` restaura la
   *  geometría inicial cuando el nodo continúa montado; ambos modos marcan la
   *  transacción como cerrada ANTES de detener el transformer (stopTransform
   *  puede emitir transformend → end() queda bloqueado por closedRef),
   *  invalidan RAF, limpian guías/estado y retiran solo el overlay propio. */
  const closeTransaction = useCallback(
    (mode: "commit" | "cancel") => {
      cancelPendingFrame();
      const snapshot = snapshotRef.current;
      const group = groupRef.current;
      const transformer = transformerRef.current;
      if (mode === "cancel") {
        cancelled.current = true;
        // Marcar cerrada ANTES de cualquier stopTransform (H-11).
        closedRef.current = true;
        if (snapshot && group) {
          group.setAttrs({
            x: snapshot.startX,
            y: snapshot.startY,
            rotation: snapshot.rotation,
            scaleX: 1,
            scaleY: 1,
          });
          transformer?.forceUpdate();
        }
        if (transformer?.isTransforming()) {
          transformer.stopTransform();
        }
      } else {
        closedRef.current = true;
      }
      snapshotRef.current = null;
      visualOffsetRef.current = { x: 0, y: 0 };
      cancelled.current = false;
      if (ownsOverlayRef.current) {
        onResizeOverlayChange?.(null);
      }
      ownsOverlayRef.current = false;
      onGuidesChange?.([]);
      onGestureClosed?.();
      const reset = { horizontal: false, vertical: false };
      lastEffectiveRef.current = reset;
      onEffectiveAxesChange?.(reset);
    },
    [
      onResizeOverlayChange,
      onGuidesChange,
      onGestureClosed,
      onEffectiveAxesChange,
      groupRef,
      transformerRef,
    ],
  );

  /** Referencia estable al inicio del gesto (SDD §5.3). */
  const start = (node: HtmlSceneNode) => {
    if (!isSurvey) return;
    const group = groupRef.current;
    const transformer = transformerRef.current;
    if (!group || !transformer) return;
    const anchor = transformer.getActiveAnchor() ?? "";
    if (!anchor || anchor === "rotater") return; // la rotación es nativa
    closedRef.current = false;
    ownsOverlayRef.current = false;
    visualOffsetRef.current = { x: 0, y: 0 };
    const viewport = previewViewport ?? { width: 2560, height: 1450 };
    snapshotRef.current = captureGestureSnapshot(
      node,
      anchor,
      resolveAxisValue(
        shapeProps.config?.survey_width,
        "survey_width",
        viewport,
      ),
      resolveAxisValue(
        shapeProps.config?.survey_height,
        "survey_height",
        viewport,
      ),
      group.rotation(), // rotación REAL del grupo (grados), no la config
    );
    cancelled.current = false;
  };

  const compensateAnchorDrag = (
    _previous: { x: number; y: number },
    position: { x: number; y: number },
  ) => {
    const offset = visualOffsetRef.current;
    const parent = groupRef.current?.getParent();
    if (!parent || !snapshotRef.current || (offset.x === 0 && offset.y === 0)) {
      return position;
    }
    // Konva compares the pointer to the translated box. Shift the pointer by
    // the same vector so the next raw resize still uses the original anchor.
    const transform = parent.getAbsoluteTransform();
    const origin = transform.point({ x: 0, y: 0 });
    const translated = transform.point(offset);
    return {
      x: position.x + translated.x - origin.x,
      y: position.y + translated.y - origin.y,
    };
  };

  /** Un cálculo por frame, siempre desde el snapshot inicial. */
  const move = () => {
    if (!isSurvey) return;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      publishResizeFrame({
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
      });
    });
  };
  /** Confirmación final: el último cálculo válido, en una sola operación. */
  const end = () => {
    if (!isSurvey) return;
    cancelPendingFrame();
    if (closedRef.current) return; // commit tardío bloqueado (cancelación/cierre)
    const snapshot = snapshotRef.current;
    const group = groupRef.current;
    const transformer = transformerRef.current;
    if (!snapshot) return;
    if (!group || cancelled.current) {
      closeTransaction("cancel");
      return;
    }
    const { width, height, center } = getSurveyResizeFrame({
      snapshot,
      group,
      offset: visualOffsetRef.current,
      previewViewport,
      componentId: shapeProps.id,
      onSnap,
    });
    group.scale({ x: 1, y: 1 });
    group.rotation(snapshot.rotation);
    if (width === null && height === null) {
      group.position({ x: snapshot.startX, y: snapshot.startY });
      transformer?.forceUpdate();
      closeTransaction("commit");
      return;
    }

    group.position(center);
    closeTransaction("commit");
    onChange({
      ...center,
      rotation: snapshot.rotation,
      config: {
        ...shapeProps.config,
        ...(width !== null && { survey_width: typedValue(width) }),
        ...(height !== null && { survey_height: typedValue(height) }),
      },
    });
  };

  /** Escape/blur/touchcancel: cierre de cancelación unificado. */
  useEffect(() => {
    if (!isSurvey || !isSelected) return;
    const cancel = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (!snapshotRef.current || closedRef.current) return;
      if (event instanceof KeyboardEvent) {
        event.preventDefault();
        event.stopPropagation();
      }
      closeTransaction("cancel");
    };
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("touchcancel", cancel);
    return () => {
      window.removeEventListener("keydown", cancel, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("touchcancel", cancel);
    };
  }, [isSurvey, isSelected, closeTransaction]);

  // Desmontaje o deselección: mismo cierre de cancelación (restaura la
  // geometría si el nodo continúa montado; el desmontaje limpia el estado).
  useEffect(() => {
    return () => {
      if (!ownsOverlayRef.current && snapshotRef.current === null) return;
      closeTransaction("cancel");
    };
  }, [closeTransaction]);

  useEffect(() => {
    if (isSelected || snapshotRef.current === null) return;
    closeTransaction("cancel");
  }, [isSelected, closeTransaction]);

  return { start, move, end, compensateAnchorDrag };
}
