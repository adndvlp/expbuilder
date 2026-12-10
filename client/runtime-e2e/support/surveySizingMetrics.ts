import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";

/**
 * Medición estructurada compartida para la paridad Visual Designer / Run Demo
 * / ejecución local (SDD F2 §5, AC-10; H-03 de la auditoría F2).
 *
 * Registra dimensiones lógicas (offset*) y de área útil (client*), scroll,
 * estilos computados, variables de tema, input, navegación, propietario real
 * del scroll y rectángulos normalizados a píxeles lógicos con la escala real
 * de la escena.
 */
export async function collectSurveyMetrics(
  page: Page,
  boxSelector = "#jspsych-survey-surveyjs-container",
) {
  return page.evaluate(({ boxSelector }) => {
    const box = document.querySelector(boxSelector) as HTMLElement | null;
    const host = box?.querySelector(".jspsych-survey-container") as
      | HTMLElement
      | null;
    const root = host?.querySelector(".sd-root-modern") as HTMLElement | null;
    const scroller = root?.querySelector(".sv-scroll__scroller") as
      | HTMLElement
      | null;
    const body = root?.querySelector(".sd-body") as HTMLElement | null;
    const nav = root?.querySelector(".sd-body__navigation") as
      | HTMLElement
      | null;
    const input = root?.querySelector("input") as HTMLElement | null;
    const boxRect = box?.getBoundingClientRect() ?? null;
    const navRect = nav?.getBoundingClientRect() ?? null;
    const inputRect = input?.getBoundingClientRect() ?? null;
    const scale =
      boxRect && box && box.offsetWidth > 0
        ? boxRect.width / box.offsetWidth
        : 1;
    const rectLogical = (rect: DOMRect | null) =>
      rect
        ? {
            top: Math.round((rect.top - (boxRect?.top ?? 0)) / scale),
            bottom: Math.round((rect.bottom - (boxRect?.top ?? 0)) / scale),
            left: Math.round((rect.left - (boxRect?.left ?? 0)) / scale),
            right: Math.round((rect.right - (boxRect?.left ?? 0)) / scale),
            width: Math.round(rect.width / scale),
            height: Math.round(rect.height / scale),
          }
        : null;
    const boxSizes = (el: HTMLElement | null) =>
      el
        ? {
            offsetWidth: el.offsetWidth,
            offsetHeight: el.offsetHeight,
            clientWidth: el.clientWidth,
            clientHeight: el.clientHeight,
            scrollWidth: el.scrollWidth,
            scrollHeight: el.scrollHeight,
            scrollTop: el.scrollTop,
            scrollLeft: el.scrollLeft,
          }
        : null;
    const computed = (el: HTMLElement | null) => {
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        height: style.height,
        minHeight: style.minHeight,
        maxHeight: style.maxHeight,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        boxSizing: style.boxSizing,
        background: style.backgroundColor,
        fontSize: style.fontSize,
        fontFamily: style.fontFamily,
        display: style.display,
        flexDirection: style.flexDirection,
      };
    };
    const scrollOwner =
      box && box.scrollHeight > box.clientHeight + 1
        ? "box"
        : scroller && scroller.scrollHeight > scroller.clientHeight + 1
          ? "scroller"
          : "none";
    const coversUsable = (el: HTMLElement | null, area: HTMLElement | null) =>
      Boolean(
        el &&
          area &&
          el.offsetWidth >= area.clientWidth - 1 &&
          el.offsetHeight >= area.clientHeight - 1,
      );
    return {
      scale,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      box: { ...boxSizes(box), computed: computed(box) },
      host: {
        ...boxSizes(host),
        computed: computed(host),
        attribute: host?.getAttribute("data-expbuilder-survey-height") ?? null,
      },
      root: {
        ...boxSizes(root),
        computed: computed(root),
        classes: root ? Array.from(root.classList) : [],
        themeVariables: root
          ? {
              "--sjs-font-size": getComputedStyle(root).getPropertyValue(
                "--sjs-font-size",
              ),
              "--sjs-base-unit": getComputedStyle(root).getPropertyValue(
                "--sjs-base-unit",
              ),
            }
          : null,
      },
      scroller: scroller
        ? { ...boxSizes(scroller), computed: computed(scroller) }
        : null,
      body: body
        ? {
            offsetHeight: body.offsetHeight,
            paddingBottom: parseFloat(getComputedStyle(body).paddingBottom),
          }
        : null,
      nav: nav
        ? {
            offsetWidth: nav.offsetWidth,
            offsetHeight: nav.offsetHeight,
            rectLogical: rectLogical(navRect),
          }
        : null,
      navGapToBoxBottomLogical:
        boxRect && navRect ? (boxRect.bottom - navRect.bottom) / scale : null,
      input: input
        ? {
            offsetWidth: input.offsetWidth,
            offsetHeight: input.offsetHeight,
            computed: computed(input),
            rectLogical: rectLogical(inputRect),
          }
        : null,
      scrollOwner,
      hostCoversUsableBox: coversUsable(host, box),
      rootCoversUsableBox: coversUsable(root, box),
      rootFillsBox:
        Boolean(root && box) &&
        Math.abs((root as HTMLElement).offsetHeight - (box as HTMLElement).offsetHeight) <= 1,
      stylesheetCount: document.querySelectorAll(
        "#expbuilder-survey-sizing-styles",
      ).length,
      fixedHostCount: document.querySelectorAll(
        "[data-expbuilder-survey-height='fixed']",
      ).length,
    };
  }, { boxSelector });
}

