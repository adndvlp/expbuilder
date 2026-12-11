import { expect, type Page } from "@playwright/test";
import type Konva from "konva";

declare const window: Window & { Konva: typeof Konva };

export async function handlePosition(page: Page, name: string) {
  const locate = () =>
    page.evaluate((anchorName) => {
      const stage = window.Konva.stages[0];
      const anchor = stage.findOne<Konva.Shape>(`.${anchorName}`);
      if (!anchor) return null;
      const position = anchor.getAbsolutePosition();
      // getIntersection hace una búsqueda en espiral por antialiasing y puede
      // devolver un vecino; basta con que el ancla esté en el punto.
      const hits = stage.getAllIntersections(position) ?? [];
      if (!hits.includes(anchor)) return null;
      const bounds = stage.content.getBoundingClientRect();
      return {
        x:
          bounds.left + position.x * (bounds.width / stage.content.clientWidth),
        y:
          bounds.top +
          position.y * (bounds.height / stage.content.clientHeight),
      };
    }, name);
  await expect.poll(locate).not.toBeNull();
  return (await locate())!;
}

export const F3_ANCHORS = [
  "middle-right",
  "middle-left",
  "top-center",
  "bottom-center",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;

export async function konvaSelectionMetrics(page: Page) {
  return page.evaluate(() => {
    const stage = window.Konva.stages[0];
    const group = stage.findOne<Konva.Group>("#survey-1");
    const rect = group?.find<Konva.Rect>("Rect")[0];
    if (!rect || !group) return null;
    return {
      logicalWidth: Math.round(rect.width() * group.scaleX()),
      logicalHeight: Math.round(rect.height() * group.scaleY()),
      x: Math.round(group.x()),
      y: Math.round(group.y()),
    };
  });
}

export async function guideLineCount(page: Page) {
  return page.evaluate(() => {
    const stage = window.Konva.stages[0];
    return stage
      .find<Konva.Line>("Line")
      .filter((line) => line.stroke() === "#0ea5e9").length;
  });
}

export async function dragHandle(
  page: Page,
  anchor: string,
  dx: number,
  dy: number,
  steps = 6,
) {
  const position = await handlePosition(page, anchor);
  await page.mouse.move(position.x, position.y);
  await page.mouse.down();
  await page.mouse.move(position.x + dx, position.y + dy, { steps });
}
export async function rotateSurveyQuarter(page: Page) {
  // Rotar ~90° con el tirador de rotación (snap nativo de Konva): arrastrar
  // el rotater describiendo un arco de cuarto de círculo alrededor del
  // pivote real (posición absoluta del grupo) y ajuste fino al snap.
    const rotater = await handlePosition(page, "rotater");
    const pivot = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1")!;
      const position = group.getAbsolutePosition();
      const bounds = stage.content.getBoundingClientRect();
      return {
        x:
          bounds.left + position.x * (bounds.width / stage.content.clientWidth),
        y:
          bounds.top +
          position.y * (bounds.height / stage.content.clientHeight),
      };
    });
    const radius = Math.hypot(rotater.x - pivot.x, rotater.y - pivot.y);
    // El hit del rotater puede caer en un píxel de borde; reintentar el gesto
    // completo si la rotación no arrancó.
    let rotated = false;
    for (let attempt = 0; attempt < 4 && !rotated; attempt++) {
      const currentRotater = await handlePosition(page, "rotater");
      await page.mouse.move(currentRotater.x, currentRotater.y);
      await page.mouse.down();
      for (let step = 1; step <= 10; step++) {
        const angle = -Math.PI / 2 + (step / 10) * (Math.PI / 2);
        await page.mouse.move(
          pivot.x + Math.cos(angle) * radius,
          pivot.y + Math.sin(angle) * radius,
          { steps: 2 },
        );
      }
      for (let fine = 0; fine < 12; fine++) {
        const rotation = await page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          return group ? group.rotation() : 0;
        });
        if (Math.abs(rotation - 90) <= 2) break;
        const deltaDeg = 90 - rotation;
        const pointerDeg = rotation - 79.4 + deltaDeg;
        const angle = (pointerDeg * Math.PI) / 180;
        await page.mouse.move(
          pivot.x + Math.cos(angle) * radius,
          pivot.y + Math.sin(angle) * radius,
          { steps: 2 },
        );
      }
      const finalRotation = await page.evaluate(() => {
        const stage = window.Konva.stages[0];
        const group = stage.findOne("#survey-1");
        return group ? group.rotation() : 0;
      });
      if (finalRotation >= 80) {
        rotated = true;
      }
      await page.mouse.up();
    }
    expect(rotated).toBe(true);
}
export function getFixedPointHelpers(page: Page) {
  const fixedPoint = (localX: number, localY: number) =>
    page.evaluate(
      ({ localX, localY }) => {
        const stage = window.Konva.stages[0];
        const group = stage.findOne("#survey-1")!;
        const point = group
          .getAbsoluteTransform()
          .point({ x: localX, y: localY });
        return { x: point.x, y: point.y };
      },
      { localX, localY },
    );
  // Punto opuesto como FRACCIÓN del rect actual: las dimensiones cambian
  // entre pasos (commits previos) y la medición debe usar el rect real en
  // cada instante, no dimensiones asumidas.
  const measureOpposite = async (frac: { x: number; y: number }) => {
    const dims = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne<Konva.Group>("#survey-1")!;
      const rect = group.findOne<Konva.Rect>("Rect")!;
      return { width: rect.width(), height: rect.height() };
    });
    return fixedPoint(frac.x * dims.width, frac.y * dims.height);
  };
  return { fixedPoint, measureOpposite };
}
