import type { MutableRefObject } from "react";
import type Konva from "konva";
import { snapKonvaNode } from "../../snapKonvaNode";
import type { EditorHitBoxProps } from "./types";
import type { HtmlSceneNode } from "../sceneModel";

/**
 * Manejadores del arrastre de POSICIÓN (no del transform): snapping, una
 * actualización por frame (__transient) y commit final. Extraídos de
 * EditorHitBox por el límite de líneas del CI, sin cambios de comportamiento.
 */
export function createDragHandlers(args: {
  shapeProps: EditorHitBoxProps["shapeProps"];
  node: HtmlSceneNode;
  onSnap: EditorHitBoxProps["onSnap"];
  onGuidesChange: EditorHitBoxProps["onGuidesChange"];
  onChange: EditorHitBoxProps["onChange"];
  pendingDragRef: MutableRefObject<{ x: number; y: number } | null>;
  dragFrameRef: MutableRefObject<number | null>;
}) {
  const {
    shapeProps,
    node,
    onSnap,
    onGuidesChange,
    onChange,
    pendingDragRef,
    dragFrameRef,
  } = args;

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

  return { handleDragMove, handleDragEnd };
}
