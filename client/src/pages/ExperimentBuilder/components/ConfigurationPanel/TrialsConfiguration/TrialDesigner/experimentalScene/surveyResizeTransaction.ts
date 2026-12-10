import {
  resolveSurveyLayout,
  SURVEY_MIN_SIZE,
} from "../../../../../../../../../shared/dynamic-layout/survey";
import type { ViewportSize } from "../../../../../../../../../shared/dynamic-layout/geometry";
import type { HtmlSceneNode } from "./sceneModel";

/**
 * Transacción de redimensionamiento en vivo del Survey (SDD §5.3, F3).
 *
 * Funciones puras separadas de Konva y de React: todos los cálculos parten de
 * un snapshot capturado en onTransformStart (nunca del DOM ya redimensionado)
 * para evitar acumulación de escalas y deriva de anclas.
 *
 * UNIDADES ANGULARES (H-07):
 * - `GestureSnapshot.rotation`: GRADOS, proviene de la configuración del
 *   componente (Group.rotation()).
 * - Cajas del Transformer (`reference`, `newBox`, `currentBox`,
 *   `TransformBox.rotation`): RADIANES, como las devuelve
 *   `Konva.Transformer._getNodeRect()` (Konva.getAngle) y como las consume
 *   Konva.Transform.rotate(). No se convierten.
 */

export type SurveyResizeOverlay = {
  componentId: string;
  /** Centro transitorio en px lógicos de escena. */
  x: number;
  y: number;
  /** Ancho lógico transitorio; null = eje Auto/inactivo (sin cambios). */
  survey_width: number | null;
  /** Alto lógico transitorio; null = eje Auto/inactivo (sin cambios). */
  survey_height: number | null;
};

export type TransformBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** RADIANES (box del Transformer de Konva). */
  rotation: number;
};

export type GestureSnapshot = {
  startWidth: number;
  startHeight: number;
  startX: number;
  startY: number;
  /** GRADOS (configuración del componente; no confundir con los boxes). */
  rotation: number;
  /** Valor resuelto original del eje (número explícito o null = Auto). */
  originalWidth: number | null;
  originalHeight: number | null;
  anchor: string;
  horizontal: -1 | 0 | 1;
  vertical: -1 | 0 | 1;
};

export type GestureAxes = {
  horizontal: -1 | 0 | 1;
  vertical: -1 | 0 | 1;
};

/** Resolución compartida de un eje (H-04): desenvuelve la entrada persistida
 *  ({source, value}) y aplica las mismas reglas que resolveSurveyLayout —
 *  cadenas numéricas válidas = explícito; nulos, vacíos, no finitos o no
 *  positivos = Auto; clamp a los límites. */
export function resolveAxisValue(
  entry: unknown,
  axis: "survey_width" | "survey_height",
  viewport: ViewportSize,
): number | null {
  const raw =
    entry !== null &&
    typeof entry === "object" &&
    "value" in entry &&
    (entry as { source?: unknown }).source !== "none"
      ? (entry as { value: unknown }).value
      : entry;
  const resolved = resolveSurveyLayout({ [axis]: raw }, viewport);
  return axis === "survey_width" ? resolved.width : resolved.height;
}

/** Ejes activos según el ancla (los laterales no fijan el alto; los superiores
 *  e inferiores no fijan el ancho). */
export function resolveGestureAxes(anchor: string): GestureAxes {
  return {
    horizontal: anchor.endsWith("right")
      ? 1
      : anchor.endsWith("left")
        ? -1
        : 0,
    vertical: anchor.startsWith("bottom")
      ? 1
      : anchor.startsWith("top")
        ? -1
        : 0,
  };
}

export function captureGestureSnapshot(
  node: HtmlSceneNode,
  anchor: string,
  originalWidth: number | null,
  originalHeight: number | null,
  /** Rotación REAL del grupo Konva al inicio del gesto (grados). La config
   *  puede ir rezagada respecto al atributo vivo del nodo (p. ej. tras una
   *  rotación nativa con el rotater). */
  rotation: number = node.rotation,
): GestureSnapshot {
  const { horizontal, vertical } = resolveGestureAxes(anchor);
  return {
    startWidth: node.width,
    startHeight: node.height,
    startX: node.x,
    startY: node.y,
    rotation,
    originalWidth,
    originalHeight,
    anchor,
    horizontal,
    vertical,
  };
}

export type GestureFrame = {
  /** Dimensiones resueltas (clamped/redondeadas) SOLO de los ejes con cambio
   *  efectivo; null = sin cambio efectivo. */
  width: number | null;
  height: number | null;
  /** Overlay para la copia DOM: explícito SOLO si el eje cambió de forma
   *  efectiva; en caso contrario conserva el valor original (null = Auto, sin
   *  conversión). Coherente con la confirmación final. */
  overlayWidth: number | null;
  overlayHeight: number | null;
  /** Sin cambio efectivo respecto a la base del gesto. */
  unchanged: boolean;
};

/** Cambio efectivo de un eje detectado sobre el valor CRUDO, ANTES del clamp
 *  (H-10): un tamaño natural inferior al mínimo no debe convertirse en
 *  explícito ni crear historial si el usuario no movió ese eje. */
export function rawAxisChanged(raw: number | null, base: number): boolean {
  return raw !== null && Math.abs(raw - Math.round(base)) >= 0.5;
}

/** Calcula el fotograma transitorio a partir del snapshot y la escala interna
 *  de Konva (no del DOM). La detección de cambio efectivo es previa al clamp
 *  y es la MISMA que usa la confirmación final. */
