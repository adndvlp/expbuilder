import type { RefObject } from "react";
import type Konva from "konva";
import { snapKonvaNode } from "../../snapKonvaNode";
import { getConfigValue, type HtmlSceneNode } from "../sceneModel";
import type { EditorHitBoxProps } from "./types";

function numberOr(value: any, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

/**
 * Confirmación del transform de los componentes NO-Survey (rotación y escala
 * genéricas aprobadas antes de F3). Extraída de EditorHitBox por el límite de
 * líneas del CI, sin cambios de comportamiento.
 */
export function commitGenericTransform(args: {
  shapeProps: EditorHitBoxProps["shapeProps"];
  node: HtmlSceneNode;
  groupRef: RefObject<Konva.Group | null>;
  onChange: EditorHitBoxProps["onChange"];
  onSnap: EditorHitBoxProps["onSnap"];
  onGuidesChange: EditorHitBoxProps["onGuidesChange"];
}) {
  const { shapeProps, node, groupRef, onChange, onSnap, onGuidesChange } = args;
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

