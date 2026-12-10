import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, type Page } from "@playwright/test";

export const SURVEY_BOX =
  "[data-scene-node-id='survey-1'] #jspsych-survey-surveyjs-container";

export async function snapshot(page: Page, componentId = "survey-1") {
  return page.evaluate(({ componentId }) => {
    const overlay = document.querySelector("[data-html-scene-overlay]");
    const transformMatch = overlay
      ? getComputedStyle(overlay).transform.match(/matrix\(([^)]+)\)/)
      : null;
    const scale = transformMatch ? Number(transformMatch[1].split(", ")[0]) : 1;
    const box = document.querySelector(
      `[data-scene-node-id='${componentId}'] #jspsych-survey-surveyjs-container`,
    ) as HTMLElement;
    const host = box.querySelector(".jspsych-survey-container") as HTMLElement;
      const root = host.querySelector(".sd-root-modern") as HTMLElement | null;
      const scroller = root?.querySelector(".sv-scroll__scroller") as
        | HTMLElement
        | null;
      const body = root?.querySelector(".sd-body") as HTMLElement | null;
      const nav = root?.querySelector(".sd-body__navigation") as
        | HTMLElement
        | null;
      const pageEl = root?.querySelector(".sd-page") as HTMLElement | null;
      const rect = (el: HTMLElement | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      const boxRect = rect(box);
      const rootRect = rect(root);
      const navRect = rect(nav);
      const pageRect = rect(pageEl);
      const bodyPaddingBottom = body
        ? parseFloat(getComputedStyle(body).paddingBottom)
        : 0;
      return {
        scale,
        boxRect,
        box: {
          offsetW: box.offsetWidth,
          offsetH: box.offsetHeight,
          clientW: box.clientWidth,
          clientH: box.clientHeight,
          scrollW: box.scrollWidth,
          scrollH: box.scrollHeight,
          scrollTop: box.scrollTop,
        },
        host: {
          offsetW: host.offsetWidth,
          offsetH: host.offsetHeight,
          height: host.style.height,
          minHeight: host.style.minHeight,
          boxSizing: host.style.boxSizing,
          minWidth: host.style.minWidth,
          attribute: host.getAttribute("data-expbuilder-survey-height"),
        },
        root: root
          ? {
              offsetW: root.offsetWidth,
              offsetH: root.offsetHeight,
              classes: Array.from(root.classList),
              background: getComputedStyle(root).backgroundColor,
              overflowY: getComputedStyle(root).overflowY,
              scrollW: root.scrollWidth,
              scrollH: root.scrollHeight,
            }
          : null,
        scroller: scroller
          ? {
              clientH: scroller.clientHeight,
              scrollH: scroller.scrollHeight,
              scrollTop: scroller.scrollTop,
              overflowY: getComputedStyle(scroller).overflowY,
            }
          : null,
        bodyPaddingBottom,
        navRect,
        pageRect,
        navGapToRootBottomLogical:
          rootRect && navRect ? (rootRect.bottom - navRect.bottom) / scale : null,
        navAbovePage: !!(navRect && pageRect && navRect.bottom <= pageRect.top),
        rootCoversHost: root
          ? Math.abs(root.offsetHeight - host.offsetHeight) <= 1
          : false,
        rootFillsBox: root
          ? Math.abs(root.offsetHeight - box.offsetHeight) <= 1
          : false,
        input: root
          ? (() => {
              const el = root.querySelector("input");
              return el
                ? {
                    height: el.offsetHeight,
                    font: getComputedStyle(el).fontSize,
                  }
                : null;
            })()
          : null,
        firstInputInPage: root
          ? (() => {
              const el = root.querySelector(".sd-page input");
              return el ? { width: el.offsetWidth } : null;
            })()
          : null,
    };
  }, { componentId });
}

/**
 * ¿Está el elemento completamente dentro del área visible de la caja?
 * (más estricto que Playwright toBeVisible: comprueba el recorte real).
 */
export async function elementInsideBox(
  page: Page,
  locator: ReturnType<Page["locator"]>,
  boxSelector: string,
): Promise<boolean> {
  const boxRect = await page.locator(boxSelector).boundingBox();
  const rect = await locator.boundingBox();
  if (!boxRect || !rect) return false;
  return (
    rect.x >= boxRect.x - 1 &&
    rect.y >= boxRect.y - 1 &&
    rect.x + rect.width <= boxRect.x + boxRect.width + 1 &&
    rect.y + rect.height <= boxRect.y + boxRect.height + 1
  );
}

export async function selectSurvey(page: Page) {
  const survey = page.locator(SURVEY_BOX);
  await expect(survey).toBeVisible();
  await survey.click({ force: true });
  return survey;
}

export async function setSurveySize(
  page: Page,
  width: number | null,
  height: number | null,
) {
  const widthField = page.getByRole("spinbutton", { name: "Width", exact: true });
  const heightField = page.getByRole("spinbutton", {
    name: "Height",
    exact: true,
  });
  if (width === null) {
    await page.getByRole("button", { name: "Set Width to Auto" }).click();
  } else {
    await widthField.fill(String(width));
    await widthField.press("Enter");
  }
  if (height === null) {
    await page.getByRole("button", { name: "Set Height to Auto" }).click();
  } else {
    await heightField.fill(String(height));
    await heightField.press("Enter");
  }
}

export async function activateSurvey(page: Page) {
  await page.locator(SURVEY_BOX).dblclick({ force: true });
}
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const gestureMetricsPath = fileURLToPath(
  new URL(
    "../../../docs/verification/survey-sizing/F3-gesture-metrics.json",
    import.meta.url,
  ),
);

export async function handlePosition(page: Page, name: string) {
  const locate = () =>
    page.evaluate((anchorName) => {
      const stage = window.Konva.stages[0];
      const anchor = stage.findOne(`.${anchorName}`);
      const position = anchor?.getAbsolutePosition();
      if (!position) return null;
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
    const group = stage.findOne("#survey-1");
    const rects = group?.find?.("Rect") ?? [];
    const rect = rects[0];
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
      .find("Line")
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
export function writeGestureMetrics(section: string, data: unknown) {
  const existing = (() => {
    try {
      return JSON.parse(readFileSync(gestureMetricsPath, "utf8"));
    } catch {
      return {};
    }
  })();
  existing[section] = data;
  existing.updatedAt = new Date().toISOString();
  mkdirSync(
    fileURLToPath(
      new URL(
        "../../../docs/verification/survey-sizing",
        import.meta.url,
      ),
    ),
    { recursive: true },
  );
  writeFileSync(gestureMetricsPath, `${JSON.stringify(existing, null, 2)}\n`);
}