const parityPath = fileURLToPath(
  new URL("../../../docs/verification/survey-sizing/F2-parity.json", import.meta.url),
);

/** Fusiona una sección de entorno en F2-parity.json (evidencia H-03). */
export function writeParitySection(
  environment: string,
  section: unknown,
): void {
  const existing = (() => {
    try {
      return JSON.parse(readFileSync(parityPath, "utf8"));
    } catch {
      return {};
    }
  })();
  existing[environment] = section;
  existing.updatedAt = new Date().toISOString();
  mkdirSync(dirname(parityPath), { recursive: true });
  writeFileSync(parityPath, `${JSON.stringify(existing, null, 2)}\n`);
}

export type SurveyMetrics = Awaited<ReturnType<typeof collectSurveyMetrics>>;

export type SurveySizingContract = {
  boxWidth: number;
  boxHeight: number;
  inputBaseline?: { width: number; height: number; fontSize: string };
};

/**
 * Aserciones automatizadas del contrato visual (H-07): las pruebas FALLAN si
 * las métricas incumplen el contrato, no solo escriben el JSON de evidencia.
 * Aplica a fixtures cortos con alto explícito y navegación inferior visible.
 */
export function assertSurveySizingContract(
  metrics: SurveyMetrics,
  contract: SurveySizingContract,
): void {
  const { boxWidth, boxHeight, inputBaseline } = contract;
  // Elementos DOM requeridos.
  expect(metrics.box, "caja exterior presente").not.toBeNull();
  expect(metrics.host, "host presente").not.toBeNull();
  expect(metrics.root, "raíz presente").not.toBeNull();
  expect(metrics.nav, "navegación inferior presente").not.toBeNull();
  expect(metrics.input, "input presente").not.toBeNull();

  // 1. Caja en píxeles lógicos exactos (tolerancia SDD ±1 por redondeo).
  expect(Math.abs(metrics.box!.offsetWidth! - boxWidth)).toBeLessThanOrEqual(1);
  expect(Math.abs(metrics.box!.offsetHeight! - boxHeight)).toBeLessThanOrEqual(1);
  expect(Math.abs(metrics.box!.clientWidth! - boxWidth)).toBeLessThanOrEqual(1);
  expect(Math.abs(metrics.box!.clientHeight! - boxHeight)).toBeLessThanOrEqual(1);

  // 2. Host y raíz ocupan el área útil de la caja.
  expect(metrics.hostCoversUsableBox, "host cubre el área útil").toBe(true);
  expect(metrics.rootCoversUsableBox, "raíz cubre el área útil").toBe(true);
  expect(metrics.rootFillsBox, "raíz llena la caja").toBe(true);

  // 3. Cadena de alturas coherente (host y raíz siguen a la caja).
  expect(
    Math.abs(metrics.host!.offsetHeight! - metrics.box!.offsetHeight!),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(metrics.root!.offsetHeight! - metrics.host!.offsetHeight!),
  ).toBeLessThanOrEqual(1);

  // 4. Navegación inferior al final de la superficie útil (padding legítimo
  //    del cuerpo ±2 px lógicos, tolerancia del SDD).
  expect(metrics.body?.paddingBottom, "padding inferior del cuerpo medible").toBeGreaterThan(0);
  expect(
    Math.abs(
      (metrics.navGapToBoxBottomLogical ?? Number.NaN) -
        (metrics.body?.paddingBottom ?? Number.NaN),
    ),
  ).toBeLessThanOrEqual(2);

  // 5. Sin scroll innecesario (un único propietario por eje, ninguno activo).
  expect(metrics.scrollOwner, "sin scroll activo").toBe("none");
  expect(metrics.box!.scrollHeight).toBeLessThanOrEqual(
    (metrics.box!.clientHeight ?? 0) + 1,
  );
  expect(metrics.box!.scrollWidth).toBeLessThanOrEqual(
    (metrics.box!.clientWidth ?? 0) + 1,
  );
  if (metrics.scroller) {
    expect(metrics.scroller.scrollHeight).toBeLessThanOrEqual(
      (metrics.scroller.clientHeight ?? 0) + 1,
    );
  }

  // 6. Una sola hoja de estilos y un solo host marcado con alto fijo.
  expect(metrics.stylesheetCount, "hoja única").toBe(1);
  expect(metrics.fixedHostCount, "un solo host marcado").toBe(1);
  expect(metrics.host!.attribute).toBe("fixed");

  // 7. El input conserva dimensiones y tipografía dentro del entorno.
  if (inputBaseline) {
    expect(metrics.input!.offsetWidth).toBe(inputBaseline.width);
    expect(metrics.input!.offsetHeight).toBe(inputBaseline.height);
    expect(metrics.input!.computed?.fontSize).toBe(inputBaseline.fontSize);
  }
}