export function computeGestureFrame(
  snapshot: GestureSnapshot,
  scaleX: number,
  scaleY: number,
  viewport: ViewportSize,
): GestureFrame {
  const rawWidth = snapshot.horizontal ? snapshot.startWidth * scaleX : null;
  const rawHeight = snapshot.vertical ? snapshot.startHeight * scaleY : null;
  const widthChanged = rawAxisChanged(rawWidth, snapshot.startWidth);
  const heightChanged = rawAxisChanged(rawHeight, snapshot.startHeight);
  const resolved = resolveSurveyLayout(
    {
      survey_width: widthChanged ? rawWidth : null,
      survey_height: heightChanged ? rawHeight : null,
    },
    viewport,
  );
  const width = widthChanged ? resolved.width : null;
  const height = heightChanged ? resolved.height : null;
  return {
    width,
    height,
    overlayWidth: widthChanged ? width : snapshot.originalWidth,
    overlayHeight: heightChanged ? height : snapshot.originalHeight,
    unchanged: !widthChanged && !heightChanged,
  };
}

/**
 * boundBoxFunc del Transformer para Surveys (SDD §5.3):
 * - Los ejes ACTIVOS se limitan al rango lógico [SURVEY_MIN_SIZE, viewport]
 *   escalado con `boxScale` (factor estable px-de-stage → px-lógicos).
 * - Los ejes INACTIVOS siguen la caja ACTUAL del nodo (`oldBox`, reflow
 *   natural de los ejes Auto).
 * - La corrección del borde/esquina opuesto es RELATIVA al anclaje que Konva
 *   ya aplicó en `newBox` (que conserva el borde opuesto frame a frame) y
 *   compensa únicamente el delta del clamp (newBox - clamped), proyectada en
 *   el marco rotado. `oldBox`/`newBox` llevan la rotación en RADIANES (H-07).
 */
export function clampSurveyTransformBox(
  startBox: TransformBox,
  oldBox: TransformBox,
  newBox: TransformBox,
  anchor: string,
  viewport: ViewportSize,
  boxScale = 1,
  moved?: { horizontal: boolean; vertical: boolean },
  everMoved?: { horizontal: boolean; vertical: boolean },
): TransformBox {
  const { horizontal, vertical } = resolveGestureAxes(anchor);
  const minWidth = SURVEY_MIN_SIZE.width * boxScale;
  const maxWidth = viewport.width * boxScale;
  const minHeight = SURVEY_MIN_SIZE.height * boxScale;
  const maxHeight = viewport.height * boxScale;
  // H-13/H-17/F3-r6: la decisión de movimiento efectivo por eje procede del
  // desplazamiento real del usuario (proyección del puntero sobre los ejes
  // locales de inicio, calculada por el llamador) — nunca de una dimensión
  // del Transformer contaminada por el reflow. Sin flags (uso en pruebas
  // puras), el movimiento se deriva de la comparación propuesta/inicio.
  // Semántica por eje:
  // - Movido ahora: aplicar el límite al box propuesto.
  // - No movido y NUNCA movido en el gesto: el eje sigue el box actual del
  //   nodo (reflow natural del Auto, selección = DOM).
  // - No movido pero movido antes (regreso al origen): recuperar el valor
  //   inicial (Auto incluido, aunque su natural sea inferior al mínimo).
  // - Ejes inactivos por ancla: siempre el box actual (reflow natural).
  const minMove = 0.5 * boxScale;
  const currentMoved = moved ?? {
    horizontal: Math.abs(newBox.width - startBox.width) >= minMove,
    vertical: Math.abs(newBox.height - startBox.height) >= minMove,
  };
  const everMovedFlags = everMoved ?? currentMoved;
  const width = !horizontal
    ? oldBox.width
    : currentMoved.horizontal
      ? Math.min(maxWidth, Math.max(minWidth, newBox.width))
      : everMovedFlags.horizontal
        ? startBox.width
        : oldBox.width;
  const height = !vertical
    ? oldBox.height
    : currentMoved.vertical
      ? Math.min(maxHeight, Math.max(minHeight, newBox.height))
      : everMovedFlags.vertical
        ? startBox.height
        : oldBox.height;

  // newBox.rotation ya está en radianes (box del Transformer de Konva).
  const rad = newBox.rotation;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Delta del clamp SOLO en los ejes activos, respecto al anclaje de newBox.
  const dw = horizontal ? newBox.width - width : 0;
  const dh = vertical ? newBox.height - height : 0;
  let x = newBox.x;
  let y = newBox.y;
  if (horizontal === -1) {
    // Borde derecho fijo: el origen se desplaza por el eje u.
    x += dw * cos;
    y += dw * sin;
  }
  if (vertical === -1) {
    // Borde inferior fijo: el origen se desplaza por el eje v.
    x -= dh * sin;
    y += dh * cos;
  }
  return { ...newBox, x, y, width, height };
}

/** Punto (en el marco del box) del borde/esquina opuesto al ancla activa.
 *  `box.rotation` está en RADIANES (H-07). Oráculo independiente de la
 *  corrección: usa trigonometría directa. */
export function oppositeAnchorPoint(
  box: TransformBox,
  anchor: string,
): { x: number; y: number } {
  const { horizontal, vertical } = resolveGestureAxes(anchor);
  const rad = box.rotation; // radianes
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localX = horizontal === -1 ? box.width : horizontal === 1 ? 0 : box.width / 2;
  const localY = vertical === -1 ? box.height : vertical === 1 ? 0 : box.height / 2;
  return {
    x: box.x + localX * cos - localY * sin,
    y: box.y + localX * sin + localY * cos,
  };
}
