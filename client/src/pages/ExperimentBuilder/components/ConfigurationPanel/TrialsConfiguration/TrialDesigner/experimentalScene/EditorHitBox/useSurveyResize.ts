import { useEffect, useRef, type RefObject } from "react";
import type Konva from "konva";
import { resolveSurveyLayout } from "../../../../../../../../../../shared/dynamic-layout/survey";
import { typedValue } from "../../componentConfigUpdates";
import { snapKonvaNode } from "../../snapKonvaNode";
import type { HtmlSceneNodeMetric } from "../sceneModel";
import type { EditorHitBoxProps } from "./types";

export function useSurveyResize(
  {
    shapeProps,
    isSelected,
    previewViewport,
    onSnap,
    onGuidesChange,
    onChange,
  }: Pick<
    EditorHitBoxProps,
    | "shapeProps"
    | "isSelected"
    | "previewViewport"
    | "onSnap"
    | "onGuidesChange"
    | "onChange"
  >,
  groupRef: RefObject<Konva.Group | null>,
  transformerRef: RefObject<Konva.Transformer | null>,
) {
  const cancelled = useRef(false);
  const isSurvey = shapeProps.type === "SurveyComponent";
  const { x, y, rotation = 0 } = shapeProps;

  useEffect(() => {
    if (!isSurvey || !isSelected) return;
    const cancel = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      const group = groupRef.current;
      const transformer = transformerRef.current;
      if (!group || !transformer?.isTransforming()) return;
      if (event instanceof KeyboardEvent) {
        event.preventDefault();
        event.stopPropagation();
      }
      cancelled.current = true;
      group.setAttrs({ x, y, rotation, scaleX: 1, scaleY: 1 });
      transformer.stopTransform();
      transformer.forceUpdate();
      cancelled.current = false;
      onGuidesChange?.([]);
    };
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("touchcancel", cancel);
    return () => {
      window.removeEventListener("keydown", cancel, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("touchcancel", cancel);
    };
  }, [
    isSurvey,
    isSelected,
    x,
    y,
    rotation,
    groupRef,
    transformerRef,
    onGuidesChange,
  ]);

  return (box: HtmlSceneNodeMetric) => {
    const group = groupRef.current;
    const transformer = transformerRef.current;
    const anchor = transformer?.getActiveAnchor() ?? "";
    if (!group || cancelled.current) return;

    const horizontal = anchor.endsWith("right")
      ? 1
      : anchor.endsWith("left")
        ? -1
        : 0;
    const vertical = anchor.startsWith("bottom")
      ? 1
      : anchor.startsWith("top")
        ? -1
        : 0;
    const rawWidth = box.width * group.scaleX();
    const rawHeight = box.height * group.scaleY();
    const dimensions = resolveSurveyLayout(
      {
        survey_width:
          horizontal && Math.abs(rawWidth - box.width) >= 0.5 ? rawWidth : null,
        survey_height:
          vertical && Math.abs(rawHeight - box.height) >= 0.5
            ? rawHeight
            : null,
      },
      previewViewport,
    );
    const width =
      dimensions.width === Math.round(box.width) ? null : dimensions.width;
    const height =
      dimensions.height === Math.round(box.height) ? null : dimensions.height;
    group.scale({ x: 1, y: 1 });
    if (width === null && height === null && group.rotation() === rotation) {
      group.position({ x, y });
      transformer?.forceUpdate();
      return;
    }

    // Konva anchors the unrounded box. Correct the center after clamping or rounding.
    const dx = (horizontal * ((width ?? box.width) - rawWidth)) / 2;
    const dy = (vertical * ((height ?? box.height) - rawHeight)) / 2;
    const angle = (group.rotation() * Math.PI) / 180;
    group.position({
      x: group.x() + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: group.y() + dx * Math.sin(angle) + dy * Math.cos(angle),
    });
    const snapped = snapKonvaNode({
      node: group,
      id: shapeProps.id,
      width: width ?? box.width,
      height: height ?? box.height,
      interaction: "transform",
      onSnap,
      onGuidesChange,
    });
    onGuidesChange?.([]);
    onChange({
      x: snapped.x,
      y: snapped.y,
      rotation: group.rotation(),
      config: {
        ...shapeProps.config,
        ...(width !== null && { survey_width: typedValue(width) }),
        ...(height !== null && { survey_height: typedValue(height) }),
      },
    });
  };
}
