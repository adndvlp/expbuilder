import { useCallback, useEffect, useRef, type RefObject } from "react";
import type Konva from "konva";
import { resolveSurveyLayout } from "../../../../../../../../../../shared/dynamic-layout/survey";
import { typedValue } from "../../componentConfigUpdates";
import { snapKonvaNode } from "../../snapKonvaNode";
import type { HtmlSceneNode, HtmlSceneNodeMetric } from "../sceneModel";
import {
  captureGestureSnapshot,
  computeGestureFrame,
  rawAxisChanged,
  resolveAxisValue,
  resolveGestureAxes,
  type GestureSnapshot,
} from "../surveyResizeTransaction";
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
  const rafRef = useRef<number | null>(null);
  const cancelled = useRef(false);
  /** Transacción cerrada: ningún commit tardío tras cancelar/desmontar. */
  const closedRef = useRef(false);
  /** Solo el gesto que publicó overlay puede retirarlo. */
  const ownsOverlayRef = useRef(false);
  const { x, y, rotation = 0 } = shapeProps;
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
    const viewport = previewViewport ?? { width: 2560, height: 1450 };
    snapshotRef.current = captureGestureSnapshot(
      node,
      anchor,
      resolveAxisValue(shapeProps.config?.survey_width, "survey_width", viewport),
      resolveAxisValue(shapeProps.config?.survey_height, "survey_height", viewport),
      group.rotation(), // rotación REAL del grupo (grados), no la config
    );
    cancelled.current = false;
  };

  /** Un cálculo por frame, siempre desde el snapshot inicial. */
  const move = () => {
    if (!isSurvey) return;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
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
    });
  };

  /** Confirmación final: el último cálculo válido, en una sola operación. */
  const end = (box: HtmlSceneNodeMetric) => {
    if (!isSurvey) return;
    cancelPendingFrame();
    if (closedRef.current) return; // commit tardío bloqueado (cancelación/cierre)
    const snapshot = snapshotRef.current;
    const group = groupRef.current;
    const transformer = transformerRef.current;
    if (!group || cancelled.current) {
      if (snapshot) closeTransaction("cancel");
      return;
    }
    const anchor = transformer?.getActiveAnchor() ?? snapshot?.anchor ?? "";
    const { horizontal, vertical } = resolveGestureAxes(anchor);
    // Base estable del gesto: nunca las dimensiones del DOM ya redimensionado.
    const baseWidth = snapshot?.startWidth ?? box.width;
    const baseHeight = snapshot?.startHeight ?? box.height;
    const rawWidth = baseWidth * group.scaleX();
    const rawHeight = baseHeight * group.scaleY();
    // H-10: detectar el cambio efectivo sobre el CRUDO antes del clamp; los
    // límites solo se aplican a los ejes realmente modificados. Coherente con
    // computeGestureFrame.
    const widthChanged =
      horizontal && rawAxisChanged(rawWidth, baseWidth);
    const heightChanged =
      vertical && rawAxisChanged(rawHeight, baseHeight);
    const dimensions = resolveSurveyLayout(
      {
        survey_width: widthChanged ? rawWidth : null,
        survey_height: heightChanged ? rawHeight : null,
      },
      previewViewport,
    );
    const width = widthChanged ? dimensions.width : null;
    const height = heightChanged ? dimensions.height : null;
    group.scale({ x: 1, y: 1 });
    // Konva deriva la rotación ~1° al redimensionar un nodo rotado: restaurar
    // la rotación del INICIO del gesto antes de confirmar (H-07). Solo cuando
    // hay snapshot de resize; el rotater (nativo) no pasa por esta corrección.
    const startRotation = snapshot?.rotation ?? rotation;
    if (snapshot && group.rotation() !== snapshot.rotation) {
      group.rotation(snapshot.rotation);
    }
    if (width === null && height === null && group.rotation() === rotation) {
      // Gesto sin cambio efectivo: restaurar geometría, sin historial ni
      // autosave y sin convertir Auto en explícito.
      group.position({ x, y });
      transformer?.forceUpdate();
      closeTransaction("commit");
      return;
    }

    // Konva ancla la caja sin redondear; corregir el centro tras clamp/round.
    const dx = (horizontal * ((width ?? baseWidth) - rawWidth)) / 2;
    const dy = (vertical * ((height ?? baseHeight) - rawHeight)) / 2;
    const angle = (group.rotation() * Math.PI) / 180; // Group.rotation(): grados
    group.position({
      x: group.x() + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: group.y() + dx * Math.sin(angle) + dy * Math.cos(angle),
    });
    const snapped = snapKonvaNode({
      node: group,
      id: shapeProps.id,
      width: width ?? baseWidth,
      height: height ?? baseHeight,
      interaction: "transform",
      onSnap,
      onGuidesChange,
    });
    onGuidesChange?.([]);
    closeTransaction("commit");
    onChange({
      x: snapped.x,
      y: snapped.y,
      rotation: startRotation,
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

  return { start, move, end };
}
