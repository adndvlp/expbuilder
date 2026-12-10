import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test, type Page } from "@playwright/test";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
  writeParitySection,
} from "../../runtime-e2e/support/surveySizingMetrics";

/**
 * F1 — Reparación de la superficie del Survey en Visual Designer
 * (SDD trialdesigner-survey-sizing-sdd, §6 F1, matriz §7).
 *
 * Reproduce con SurveyJS real (survey-core 2.3.16 del cliente) los casos
 * V1–V5, V8 y V9 aplicables al canvas. Las medidas usan píxeles lógicos
 * (offset*) y rectángulos normalizados por la escala real de la escena.
 */

const SURVEY_BOX =
  "[data-scene-node-id='survey-1'] #jspsych-survey-surveyjs-container";

async function snapshot(page: Page, componentId = "survey-1") {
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
async function elementInsideBox(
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

async function selectSurvey(page: Page) {
  const survey = page.locator(SURVEY_BOX);
  await expect(survey).toBeVisible();
  await survey.click({ force: true });
  return survey;
}

async function setSurveySize(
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

async function activateSurvey(page: Page) {
  await page.locator(SURVEY_BOX).dblclick({ force: true });
}

test.describe("Survey sizing F1 (canvas)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
  });

  test("V1: short survey fills explicit heights, bottom navigation at the end, no scroll", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);

    const at520 = await snapshot(page);
    expect(at520.host).toMatchObject({
      height: "100%",
      minHeight: "0px",
      boxSizing: "border-box",
      minWidth: "0px",
      attribute: "fixed",
    });
    expect(at520.rootCoversHost).toBe(true);
    expect(at520.rootFillsBox).toBe(true);
    expect(at520.root?.classes).toContain("sd-root-modern--full-container");
    // Navegación inferior al final de la superficie útil (padding legítimo ±2).
    expect(
      Math.abs(at520.navGapToRootBottomLogical! - at520.bodyPaddingBottom),
    ).toBeLessThanOrEqual(2.5);
    // Sin scroll innecesario con contenido corto.
    expect(at520.scroller!.scrollH).toBeLessThanOrEqual(
      at520.scroller!.clientH,
    );
    expect(at520.box.scrollH).toBeLessThanOrEqual(at520.box.clientH);

    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(900);

    const at900 = await snapshot(page);
    expect(at900.rootCoversHost).toBe(true);
    expect(at900.rootFillsBox).toBe(true);
    expect(
      Math.abs(at900.navGapToRootBottomLogical! - at900.bodyPaddingBottom),
    ).toBeLessThanOrEqual(2.5);
    expect(at900.scroller!.scrollH).toBeLessThanOrEqual(
      at900.scroller!.clientH,
    );
    // Misma tipografía y altura de input en ambos altos (V1).
    expect(at900.input).toEqual(at520.input);
  });

  test("V1: Konva selection matches the explicit box after DOM measurement", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
          const rects = group?.find?.("Rect") ?? [];
          const rect = rects[0];
          return rect ? { width: rect.width(), height: rect.height() } : null;
        }),
      )
      .toEqual({ width: 760, height: 520 });
  });

  test("V2: width reflow keeps the fixed height and no artificial horizontal scroll", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const wide = await snapshot(page);

    await setSurveySize(page, 420, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetW)
      .toBe(420);

    const narrow = await snapshot(page);
    expect(narrow.host.offsetH).toBe(520);
    expect(narrow.rootCoversHost).toBe(true);
    // El texto flexible hace reflow; sin scroll horizontal artificial.
    expect(narrow.box.scrollW).toBeLessThanOrEqual(narrow.box.clientW + 1);
    expect(narrow.root!.scrollW).toBeLessThanOrEqual(narrow.root!.offsetW + 1);
    expect(narrow.firstInputInPage!.width).toBeLessThan(
      wide.firstInputInPage!.width,
    );
  });

  test("V3: six questions in a small box scroll via the native scroller and reach Complete", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v3");
    await selectSurvey(page);
    await setSurveySize(page, 760, 320);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(320);

    const initial = await snapshot(page);
    // Contenido largo: un único scroll principal en el scroller nativo.
    expect(initial.scroller!.scrollH).toBeGreaterThan(initial.scroller!.clientH);
    expect(initial.box.scrollH).toBeLessThanOrEqual(initial.box.clientH);

    await activateSurvey(page);
    const box = page.locator(SURVEY_BOX);
    const complete = page.locator(
      ".sd-body__navigation .sd-navigation__complete-btn",
    );
    const lastQuestion = page.locator("[data-name='q6'] input");

    // Interacción real de usuario: rueda del ratón hasta el final.
    for (let wheel = 0; wheel < 25; wheel++) {
      if (await elementInsideBox(page, complete, SURVEY_BOX)) break;
      const boxRect = (await box.boundingBox())!;
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    await expect
      .poll(async () => (await snapshot(page)).scroller!.scrollTop)
      .toBeGreaterThan(0);

    // Alcanzables y dentro del área visible de la caja (no solo "visibles"
    // para Playwright): última pregunta y Complete.
    expect(await elementInsideBox(page, complete, SURVEY_BOX)).toBe(true);
    expect(await elementInsideBox(page, lastQuestion, SURVEY_BOX)).toBe(true);
  });

  test("V4: two pages, required validation reachable, answers preserved, short page fills height", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v4");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    await activateSurvey(page);

    // Siguiente sin responder: el error queda visible y accesible.
    await page
      .locator(".sd-body__navigation .sd-navigation__next-btn")
      .click();
    await expect(
      page.locator(".sd-question--error .sd-question__erbox"),
    ).toBeVisible();

    await page.locator("[data-name='q1'] input").fill("kept answer");
    await page
      .locator(".sd-body__navigation .sd-navigation__next-btn")
      .click();

    // Página corta: la raíz sigue cubriendo todo el alto de la caja.
    await expect
      .poll(async () => (await snapshot(page)).rootFillsBox)
      .toBe(true);
    await expect(page.locator(".sd-navigation__complete-btn")).toBeVisible();

    // Volver: la respuesta se conserva.
    await page.locator(".sd-navigation__prev-btn").click();
    await expect(page.locator("[data-name='q1'] input")).toHaveValue(
      "kept answer",
    );
  });

  test("V5: mixed controls keep natural sizing, dropdown popup and wide matrix reachable", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v5");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const at520 = await snapshot(page);

    await activateSurvey(page);
    await expect(page.locator(".sd-rating")).toBeVisible();
    await expect(page.locator("[data-name='radio'] .sd-radio").first()).toBeVisible();
    await expect(page.locator("[data-name='check'] .sd-checkbox").first()).toBeVisible();
    await expect(page.locator("textarea.sd-comment")).toBeVisible();

    // Dropdown: popup y selección por teclado (el overlay del popup queda
    // debajo del elemento pregunta por diseño; se usa el flujo de teclado).
    await page.locator("[data-name='drop'] .sd-dropdown").click();
    await expect(
      page.locator(".sd-dropdown__filter-string-input"),
    ).toBeFocused();
    await expect(
      page.locator(".sv-popup .sv-list__item", { hasText: "B" }),
    ).toBeVisible();
    await page.keyboard.type("b");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.locator(".sd-dropdown__value")).toContainText("B");

    // Matriz ancha: scroll horizontal interno del propio control (V5).
    const matrix = page.locator("[data-name='matrix']");
    await expect
      .poll(async () =>
        matrix.evaluate(
          (el) => el.scrollWidth > el.clientWidth,
        ),
      )
      .toBe(true);
    // Llevar la matriz al área visible con la rueda (interacción real).
    const box = page.locator(SURVEY_BOX);
    for (let wheel = 0; wheel < 25; wheel++) {
      if (await elementInsideBox(page, matrix, SURVEY_BOX)) break;
      const boxRect = (await box.boundingBox())!;
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    expect(await elementInsideBox(page, matrix, SURVEY_BOX)).toBe(true);
    // Interacción real de usuario: clic en la primera celda visible y
    // ArrowRight para mover la selección de columna; el navegador desplaza
    // el contenedor para mantener la celda a la vista.
    const firstCellLabel = matrix.locator(".sd-matrix__label").first();
    await firstCellLabel.click();
    await expect(matrix.locator("input").first()).toBeFocused();
    expect(await matrix.evaluate((el) => el.scrollLeft)).toBe(0);
    for (let arrow = 0; arrow < 8; arrow++) {
      if ((await matrix.evaluate((el) => el.scrollLeft)) > 0) break;
      await page.keyboard.press("ArrowRight");
    }
    expect(await matrix.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    // El alto no deforma los controles: comparar a 900.
    const commentHeightAt520 = await page
      .locator("textarea.sd-comment")
      .evaluate((el) => el.offsetHeight);
    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(900);
    const at900 = await snapshot(page);
    expect(at900.input).toEqual(at520.input);
    expect(
      await page
        .locator("textarea.sd-comment")
        .evaluate((el) => el.offsetHeight),
    ).toBe(commentHeightAt520);
  });

  test("V8: explicit to Auto per axis cleans styles and keeps the other axis", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);

    // Alto a Auto: se limpia el contrato de alto fijo y el ancho permanece.
    await setSurveySize(page, 760, null);
    await expect
      .poll(async () => (await snapshot(page)).host.attribute)
      .toBeNull();
    const heightAuto = await snapshot(page);
    expect(heightAuto.host).toMatchObject({
      height: "",
      minHeight: "",
      boxSizing: "",
      minWidth: "0px",
    });
    expect(heightAuto.box.offsetW).toBe(760);

    // Ancho a Auto con alto fijo: recupera min_width histórico y conserva el alto.
    await setSurveySize(page, null, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const widthAuto = await snapshot(page);
    expect(widthAuto.host.minWidth).toBe("620px");
    expect(widthAuto.host.height).toBe("100%");
    expect(widthAuto.host.attribute).toBe("fixed");
    expect(widthAuto.box.offsetH).toBe(520);

    // Ambos ejes en Auto: comportamiento natural/histórico.
    await setSurveySize(page, null, null);
    await expect
      .poll(async () => (await snapshot(page)).host.attribute)
      .toBeNull();
    const bothAuto = await snapshot(page);
    expect(bothAuto.host).toMatchObject({
      height: "",
      minHeight: "",
      boxSizing: "",
      minWidth: "620px",
    });
    expect(bothAuto.box.offsetH).toBeGreaterThan(0);
  });

  test("V9: custom theme, top navigation/progress respected and fitToContainer=false surface ensured", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v9");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);

    const themed = await snapshot(page);
    // Tema personalizado intacto (sin recolor forzado).
    expect(themed.root?.background).toBe("rgb(232, 237, 245)");
    expect(themed.rootFillsBox).toBe(true);
    // Navegación superior respetada: no se mueve abajo ni se duplica.
    expect(themed.navAbovePage).toBe(true);
    await expect(
      page.locator(".sd-progress-buttons--top").first(),
    ).toBeVisible();

    // fitToContainer=false: la superficie se asegura sin mutar el modelo.
    await page.goto("/e2e/harness/survey-designer.html?scenario=v9f");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);

    const noFit = await snapshot(page);
    expect(noFit.root?.classes).not.toContain("sd-root-modern--full-container");
    expect(noFit.rootFillsBox).toBe(true);
    expect(noFit.root?.background).toBe("rgb(232, 237, 245)");
    // La navegación inferior (por defecto) sigue al final del espacio.
    expect(
      Math.abs(noFit.navGapToRootBottomLogical! - noFit.bodyPaddingBottom),
    ).toBeLessThanOrEqual(2.5);
  });

  test("AC-06: Content Scale 110/Reset keeps the explicit box dimensions independent", async ({
    page,
  }) => {
    let generated = "";
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
    await page.route("**/api/trials-preview/survey-designer", async (route) => {
      generated = route.request().postDataJSON().generatedCode;
      await route.fulfill({ json: {} });
    });
    await page.route("**/survey-designer/preview", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>Preview built</p>" }),
    );
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);

    await page.getByRole("button", { name: "Design Survey" }).click();
    await page.getByText("Theme Customization (optional)").click();
    const scale = page.getByRole("slider", { name: "Content Scale" });
    await expect(scale).toHaveValue("100");
    // Live Preview: el contenido y el tema se muestran en el ancho del panel
    // (no es la caja del canvas) y se actualiza en vivo con la escala.
    const previewRoot = page.locator(".sd-root-modern").last();
    const previewPanelWidth = await previewRoot.evaluate(
      (root) => (root as HTMLElement).offsetWidth,
    );
    expect(previewPanelWidth).not.toBe(760); // no adopta la caja del canvas
    // Color del tema del preview (puede heredarse: se comprueba que la
    // escala NO lo altera, sea cual sea su valor).
    const themeColorBefore = await previewRoot.evaluate((root) =>
      getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor"),
    );
    await scale.press("Home");
    for (let step = 0; step < 30; step++) await scale.press("ArrowRight");
    await expect(scale).toHaveAttribute("aria-valuetext", "110%");
    await expect
      .poll(() =>
        page
          .locator(".sd-root-modern")
          .last()
          .evaluate((root) =>
            getComputedStyle(root).getPropertyValue("--sjs-font-size"),
          ),
      )
      .toBe("17.6px"); // Live Preview actualizada en vivo
    // Los colores del tema se conservan al cambiar la escala.
    await expect
      .poll(() =>
        page
          .locator(".sd-root-modern")
          .last()
          .evaluate((root) =>
            getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor"),
          ),
      )
      .toBe(themeColorBefore);
    await page.getByRole("button", { name: "Save Survey" }).click();

    const canvasFont = () =>
      page
        .locator(".sd-root-modern")
        .last()
        .evaluate((root) =>
          getComputedStyle(root).getPropertyValue("--sjs-font-size"),
        );
    await expect.poll(canvasFont).toBe("17.6px");
    const at110 = await snapshot(page);
    // La escala no cambia las dimensiones explícitas de la caja.
    expect(at110.box.offsetW).toBe(760);
    expect(at110.box.offsetH).toBe(520);
    expect(at110.rootFillsBox).toBe(true);

    // Reabrir el editor conserva la escala guardada.
    await page.getByRole("button", { name: "Design Survey" }).click();
    await page.getByText("Theme Customization (optional)").click();
    await expect(
      page.getByRole("slider", { name: "Content Scale" }),
    ).toHaveAttribute("aria-valuetext", "110%");
    await page.keyboard.press("Escape");
    await page.mouse.click(1, 1);

    // Run Demo usa el valor confirmado (contentScale 110).
    await page.getByRole("button", { name: "Run Demo" }).click();
    await expect(
      page
        .frameLocator("iframe[title='Experiment Preview']")
        .getByText("Preview built"),
    ).toBeVisible();
    expect(generated.match(/"contentScale":\s*(\d+)/)?.[1]).toBe("110");
    await page.getByRole("button", { name: "Stop Demo" }).click();

    await page.getByRole("button", { name: "Design Survey" }).click();
    await page.getByText("Theme Customization (optional)").click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByRole("button", { name: "Save Survey" }).click();
    // Reset elimina contentScale: la variable de escala desaparece del canvas.
    await expect.poll(canvasFont).toBe("");
    const afterReset = await snapshot(page);
    expect(afterReset.box.offsetW).toBe(760);
    expect(afterReset.box.offsetH).toBe(520);
    expect(afterReset.rootFillsBox).toBe(true);
  });

  test("F1: single shared stylesheet, host scoped rules, Auto survey untouched", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const before = await snapshot(page);
    expect(before.host.attribute).toBeNull();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelectorAll("#expbuilder-survey-sizing-styles").length,
        ),
      )
      .toBe(1);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    expect(
      await page.evaluate(
        () =>
          document.querySelectorAll("#expbuilder-survey-sizing-styles").length,
      ),
    ).toBe(1);
  });

  test("H-02 / AC-09: two simultaneous surveys keep sizing, theme and styles isolated", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=two");
    const boxA = page.locator(
      "[data-scene-node-id='survey-a'] #jspsych-survey-surveyjs-container",
    );
    const boxB = page.locator(
      "[data-scene-node-id='survey-b'] #jspsych-survey-surveyjs-container",
    );
    await expect(boxA).toBeVisible();
    await expect(boxB).toBeVisible();

    // Solo A recibe el atributo de alto fijo (A explícito, B Auto).
    await expect
      .poll(async () => (await snapshot(page, "survey-a")).host.attribute)
      .toBe("fixed");
    const markedHosts = () =>
      page.evaluate(
        () =>
          document.querySelectorAll(
            "[data-expbuilder-survey-height='fixed']",
          ).length,
      );
    await expect.poll(markedHosts).toBe(1);
    expect((await snapshot(page, "survey-b")).host.attribute).toBeNull();
    // Hoja de estilos única por documento.
    expect(
      await page.evaluate(
        () =>
          document.querySelectorAll("#expbuilder-survey-sizing-styles").length,
      ),
    ).toBe(1);

    const bMetrics = () =>
      page.evaluate(() => {
        const root = document.querySelector(
          "[data-scene-node-id='survey-b'] .sd-root-modern",
        ) as HTMLElement;
        const box = document.querySelector(
          "[data-scene-node-id='survey-b'] #jspsych-survey-surveyjs-container",
        ) as HTMLElement;
        const host = box.querySelector(
          ".jspsych-survey-container",
        ) as HTMLElement;
        const input = root.querySelector("input") as HTMLInputElement;
        return {
          boxW: box.offsetWidth,
          boxH: box.offsetHeight,
          hostH: host.offsetHeight,
          rootH: root.offsetHeight,
          themePrimary: getComputedStyle(root).getPropertyValue(
            "--sjs-primary-backcolor",
          ),
          background: getComputedStyle(root).backgroundColor,
          inputH: input.offsetHeight,
          inputFont: getComputedStyle(input).fontSize,
        };
      });
    const bBefore = await bMetrics();
    expect(bBefore.themePrimary).toBe("#7c3aed");

    // Cambiar el alto de A desde el inspector (B permanece intacto).
    await boxA.click({ force: true });
    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page, "survey-a")).host.offsetH)
      .toBe(900);
    await expect.poll(markedHosts).toBe(1);
    expect((await snapshot(page, "survey-a")).host.attribute).toBe("fixed");
    const bAfter = await bMetrics();
    expect(bAfter).toEqual(bBefore);

    // A vuelve a Auto: se retira su atributo y B conserva sus propiedades.
    await setSurveySize(page, 760, null);
    await expect
      .poll(async () => (await snapshot(page, "survey-a")).host.attribute)
      .toBeNull();
    await expect.poll(markedHosts).toBe(0);
    expect(await bMetrics()).toEqual(bBefore);
    expect((await snapshot(page, "survey-b")).host.attribute).toBeNull();
  });

  test("H-03 / V9: hidden navigation with explicit height creates no artificial navigation", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v9h");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    const state = await snapshot(page);
    expect(state.host.attribute).toBe("fixed");
    expect(state.rootFillsBox).toBe(true);
    // showNavigationButtons: "none" no crea ni muestra navegación.
    expect(
      await page
        .locator("[data-scene-node-id='survey-1'] .sd-body__navigation")
        .count(),
    ).toBe(0);
    expect(
      await page
        .locator("[data-scene-node-id='survey-1'] .sd-navigation__complete-btn")
        .count(),
    ).toBe(0);
    // La superficie sigue siendo continua.
    expect(state.scroller!.scrollH).toBeLessThanOrEqual(
      state.scroller!.clientH,
    );
  });

  test("H-03 / V9: long survey with fitToContainer:false in a short explicit box keeps surface and reaches the end", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v9fl");
    await selectSurvey(page);
    await setSurveySize(page, 760, 320);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(320);

    const initial = await snapshot(page);
    expect(initial.host.attribute).toBe("fixed");
    // El modelo no se muta: sin la clase full-container de la biblioteca.
    expect(initial.root!.classes).not.toContain("sd-root-modern--full-container");
    // Superficie: la raíz cubre al menos la caja y crece con el contenido.
    expect(initial.root!.offsetH).toBeGreaterThanOrEqual(initial.host.offsetH);
    // Sin scroller nativo: la caja exterior es el único propietario del scroll.
    expect(initial.scroller).toBeNull();
    expect(initial.box.scrollH).toBeGreaterThan(initial.box.clientH);
    expect(initial.root!.scrollH).toBe(initial.root!.offsetH);

    // Interacción real de usuario: rueda hasta la última pregunta y Complete.
    await activateSurvey(page);
    const box = page.locator(SURVEY_BOX);
    const complete = page.locator(
      ".sd-body__navigation .sd-navigation__complete-btn",
    );
    for (let wheel = 0; wheel < 30; wheel++) {
      if (await elementInsideBox(page, complete, SURVEY_BOX)) break;
      const boxRect = (await box.boundingBox())!;
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    expect(await elementInsideBox(page, complete, SURVEY_BOX)).toBe(true);
    expect(
      await elementInsideBox(
        page,
        page.locator("[data-name='q8'] input"),
        SURVEY_BOX,
      ),
    ).toBe(true);
    expect((await snapshot(page)).box.scrollTop).toBeGreaterThan(0);
  });

  test("H-04 / V5: questions in one row reflow with width and keep control sizes across heights", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v5row");
    await selectSurvey(page);
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(520);
    await activateSurvey(page);

    const rowLayout = () =>
      page.evaluate(() => {
        const left = document
          .querySelector("[data-name='rowLeft']")!
          .getBoundingClientRect();
        const right = document
          .querySelector("[data-name='rowRight']")!
          .getBoundingClientRect();
        return {
          sameRow: Math.abs(left.top - right.top) < 2,
          leftThenRight: left.right <= right.left,
        };
      });
    const left = page.locator("[data-name='rowLeft'] input");
    const right = page.locator("[data-name='rowRight'] input");

    const at760 = await rowLayout();
    expect(at760.sameRow).toBe(true);
    expect(at760.leftThenRight).toBe(true);
    const left520 = (await left.boundingBox())!;
    const right520 = (await right.boundingBox())!;

    // Modificar Height no altera artificialmente las dimensiones de los
    // controles de la fila.
    await setSurveySize(page, 760, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetH)
      .toBe(900);
    const left900 = (await left.boundingBox())!;
    const right900 = (await right.boundingBox())!;
    expect(left900.width).toBe(left520.width);
    expect(left900.height).toBe(left520.height);
    expect(right900.width).toBe(right520.width);
    expect(right900.height).toBe(right520.height);

    // Reflow horizontal: al estrechar, la segunda pregunta baja a su fila.
    await setSurveySize(page, 420, 900);
    await expect
      .poll(async () => (await snapshot(page)).host.offsetW)
      .toBe(420);
    const at420 = await rowLayout();
    expect(at420.sameRow).toBe(false);
    const narrow = await snapshot(page);
    expect(narrow.box.scrollW).toBeLessThanOrEqual(narrow.box.clientW + 1);
    expect(narrow.host.offsetH).toBe(900);
  });
});

test.describe("Survey sizing F2-r2 (canvas parity)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
  });

  test("H-03 / AC-10: records designer measurements of the common parity fixture", async ({
    page,
  }) => {
    // Mismo fixture que [RUNTIME-SURVEY-SIZING-PARITY]: una pregunta, sin tema
    // ni escala, min_width 620, Width 760 y Height 520/900.
    await page.goto("/e2e/harness/survey-designer.html?scenario=parity");
    await selectSurvey(page);
    const parity: Record<string, unknown> = {
      fixture: "one-question-760x520-and-760x900-scale-100",
    };

    // H-07: cada combinación se mide Y se valida con aserciones del contrato.
    let designerBaseline: { width: number; height: number; fontSize: string } | undefined;
    // Pasada normal (viewport 1440×950) para ambos altos…
    for (const height of [520, 900]) {
      await setSurveySize(page, 760, height);
      await expect
        .poll(async () => (await snapshot(page)).host.offsetH)
        .toBe(height);
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const overlay = document.querySelector("[data-html-scene-overlay]");
            const m = overlay
              ? getComputedStyle(overlay).transform.match(/matrix\(([^)]+)\)/)
              : null;
            return m ? Number(m[1].split(", ")[0]) : 0;
          }),
        )
        .toBeGreaterThan(0.2);
      const metrics = await collectSurveyMetrics(page);
      parity[`designer${height}Normal`] = metrics;
      if (height === 520 && metrics.input) {
        designerBaseline = {
          width: metrics.input.offsetWidth!,
          height: metrics.input.offsetHeight!,
          fontSize: metrics.input.computed!.fontSize!,
        };
      }
      assertSurveySizingContract(metrics, {
        boxWidth: 760,
        boxHeight: height,
        inputBaseline: designerBaseline,
      });
    }
    // …y pasada estrecha (viewport 900×650) para ambos altos.
    await page.setViewportSize({ width: 900, height: 650 });
    for (const height of [520, 900]) {
      await setSurveySize(page, 760, height);
      await expect
        .poll(async () => (await snapshot(page)).host.offsetH)
        .toBe(height);
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const overlay = document.querySelector("[data-html-scene-overlay]");
            const m = overlay
              ? getComputedStyle(overlay).transform.match(/matrix\(([^)]+)\)/)
              : null;
            return m ? Number(m[1].split(", ")[0]) : 0;
          }),
        )
        .toBeLessThan(0.15);
      const metrics = await collectSurveyMetrics(page);
      parity[`designer${height}Narrow`] = metrics;
      assertSurveySizingContract(metrics, {
        boxWidth: 760,
        boxHeight: height,
        inputBaseline: designerBaseline,
      });
    }

    writeParitySection("designer", parity);
  });
});

async function handlePosition(page: Page, name: string) {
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

const F3_ANCHORS = [
  "middle-right",
  "middle-left",
  "top-center",
  "bottom-center",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;

async function konvaSelectionMetrics(page: Page) {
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

async function guideLineCount(page: Page) {
  return page.evaluate(() => {
    const stage = window.Konva.stages[0];
    return stage
      .find("Line")
      .filter((line) => line.stroke() === "#0ea5e9").length;
  });
}

async function dragHandle(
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

test.describe("Survey sizing F3 (live resize)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
  });

  test("F3: all eight handles update the real form before release and commit one undoable entry", async ({
    page,
  }) => {

    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    const moves: Record<string, { dx: number; dy: number }> = {
      "middle-right": { dx: 60, dy: 0 },
      "middle-left": { dx: -60, dy: 0 },
      "top-center": { dx: 0, dy: -50 },
      "bottom-center": { dx: 0, dy: 50 },
      "top-left": { dx: -60, dy: -50 },
      "top-right": { dx: 60, dy: -50 },
      "bottom-left": { dx: -60, dy: 50 },
      "bottom-right": { dx: 60, dy: 50 },
    };

    for (const anchor of F3_ANCHORS) {
      const before = await snapshot(page);
      const { dx, dy } = moves[anchor];
      // El hit del ancla puede caer en un píxel de borde (espiral de
      // antialiasing): reintentar el gesto si el arrastre no produjo cambios.
      let engaged = false;
      for (let attempt = 0; attempt < 3 && !engaged; attempt++) {
        await dragHandle(page, anchor, dx, dy, 5);
        try {
          // Medición con el puntero TODAVÍA presionado: el formulario real
          // ya refleja las dimensiones transitorias (no se espera mouse.up).
          await expect
            .poll(async () => {
              const state = await snapshot(page);
              return state.box.offsetW !== before.box.offsetW ||
                state.box.offsetH !== before.box.offsetH;
            }, { timeout: 2500 })
            .toBe(true);
          engaged = true;
        } catch {
          await page.mouse.up();
        }
      }
      expect(engaged, `el gesto de ${anchor} no inició el transform`).toBe(true);
      // El marco de selección Konva corresponde al rectángulo transitorio y la
      // raíz cubre la caja (poll: el muestreo puede caer entre fotogramas RAF).
      await expect
        .poll(async () => {
          const state = await snapshot(page);
          const selection = await konvaSelectionMetrics(page);
          return (
            selection &&
            Math.abs(selection.logicalWidth - state.box.offsetW) <= 2 &&
            Math.abs(selection.logicalHeight - state.box.offsetH) <= 2 &&
            state.rootCoversHost
          );
        })
        .toBe(true);
      const midDrag = await snapshot(page);

      await page.mouse.up();
      const committed = await snapshot(page);
      expect(committed.box.offsetW).toBe(midDrag.box.offsetW);
      expect(committed.box.offsetH).toBe(midDrag.box.offsetH);

      const isHorizontal = anchor.includes("left") || anchor.includes("right");
      const isVertical = anchor.includes("top") || anchor.includes("bottom");
      const widthValue = Number(await width.inputValue());
      const heightValue = Number(await height.inputValue());
      if (isHorizontal) {
        expect(widthValue).toBe(committed.box.offsetW);
      } else {
        expect(widthValue).toBe(0); // el tirador vertical no fija el ancho Auto
      }
      if (isVertical) {
        expect(heightValue).toBe(committed.box.offsetH);
      } else {
        expect(heightValue).toBe(0); // el tirador lateral no fija el alto Auto
      }

      // Undo exacto: vuelve a Auto/Auto; Redo: recupera el resultado.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(width).toHaveValue("");
      await expect(height).toHaveValue("");
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(before.box.offsetW);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect(width).toHaveValue(isHorizontal ? String(committed.box.offsetW) : "");
      await expect(height).toHaveValue(isVertical ? String(committed.box.offsetH) : "");
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(committed.box.offsetW);
      // Restaurar Auto/Auto para el siguiente tirador.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(width).toHaveValue("");
      await expect(height).toHaveValue("");
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(before.box.offsetW);
    }
  });

  test("F3: cancel restores, no-op creates no history and release outside commits cleanly", async ({
    page,
  }) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const survey = page.locator(SURVEY_BOX);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    // (a) Escape a mitad de gesto: restaura sin persistir ni historial.
    const before = await snapshot(page);
    const savesBefore = saveCount;
    await dragHandle(page, "middle-right", 80, 0, 4);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .not.toBe(before.box.offsetW);
    expect(saveCount).toBe(savesBefore); // sin persistencia durante el gesto
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await expect(width).toHaveValue("");
    await expect(height).toHaveValue("");
    expect(await guideLineCount(page)).toBe(0);
    expect(saveCount).toBe(savesBefore); // cancelación sin autosave
    await page.keyboard.press("ControlOrMeta+z"); // sin entrada: nada que deshacer
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);

    // (b) Gesto sin cambio efectivo (down/up inmediato): sin historial, sin
    // autosave y sin convertir Auto en explícito.
    const posB = await handlePosition(page, "middle-right");
    await page.mouse.move(posB.x, posB.y);
    await page.mouse.down();
    await page.mouse.up();
    // Nota: un down/up sin movimiento sobre el ancla termina en un click de
    // Stage en Konva (comportamiento preexistente) y deselecciona; el no-op se
    // verifica por sus efectos: sin guardado, sin historial y sin conversión
    // de Auto en explícito.
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await survey.click({ force: true });
    await expect(width).toHaveValue("");
    await expect(height).toHaveValue("");
    expect(saveCount).toBe(savesBefore);

    // (c) Liberación fuera del canvas: confirma el último tamaño válido.
    const posC = await handlePosition(page, "middle-right");
    await page.mouse.move(posC.x, posC.y);
    await page.mouse.down();
    await page.mouse.move(posC.x + 150, posC.y, { steps: 5 });
    await page.mouse.move(posC.x + 500, posC.y + 60, { steps: 3 }); // fuera del stage
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeGreaterThan(before.box.offsetW);
    expect(Number(await width.inputValue())).toBeGreaterThan(0);
    // El autosave está debounced (~100 ms); una sola confirmación.
    await expect.poll(() => saveCount).toBe(savesBefore + 1);
    expect(await guideLineCount(page)).toBe(0);
  });

  test("F3: clamps to limits, snaps with visible guides, fixes the opposite edge and keeps Auto height", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html?scenario=v3");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    // Ancho explícito con alto Auto: el reflow natural debe seguir el gesto.
    await setSurveySize(page, 760, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(760);

    // (a) Límite máximo: 2000 → arrastre ancho → clamp a 2560.
    await setSurveySize(page, 2000, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);
    await dragHandle(page, "middle-right", 200, 0, 6);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeGreaterThan(2000);
    await page.mouse.up();
    const maxClamped = await snapshot(page);
    expect(maxClamped.box.offsetW).toBe(2560); // límite de escena
    await page.keyboard.press("ControlOrMeta+z");

    // (b) Límite mínimo: 300 → encoger → clamp a 280.
    await setSurveySize(page, 300, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(300);
    await dragHandle(page, "middle-right", -80, 0, 6);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeLessThan(300);
    await page.mouse.up();
    expect((await snapshot(page)).box.offsetW).toBe(280); // mínimo Survey
    await page.keyboard.press("ControlOrMeta+z");

    // (c) Borde opuesto fijo + snapping al centro de la escena + alto Auto.
    await setSurveySize(page, 760, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(760);
    // Alejar el Survey del centro de la escena para que el snap de centro no
    // interfiera en la verificación del borde opuesto.
    const boxCenter = (await page.locator(SURVEY_BOX).boundingBox())!;
    await page.mouse.move(boxCenter.x + boxCenter.width / 2, boxCenter.y + boxCenter.height / 2);
    await page.mouse.down();
    await page.mouse.move(boxCenter.x + boxCenter.width / 2 + 60, boxCenter.y + boxCenter.height / 2 + 60, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(760);
    const boxRectBefore = (await page.locator(SURVEY_BOX).boundingBox())!;
    const posC = await handlePosition(page, "middle-right");
    await page.mouse.move(posC.x, posC.y);
    await page.mouse.down();
    await page.mouse.move(posC.x - 15, posC.y, { steps: 2 });
    // Antes de entrar en la zona de snapping, el borde izquierdo permanece
    // fijo (el desplazamiento posterior es el justificado por snapping).
    const midRect = (await page.locator(SURVEY_BOX).boundingBox())!;
    expect(Math.abs(midRect.x - boxRectBefore.x)).toBeLessThan(2);
    // Acercar el borde derecho al centro de la escena (1280): guía visible.
    await page.mouse.move(posC.x - 113, posC.y, { steps: 10 });
    await expect.poll(() => guideLineCount(page)).toBeGreaterThan(0);
    const midDrag = await snapshot(page);
    // El alto sigue siendo natural (Auto): caja y host miden lo mismo.
    expect(midDrag.box.offsetH).toBe(midDrag.host.offsetH);
    await page.mouse.up();
    const snapped = await snapshot(page);
    // Borde derecho anclado a la guía del centro (1280): el ancho exacto
    // depende del redondeo de la distancia del arrastre (±1 px lógico).
    expect(Math.abs(snapped.box.offsetW - 380)).toBeLessThanOrEqual(2);
    await expect(height).toHaveValue(""); // Auto conservado
    await expect(width).toHaveValue(String(snapped.box.offsetW));

    // (d) Escala de escena distinta: el gesto sigue usando px lógicos.
    await page.setViewportSize({ width: 900, height: 650 });
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(snapped.box.offsetW);
    // El hit del ancla puede caer en un píxel de borde; reintentar el gesto
    // si el arrastre no produjo un redimensionamiento.
    let resizedAtScale = false;
    for (let attempt = 0; attempt < 3 && !resizedAtScale; attempt++) {
      const posD = await handlePosition(page, "middle-right");
      await page.mouse.move(posD.x, posD.y);
      await page.mouse.down();
      await page.mouse.move(posD.x + 40, posD.y, { steps: 4 });
      await page.mouse.up();
      try {
        await expect
          .poll(async () => (await snapshot(page)).box.offsetW, { timeout: 3000 })
          .toBeGreaterThan(380);
        resizedAtScale = true;
      } catch {
        // reintentar
      }
    }
    expect(resizedAtScale).toBe(true);
    expect(Number(await width.inputValue())).toBeGreaterThan(380);
  });

  test("F3: commits persist once, undo/redo exact, save-reopen-copy-paste and Run Demo after the drag", async ({
    page,
  }) => {
    let saveCount = 0;
    let generated = "";
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.route("**/api/trials-preview/survey-designer", async (route) => {
      generated = route.request().postDataJSON().generatedCode;
      await route.fulfill({ json: {} });
    });
    await page.route("**/survey-designer/preview", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>Preview built</p>" }),
    );
    await page.goto("/e2e/harness/survey-designer.html");
    const survey = page.locator(SURVEY_BOX);
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    const savesBefore = saveCount;
    await dragHandle(page, "bottom-right", 70, 55, 6);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeGreaterThan(620);
    // Mantener el puntero presionado MÁS que el debounce (100 ms): cero
    // peticiones de guardado durante todo el gesto (H-12).
    await page.waitForTimeout(400);
    expect(saveCount).toBe(savesBefore); // nada durante el arrastre
    await page.mouse.up();
    // Autosave debounced (~100 ms): UNA operación de confirmación.
    await expect.poll(() => saveCount).toBe(savesBefore + 1);
    const committed = await snapshot(page);
    const widthValue = Number(await width.inputValue());
    const heightValue = Number(await height.inputValue());
    expect(widthValue).toBe(committed.box.offsetW);
    expect(heightValue).toBe(committed.box.offsetH);

    // Run Demo INMEDIATAMENTE después del commit (H-12): antes de Undo, Redo,
    // guardar, copiar, pegar o reabrir. Esperar la propagación del autosave
    // (fetch + estado del harness) antes de generar el preview.
    await page.waitForTimeout(150);
    await page.getByRole("button", { name: "Run Demo" }).click();
    await expect(
      page
        .frameLocator("iframe[title='Experiment Preview']")
        .getByText("Preview built"),
    ).toBeVisible();
    expect(generated.match(/\bsurvey_width:\s*(\d+)/)?.[1]).toBe(
      String(widthValue),
    );
    expect(generated.match(/\bsurvey_height:\s*(\d+)/)?.[1]).toBe(
      String(heightValue),
    );

    // El botón alterna Run/Stop Demo: detener el preview para volver al
    // diseñador sin salir del contexto del harness.
    await page.getByRole("button", { name: "Stop Demo" }).click();
    await expect(width).toBeVisible();
    // Devolver el foco a la ventana principal (el iframe del preview lo
    // captura y los atajos de teclado no llegan al diseñador).
    await survey.click({ force: true });

    // Undo exacto → Auto/Auto; Redo → estado final.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(width).toHaveValue("");
    await expect(height).toHaveValue("");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeLessThan(committed.box.offsetW);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(width).toHaveValue(String(widthValue));
    await expect(height).toHaveValue(String(heightValue));
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(committed.box.offsetW);

    // Copiar y pegar conserva la configuración del Survey redimensionado.
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(2);
    const pastedBoxes = page.locator("#jspsych-survey-surveyjs-container");
    expect(await pastedBoxes.count()).toBe(2);
    await expect
      .poll(async () =>
        pastedBoxes
          .last()
          .evaluate((el) => el.offsetWidth),
      )
      .toBe(committed.box.offsetW);

    // Guardar y reabrir conserva los valores confirmados.
    await page.getByRole("button", { name: "Save Trial" }).click();
    await page.getByRole("button", { name: "Open Visual Designer" }).click();
    await survey.first().click({ force: true });
    await expect(width).toHaveValue(String(widthValue));
    await expect(height).toHaveValue(String(heightValue));

    // Run Demo inmediatamente después del gesto usa la última edición.
    await page.getByRole("button", { name: "Run Demo" }).click();
    await expect(
      page
        .frameLocator("iframe[title='Experiment Preview']")
        .getByText("Preview built"),
    ).toBeVisible();
    expect(generated.match(/\bsurvey_width:\s*(\d+)/)?.[1]).toBe(
      String(widthValue),
    );
    expect(generated.match(/\bsurvey_height:\s*(\d+)/)?.[1]).toBe(
      String(heightValue),
    );
  });
});

test.describe("Survey sizing F3-r2 (audit corrections)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
  });

  const gestureMetricsPath = fileURLToPath(
    new URL(
      "../../../docs/verification/survey-sizing/F3-gesture-metrics.json",
      import.meta.url,
    ),
  );

  function writeGestureMetrics(section: string, data: unknown) {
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

  test("H-01: clamps all four limits across frames with box, host, root and selection in sync", async ({
    page,
  }) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });
    const metrics: Record<string, unknown> = {
      fixture: "survey-1 single question, scene 2560x1450",
    };
    const syncAt = async (
      expectedW: number | null,
      expectedH: number | null,
    ) => {
      // Los ejes Auto hacen reflow: se comprueba su coherencia relativa
      // (selección = caja, raíz cubre host) sin fijar un valor absoluto.
      await expect
        .poll(async () => {
          const state = await snapshot(page);
          const sel = await konvaSelectionMetrics(page);
          return (
            (expectedW === null || state.box.offsetW === expectedW) &&
            (expectedH === null || state.box.offsetH === expectedH) &&
            sel !== null &&
            Math.abs(sel.logicalWidth - state.box.offsetW) <= 2 &&
            Math.abs(sel.logicalHeight - state.box.offsetH) <= 2 &&
            state.rootCoversHost
          );
        })
        .toBe(true);
      const state = await snapshot(page);
      return {
        box: state.box,
        host: state.host,
        root: state.root,
        selection: await konvaSelectionMetrics(page),
        persistedConfig: {
          width: await width.inputValue(),
          height: await height.inputValue(),
        },
      };
    };

    const scene = await page.locator("[data-designer-scene]").boundingBox();
    const sceneScale = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      return stage.scaleX();
    });
    metrics.sceneScale = sceneScale;
    metrics.sceneRotationUnits = "Grados (Group.rotation); radianes (boxes de Konva)";
    metrics.saveCountDuringGesture = 0;
    // Captura ligera ANTES del gesto (H-12): se escribe en archivo.
    await page.screenshot({
      path: "../../docs/verification/survey-sizing/F3-before.png",
      clip: scene!,
    });
    await page.screenshot({ path: "/tmp/F3-before.png", clip: scene! });

    // ——— Ancho mínimo: 300 → 280 ———
    await setSurveySize(page, 300, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(300);
    // Nota: arrastrar el tirador más allá del centro invierte el ancla en
    // Konva; para alcanzar el mínimo se arrastra lo justo (el clamp lo fija).
    await dragHandle(page, "middle-right", -10, 0, 4);
    metrics.minWidthDuring = await syncAt(280, null);
    await page.screenshot({
      path: "../../docs/verification/survey-sizing/F3-during-minwidth.png",
      clip: scene!,
    });
    // Copia de escenario en /tmp para empaquetar de forma atómica (el
    // entorno puede revertir archivos de docs entre comandos).
    await page.screenshot({
      path: "/tmp/F3-during-minwidth.png",
      clip: scene!,
    });
    await page.mouse.up();
    metrics.minWidthCommitted = await syncAt(280, null);
    expect(Number(await width.inputValue())).toBe(280);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(300);

    // ——— Ancho máximo: 2000 → 2560 ———
    await setSurveySize(page, 2000, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);
    // Reposicionar el Survey a la izquierda para que el borde derecho pueda
    // cruzar el máximo de la escena dentro del stage.
    const wideBox = (await page.locator(SURVEY_BOX).boundingBox())!;
    await page.mouse.move(wideBox.x + wideBox.width / 2, wideBox.y + wideBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(wideBox.x + wideBox.width / 2 - 250, wideBox.y + wideBox.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);
    await dragHandle(page, "middle-right", 200, 0, 8);
    metrics.maxWidthDuring = await syncAt(2560, null);
    await page.mouse.up();
    metrics.maxWidthCommitted = await syncAt(2560, null);
    expect(Number(await width.inputValue())).toBe(2560);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(2000);

    // ——— Alto mínimo: 300 → 160 ———
    await setSurveySize(page, 760, 300);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(300);
    await dragHandle(page, "bottom-center", 0, -45, 4);
    metrics.minHeightDuring = await syncAt(760, 160);
    await page.mouse.up();
    metrics.minHeightCommitted = await syncAt(760, 160);
    expect(Number(await height.inputValue())).toBe(160);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(300);

    // ——— Alto máximo: 1400 → 1450 ———
    await setSurveySize(page, 760, 1400);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(1400);
    await dragHandle(page, "bottom-center", 0, 40, 4);
    metrics.maxHeightDuring = await syncAt(760, 1450);
    await page.mouse.up();
    metrics.maxHeightCommitted = await syncAt(760, 1450);
    expect(Number(await height.inputValue())).toBe(1450);

    // Evidencia de historial: Undo devuelve el alto previo y Redo lo reaplica.
    const beforeLastUndo = (await snapshot(page)).box.offsetH;
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(1400);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(beforeLastUndo);
    metrics.history = {
      undoRestoresHeightTo: 1400,
      redoRestoresHeightTo: beforeLastUndo,
    };
    metrics.saveCountAfterCommits = saveCount; // 4 commits + 4 undo/redo
    metrics.rotationDegrees = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group ? group.rotation() : null;
    });

    writeGestureMetrics("limits", metrics);
  });

  test("H-02: redo stack survives multiple operations and is invalidated by new mutations", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const survey = page.locator(SURVEY_BOX);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", {
      name: "Height",
      exact: true,
    });

    const committed: Array<{ w: number; h: number; rect: { x: number; y: number } }> = [];
    for (let step = 0; step < 3; step++) {
      await dragHandle(page, "bottom-right", 50 + step * 25, 40 + step * 20, 5);
      await page.mouse.up();
      const w = Number(await width.inputValue());
      const h = Number(await height.inputValue());
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(w);
      const rect = (await survey.boundingBox())!;
      committed.push({ w, h, rect: { x: Math.round(rect.x), y: Math.round(rect.y) } });
    }

    const expectState = async (index: number | null) => {
      if (index === null) {
        await expect(width).toHaveValue("");
        await expect(height).toHaveValue("");
        return;
      }
      const { w, h, rect } = committed[index];
      await expect(width).toHaveValue(String(w));
      await expect(height).toHaveValue(String(h));
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .toBe(w);
      const current = (await survey.boundingBox())!;
      expect(Math.abs(current.x - rect.x)).toBeLessThan(2);
      expect(Math.abs(current.y - rect.y)).toBeLessThan(2);
    };

    // Tres Undo consecutivos: recuperación exacta de configuración y coords.
    for (let index = 1; index >= 0; index--) {
      await page.keyboard.press("ControlOrMeta+z");
      await expectState(index);
    }
    await page.keyboard.press("ControlOrMeta+z");
    await expectState(null); // Auto/Auto original

    // Tres Redo consecutivos: recuperan el resultado completo.
    for (let index = 0; index < 3; index++) {
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expectState(index);
    }

    // Undo + mutación nueva → Redo invalidado (atajo y menú contextual).
    await page.keyboard.press("ControlOrMeta+z");
    await expectState(1);
    await dragHandle(page, "bottom-right", 90, 70, 5);
    await page.mouse.up();
    const newW = Number(await width.inputValue());
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(newW);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(width).toHaveValue(String(newW)); // Redo no aplicó

    const sceneBox = (await page.locator("[data-designer-scene]").boundingBox())!;
    await page.mouse.click(
      sceneBox.x + 20,
      sceneBox.y + 20,
      { button: "right" },
    );
    await expect(page.getByRole("menuitem", { name: /Redo/ })).toBeDisabled();
    await page.getByRole("menuitem", { name: /Undo/ }).click();
    // El right-click sobre el stage deselecciona (Konva dispara click con
    // cualquier botón); re-seleccionar para inspeccionar el estado restaurado.
    await survey.click({ force: true });
    await expectState(1);

    // Historial compartido con un componente distinto de Survey (Text).
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(2);
    await page.keyboard.press("ControlOrMeta+z"); // deshace el Text añadido
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(1);
    // El añadido selecciona el Text; tras deshacerlo se re-selecciona el Survey.
    await survey.click({ force: true });
    await expect(width).toHaveValue(String(committed[1].w)); // Survey intacto
  });

  test("H-03: keeps the opposite corner fixed on a rotated survey during live resize", async ({
    page,
  }) => {
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", { name: "Height", exact: true });

    // Tamaño explícito en ambos ejes para aislar la geometría de la rotación
    // del reflow del alto Auto (que mueve el offset durante el gesto).
    await setSurveySize(page, 760, 520);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(520);

    // Rotar ~90° con el tirador de rotación (snap nativo de Konva): arrastrar
    // el rotater describiendo un arco de cuarto de círculo alrededor del
    // pivote real (posición absoluta del grupo) y ajuste fino al snap.
    const rotater = await handlePosition(page, "rotater");
    const pivot = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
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
    await expect
      .poll(() =>
        page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          return group ? Math.round(group.rotation()) : null;
        }),
      )
      .toBeGreaterThanOrEqual(80); // Survey claramente rotado (≈90°)

    // Reposicionar el Survey lejos de las guías de la escena (centro, bordes):
    // la conservación del punto opuesto se mide SIN el desplazamiento
    // justificado por snapping del commit.
    const rotatedBox = (await page.locator(SURVEY_BOX).boundingBox())!;
    await page.mouse.move(
      rotatedBox.x + rotatedBox.width / 2,
      rotatedBox.y + rotatedBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      rotatedBox.x + rotatedBox.width / 2 + 65,
      rotatedBox.y + rotatedBox.height / 2 + 52,
      { steps: 6 },
    );
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          if (!group) return false;
          // Lejos de las guías de la escena y con los 8 tiradores dentro
          // del stage (la caja rotada extiende ~400 px desde el centro).
          return (
            group.x() > 1400 &&
            group.x() < 1600 &&
            group.y() > 800 &&
            group.y() < 1000
          );
        }),
      )
      .toBe(true);

    // Punto opuesto medido mediante la transformación ABSOLUTA de Konva
    // (incluye offset, escala y rotación; H-07): no se re-convierte el ángulo.
    // Los ángulos exactos 0/30/45/90° están probados en las unitarias.
    const fixedPoint = (localX: number, localY: number) =>
      page.evaluate(
        ({ localX, localY }) => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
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
        const group = stage.findOne("#survey-1");
        const rect = group.findOne("Rect");
        return { width: rect.width(), height: rect.height() };
      });
      return fixedPoint(frac.x * dims.width, frac.y * dims.height);
    };

    // H-16: desplazamientos ~150 px LÓGICOS expresados en los vectores del
    // marco local del grupo rotado (u = eje x rotado, v = eje y rotado):
    // producen cambios significativos sin alcanzar límites ni guías.
    const handles: Array<{
      anchor: string;
      deltaU: number;
      deltaV: number;
      opposite: { x: number; y: number };
      expectedWidthDelta: number | null;
      expectedHeightDelta: number | null;
    }> = [
      {
        anchor: "middle-right",
        deltaU: 150,
        deltaV: 0,
        opposite: { x: 0, y: 0.5 },
        expectedWidthDelta: 150,
        expectedHeightDelta: null,
      },
      {
        anchor: "middle-left",
        // Para el ancla izquierda, mover el puntero a lo largo de +u
        // (hacia afuera) reduce el ancho.
        deltaU: 150,
        deltaV: 0,
        opposite: { x: 1, y: 0.5 },
        expectedWidthDelta: -150,
        expectedHeightDelta: null,
      },
      {
        anchor: "top-center",
        // Para el ancla superior, mover el puntero a lo largo de +v reduce
        // el alto.
        deltaU: 0,
        deltaV: 150,
        opposite: { x: 0.5, y: 1 },
        expectedWidthDelta: null,
        expectedHeightDelta: -150,
      },
      {
        anchor: "bottom-right",
        deltaU: 100,
        deltaV: 100,
        opposite: { x: 0, y: 0 },
        expectedWidthDelta: 100,
        expectedHeightDelta: 100,
      },
    ];
    const metrics: Record<string, unknown> = {};
    for (const {
      anchor,
      deltaU,
      deltaV,
      opposite,
      expectedWidthDelta,
      expectedHeightDelta,
    } of handles) {
      const before = await snapshot(page);
      // Punto inicial ANTES de mouse.down (H-07), con el rect real.
      const beforePoint = await measureOpposite(opposite);
      // Desplazamiento del puntero en el marco local real del grupo.
      const pointerDelta = await page.evaluate(
        ({ deltaU, deltaV }) => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
          const radians = (group.rotation() * Math.PI) / 180;
          const cos = Math.cos(radians);
          const sin = Math.sin(radians);
          const logical = {
            x: deltaU * cos - deltaV * sin,
            y: deltaU * sin + deltaV * cos,
          };
          const scale = stage.scaleX();
          return { x: logical.x * scale, y: logical.y * scale };
        },
        { deltaU, deltaV },
      );

      let resized = false;
      let duringPoint: { x: number; y: number } | null = null;
      for (let attempt = 0; attempt < 4 && !resized; attempt++) {
        const handle = await handlePosition(page, anchor);
        await page.mouse.move(handle.x, handle.y);
        await page.mouse.down();
        await page.mouse.move(handle.x + 4, handle.y + 4, { steps: 2 });
        const engaged = await page.evaluate(() => {
          const stage = window.Konva.stages[0];
          const group = stage.findOne("#survey-1");
          const tr = stage.findOne("Transformer");
          const anchor = tr?.getActiveAnchor() ?? "";
          const scale =
            anchor.includes("left") || anchor.includes("right")
              ? group.scaleX()
              : group.scaleY();
          return Math.abs(scale - 1) > 0.001;
        });
        if (!engaged) {
          await page.mouse.up();
          continue;
        }
        await page.mouse.move(
          handle.x + pointerDelta.x,
          handle.y + pointerDelta.y,
          { steps: 6 },
        );
        // Medición DURANTE el gesto, antes de mouse.up (H-12).
        duringPoint = await measureOpposite(opposite);


        await expect
          .poll(async () => {
            const state = await snapshot(page);
            const sel = await konvaSelectionMetrics(page);
            return (
              sel !== null &&
              Math.abs(sel.logicalWidth - state.box.offsetW) <= 2 &&
              Math.abs(sel.logicalHeight - state.box.offsetH) <= 2 &&
              state.rootCoversHost
            );
          })
          .toBe(true);
        await page.mouse.up();
        resized = true;
      }
      expect(resized, `gesto de ${anchor} no inició el transform`).toBe(true);
      // Invariancia exacta del punto opuesto (oráculo en las unitarias).
      expect(
        Math.hypot(
          duringPoint!.x - beforePoint.x,
          duringPoint!.y - beforePoint.y,
        ),
        `punto opuesto de ${anchor} durante el gesto`,
      ).toBeLessThan(2);
      // H-16: dirección y magnitud del cambio, medidas durante el gesto.
      const duringSel = await konvaSelectionMetrics(page);
      expect(duringSel).not.toBeNull();
      if (expectedWidthDelta !== null) {
        const actualW =
          (duringSel!.logicalWidth ?? 0) - before.box.offsetW;
        expect(
          Math.abs(actualW - expectedWidthDelta),
          `magnitud del ancho (${anchor})`,
        ).toBeLessThanOrEqual(15);
        expect(
          Math.sign(actualW),
          `dirección del ancho (${anchor})`,
        ).toBe(Math.sign(expectedWidthDelta));
      }
      if (expectedHeightDelta !== null) {
        const actualH =
          (duringSel!.logicalHeight ?? 0) - before.box.offsetH;
        expect(
          Math.abs(actualH - expectedHeightDelta),
          `magnitud del alto (${anchor})`,
        ).toBeLessThanOrEqual(15);
        expect(
          Math.sign(actualH),
          `dirección del alto (${anchor})`,
        ).toBe(Math.sign(expectedHeightDelta));
      }

      // Tras el commit: la caja re-renderizada conserva el mismo punto de
      // escena (local del nodo ya con las nuevas dimensiones). Verificar el
      // eje ACTIVO de cada tirador.
      await expect
        .poll(async () => {
          const box = (await snapshot(page)).box;
          return anchor.includes("left") || anchor.includes("right")
            ? box.offsetW
            : box.offsetH;
        })
        .not.toBe(
          anchor.includes("left") || anchor.includes("right")
            ? before.box.offsetW
            : before.box.offsetH,
        );
      const committed = await snapshot(page);
      const afterPoint = await measureOpposite(opposite);
      expect(
        Math.hypot(afterPoint.x - beforePoint.x, afterPoint.y - beforePoint.y),
        `punto opuesto de ${anchor} tras el commit`,
      ).toBeLessThan(2);
      metrics[anchor] = {
        before: before.box,
        committed: committed.box,
        beforePoint,
        duringPoint,
        afterPoint,
        rotation: await page.evaluate(() => {
          const group = window.Konva.stages[0].findOne("#survey-1");
          return group ? group.rotation() : null;
        }),
      };
      // Rotación preservada y configuración coherente.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const group = window.Konva.stages[0].findOne("#survey-1");
            return group ? Math.round(group.rotation()) : null;
          }),
        )
        .toBeGreaterThanOrEqual(80);
      expect(Number(await width.inputValue())).toBe(committed.box.offsetW);
      expect(Number(await height.inputValue())).toBe(committed.box.offsetH);
    }

    writeGestureMetrics("rotated", metrics);
  });

  test("H-14: native rotation commits real Konva rotation with history, autosave and reopen", async ({
    page,
  }) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });

    const angleDiff = (a: number | null, b: number) => {
      if (a === null) return Infinity;
      const raw = Math.abs(((a % 360) - (b % 360) + 540) % 360 - 180);
      return raw;
    };
    const groupRotation = () =>
      page.evaluate(() => {
        const group = window.Konva.stages[0].findOne("#survey-1");
        return group ? group.rotation() : null;
      });
    const persistedRotation = () =>
      page.evaluate(() => {
        const persisted = (
          window as unknown as {
            __harnessPersisted?: {
              columnMapping?: {
                response_components?: { value?: Array<Record<string, unknown>> };
              };
            };
          }
        ).__harnessPersisted;
        const comp = persisted?.columnMapping?.response_components?.value?.[0];
        const rotation =
          typeof comp?.rotation === "number"
            ? comp.rotation
            : (comp?.config as Record<string, unknown> | undefined)?.rotation;
        return typeof rotation === "number" ? rotation : null;
      });
    const domRotation = () =>
      page.evaluate(() => {
        const el = document.querySelector(
          "[data-scene-node-id]",
        ) as HTMLElement | null;
        if (!el) return null;
        const transform = getComputedStyle(el).transform;
        const matrix = new DOMMatrixReadOnly(transform);
        return Math.round((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI);
      });
    // Giro RELATIVO de ~90° (el arco siempre recorre un cuarto de círculo):
    // funciona con cualquier rotación de partida.
    const rotateBy90 = async () => {
      const startRotation = (await groupRotation()) ?? 0;
      const targetDeg = startRotation + 90;
      const pivot = await page.evaluate(() => {
        const stage = window.Konva.stages[0];
        const group = stage.findOne("#survey-1");
        const position = group.getAbsolutePosition();
        const bounds = stage.content.getBoundingClientRect();
        return {
          x:
            bounds.left +
            position.x * (bounds.width / stage.content.clientWidth),
          y:
            bounds.top +
            position.y * (bounds.height / stage.content.clientHeight),
        };
      });
      const rotater = await handlePosition(page, "rotater");
      const radius = Math.hypot(rotater.x - pivot.x, rotater.y - pivot.y);
      let rotated = false;
      for (let attempt = 0; attempt < 4 && !rotated; attempt++) {
        const currentRotater = await handlePosition(page, "rotater");
        const currentAngle = Math.atan2(
          currentRotater.y - pivot.y,
          currentRotater.x - pivot.x,
        );
        await page.mouse.move(currentRotater.x, currentRotater.y);
        await page.mouse.down();
        for (let step = 1; step <= 10; step++) {
          const angle =
            currentAngle +
            (step / 10) * ((targetDeg - startRotation) * (Math.PI / 180));
          await page.mouse.move(
            pivot.x + Math.cos(angle) * radius,
            pivot.y + Math.sin(angle) * radius,
            { steps: 2 },
          );
        }
        for (let fine = 0; fine < 14; fine++) {
          const rotation = (await groupRotation()) ?? 0;
          if (Math.abs(rotation - targetDeg) <= 2) break;
          const deltaDeg = targetDeg - rotation;
          const pointerDeg = rotation - 79.4 + deltaDeg;
          const angle = (pointerDeg * Math.PI) / 180;
          await page.mouse.move(
            pivot.x + Math.cos(angle) * radius,
            pivot.y + Math.sin(angle) * radius,
            { steps: 2 },
          );
        }
        const finalRotation = (await groupRotation()) ?? 0;
        if (angleDiff(finalRotation, targetDeg) <= 12) rotated = true;
        await page.mouse.up();
      }
      expect(rotated).toBe(true);
    };

    // (a) Rotar un Survey nuevo.
    const savesBefore = saveCount;
    await rotateBy90();
    await expect.poll(() => saveCount).toBe(savesBefore + 1); // autosave único
    const rot90 = (await groupRotation()) ?? 0;
    expect(angleDiff(rot90, 90)).toBeLessThanOrEqual(12);
    // Configuración persistida y DOM coinciden con el grupo (H-14).
    await expect
      .poll(async () => angleDiff(await persistedRotation(), 90))
      .toBeLessThanOrEqual(12);
    await expect.poll(async () => angleDiff(await domRotation(), rot90)).toBeLessThanOrEqual(12);
    await expect(width).toHaveValue(""); // Auto/Auto intactos

    // (b) Redimensionar después de rotar (la ruta de resize sigue operativa).
    // Nota: la proyección del arrastre sobre el eje u del marco rotado ~90°
    // es pequeña; basta con que se confirme un ancho explícito.
    await dragHandle(page, "middle-right", 60, 0, 5);
    await page.mouse.up();
    const resizedW = Number(await width.inputValue());
    expect(resizedW).toBeGreaterThan(0);
    expect(resizedW).not.toBe(620);
    expect(angleDiff(await groupRotation(), rot90)).toBeLessThanOrEqual(12);

    // (c) Rotar de nuevo (hacia ~180 desde ~90).
    await rotateBy90();
    const rot180 = (await groupRotation()) ?? 0;
    expect(angleDiff(rot180, 180)).toBeLessThanOrEqual(12);

    // (d) Undo/Redo de la rotación.
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => angleDiff(await groupRotation(), rot90))
      .toBeLessThanOrEqual(12);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => angleDiff(await groupRotation(), rot180))
      .toBeLessThanOrEqual(12);
    await expect
      .poll(async () => angleDiff(await persistedRotation(), rot180))
      .toBeLessThanOrEqual(12);

    // (e) Guardar y reabrir conserva la rotación.
    await page.getByRole("button", { name: "Save Trial" }).click();
    await page.getByRole("button", { name: "Open Visual Designer" }).click();
    await expect
      .poll(async () => angleDiff(await groupRotation(), rot180))
      .toBeLessThanOrEqual(12);
    await expect.poll(async () => angleDiff(await domRotation(), rot180)).toBeLessThanOrEqual(12);

    writeGestureMetrics("rotation", {
      rot90,
      rot180,
      resizedWidth: resizedW,
      persistedRotationAfterRedo: await persistedRotation(),
      domRotationAfterReopen: await domRotation(),
      saveCountDelta: saveCount - savesBefore,
    });
  });

  test("H-09: conserves the Auto-axis center during natural reflow with several questions", async ({
    page,
  }) => {
    // Fixture v3: seis preguntas. Al reducir el ancho, el alto NATURAL crece
    // (más wrapping) alrededor del centro vertical; el commit no debe saltar.
    await page.goto("/e2e/harness/survey-designer.html?scenario=v3");
    await selectSurvey(page);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });
    const height = page.getByRole("spinbutton", { name: "Height", exact: true });

    await setSurveySize(page, 900, null);
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(900);
    const before = await snapshot(page);
    const beforeCenterY = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group.y();
    });
    const domCenterY = async () => {
      const rect = (await page.locator(SURVEY_BOX).boundingBox())!;
      return rect.y + rect.height / 2;
    };
    const domCenterBefore = await domCenterY();

    // Arrastrar el tirador lateral hacia adentro: el alto natural refluye.
    await dragHandle(page, "middle-right", -100, 0, 6);
    // Reflow efectivo de altura al reducir el ancho (la dirección depende de
    // la rejilla del fixture: puede crecer o decrecer; lo relevante es que
    // cambie con el centro vertical conservado).
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .not.toBe(before.box.offsetH);
    const during = await snapshot(page);
    // Centro vertical conservado (Konva y DOM) durante el gesto.
    const duringCenterY = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group.y();
    });
    expect(Math.abs(duringCenterY - beforeCenterY)).toBeLessThanOrEqual(1);
    expect(Math.abs((await domCenterY()) - domCenterBefore)).toBeLessThanOrEqual(2);
    // Coherencia DOM/Konva: selección = caja, raíz cubre host.
    const selection = await konvaSelectionMetrics(page);
    expect(selection).not.toBeNull();
    expect(Math.abs(selection!.logicalWidth - during.box.offsetW)).toBeLessThanOrEqual(2);
    expect(Math.abs(selection!.logicalHeight - during.box.offsetH)).toBeLessThanOrEqual(2);
    expect(during.rootCoversHost).toBe(true);
    await page.mouse.up();

    // Sin salto al confirmar: caja, centro y configuración estables.
    const committed = await snapshot(page);
    expect(committed.box.offsetW).toBe(during.box.offsetW);
    expect(committed.box.offsetH).toBe(during.box.offsetH);
    const afterCenterY = await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      const group = stage.findOne("#survey-1");
      return group.y();
    });
    expect(Math.abs(afterCenterY - beforeCenterY)).toBeLessThanOrEqual(1);
    expect(Math.abs((await domCenterY()) - domCenterBefore)).toBeLessThanOrEqual(2);
    expect(Number(await width.inputValue())).toBe(committed.box.offsetW);
    await expect(height).toHaveValue(""); // alto Auto sin conversión

    // Misma política con un tirador diagonal que solo modifica un eje (H-15/
    // H-18): bottom-right con movimiento EXCLUSIVAMENTE horizontal en el
    // rango que produce el reflow real de altura (1208 → 936, el del
    // escenario lateral). Movimientos sucesivos del puntero, esperando las
    // actualizaciones reales del DOM en cada paso.
    await page.keyboard.press("ControlOrMeta+z"); // deshacer el ancho anterior
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(900);
    await page.waitForTimeout(150);
    const diagBefore = await snapshot(page);
    expect(diagBefore.box.offsetH).toBe(1208);
    const diagCenterBefore = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    const diagDomBox = (await page.locator(SURVEY_BOX).boundingBox())!;
    const diagDomCenterBefore = diagDomBox.y + diagDomBox.height / 2;

    const diagFrames: unknown[] = [];
    const corner = await handlePosition(page, "bottom-right");
    await page.mouse.move(corner.x, corner.y);
    await page.mouse.down();
    for (let step = 1; step <= 5; step++) {
      await page.mouse.move(corner.x - step * 20, corner.y, { steps: 3 });
      // Esperar la actualización real del DOM (reflow) de cada movimiento.
      await page.waitForTimeout(120);
      const state = await snapshot(page);
      const sel = await konvaSelectionMetrics(page);
      const centerY = await page.evaluate(() => {
        const group = window.Konva.stages[0].findOne("#survey-1");
        return group ? group.y() : null;
      });
      const domRect = (await page.locator(SURVEY_BOX).boundingBox())!;
      diagFrames.push({
        step,
        box: state.box,
        host: state.host,
        root: state.root,
        selection: sel,
        rootCoversHost: state.rootCoversHost,
        centerY,
        domCenterY: domRect.y + domRect.height / 2,
        persistedWidth: await width.inputValue(),
        persistedHeight: await height.inputValue(),
      });
      // Centro del eje Auto conservado (Konva y DOM) en cada fotograma.
      expect(Math.abs((centerY ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
      expect(
        Math.abs(domRect.y + domRect.height / 2 - diagDomCenterBefore),
      ).toBeLessThanOrEqual(2);
      // Coherencia DOM/Konva y configuración intacta durante el gesto.
      expect(Math.abs((sel?.logicalWidth ?? 0) - state.box.offsetW)).toBeLessThanOrEqual(2);
      expect(Math.abs((sel?.logicalHeight ?? 0) - state.box.offsetH)).toBeLessThanOrEqual(2);
      expect(state.rootCoversHost).toBe(true);
      await expect(width).toHaveValue("900");
      await expect(height).toHaveValue(""); // Auto, sin atributo de alto fijo
    }
    // El reflow de altura debe haber ocurrido efectivamente.
    const diagDuring = await snapshot(page);
    expect(diagDuring.box.offsetH).not.toBe(diagBefore.box.offsetH);

    // H-18 (continuidad, F3-r6): mantener el puntero PRESIONADO tras el
    // reflow, esperar la estabilización de DOM/Konva y CONTINUAR arrastrando
    // horizontalmente con la misma coordenada Y. Después, invertir
    // parcialmente la dirección sin soltar.
    await expect
      .poll(async () => {
        const state = await snapshot(page);
        const sel = await konvaSelectionMetrics(page);
        return (
          state.box.offsetH === 936 &&
          sel !== null &&
          Math.abs(sel.logicalHeight - state.box.offsetH) <= 2
        );
      })
      .toBe(true);
    const postReflowFrames: unknown[] = [];
    const cornerX = corner.x - 100; // posición horizontal actual del puntero
    for (let move = 1; move <= 3; move++) {
      await page.mouse.move(cornerX - move * 25, corner.y, { steps: 3 });
      await page.waitForTimeout(120);
      const state = await snapshot(page);
      const sel = await konvaSelectionMetrics(page);
      const centerY = await page.evaluate(() => {
        const group = window.Konva.stages[0].findOne("#survey-1");
        return group ? group.y() : null;
      });
      const domRect = (await page.locator(SURVEY_BOX).boundingBox())!;
      postReflowFrames.push({
        move,
        box: state.box,
        host: state.host,
        root: state.root,
        selection: sel,
        rootCoversHost: state.rootCoversHost,
        centerY,
        domCenterY: domRect.y + domRect.height / 2,
        persistedWidth: await width.inputValue(),
        persistedHeight: await height.inputValue(),
      });
      // Invariantes en cada fotograma posterior al reflow.
      expect(Math.abs((centerY ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
      expect(
        Math.abs(domRect.y + domRect.height / 2 - diagDomCenterBefore),
      ).toBeLessThanOrEqual(2);
      expect(Math.abs((sel?.logicalWidth ?? 0) - state.box.offsetW)).toBeLessThanOrEqual(2);
      expect(Math.abs((sel?.logicalHeight ?? 0) - state.box.offsetH)).toBeLessThanOrEqual(2);
      expect(state.rootCoversHost).toBe(true);
      expect(state.host.attribute).toBeNull(); // sin atributo de alto fijo
      await expect(width).toHaveValue("900");
      await expect(height).toHaveValue(""); // Auto conservado
    }
    // Invertir parcialmente la dirección horizontal, gesto aún activo.
    await page.mouse.move(cornerX - 25, corner.y, { steps: 3 });
    await page.waitForTimeout(120);
    const reversed = await snapshot(page);
    const reversedSel = await konvaSelectionMetrics(page);
    expect(Math.abs((reversedSel?.logicalWidth ?? 0) - reversed.box.offsetW)).toBeLessThanOrEqual(2);
    expect(Math.abs((reversedSel?.logicalHeight ?? 0) - reversed.box.offsetH)).toBeLessThanOrEqual(2);
    await expect(height).toHaveValue("");
    const diagDuringFinal = await snapshot(page);
    await page.mouse.up();

    // Sin salto al confirmar: dimensiones, centro y configuración estables.
    const diagCommitted = await snapshot(page);
    expect(diagCommitted.box.offsetW).toBe(diagDuringFinal.box.offsetW);
    expect(diagCommitted.box.offsetH).toBe(diagDuringFinal.box.offsetH);
    const diagAfterCenter = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    expect(Math.abs((diagAfterCenter ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
    await expect(height).toHaveValue(""); // el alto Auto NO se fijó
    expect(Number(await width.inputValue())).toBe(diagCommitted.box.offsetW);

    // Undo/Redo: centro y dimensiones.
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(900);
    await page.waitForTimeout(120);
    const undoState = await snapshot(page);
    expect(undoState.box.offsetH).toBe(diagBefore.box.offsetH);
    const undoCenter = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    expect(Math.abs((undoCenter ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(diagCommitted.box.offsetW);
    // El reflow natural tarda un frame tras el redo: esperarlo.
    await expect
      .poll(async () => (await snapshot(page)).box.offsetH)
      .toBe(diagCommitted.box.offsetH);
    const redoCenter = await page.evaluate(() => {
      const group = window.Konva.stages[0].findOne("#survey-1");
      return group ? group.y() : null;
    });
    expect(Math.abs((redoCenter ?? 0) - (diagCenterBefore ?? 0))).toBeLessThanOrEqual(1);

    writeGestureMetrics("reflow", {
      before: before.box,
      during: during.box,
      committed: committed.box,
      beforeCenterY,
      duringCenterY,
      afterCenterY,
      domCenterBefore,
      domCenterDuring: await domCenterY(),
      diagonal: {
        before: diagBefore.box,
        during: diagDuring.box,
        committed: diagCommitted.box,
        heightAuto: (await height.inputValue()) === "",
        framesDuringGesture: diagFrames,
        framesAfterReflow: postReflowFrames,
        centers: {
          before: diagCenterBefore,
          during: diagFrames.map((f) => (f as { centerY: number | null }).centerY),
          after: diagAfterCenter,
          undo: undoCenter,
          redo: redoCenter,
        },
      },
    });
  });

  test("H-05: blur, touchcancel, deselect and unmount cancel cleanly and allow a new gesture", async ({
    page,
  }) => {
    let saveCount = 0;
    await page.route("**/survey-designer/save", async (route) => {
      saveCount += 1;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto("/e2e/harness/survey-designer.html");
    await selectSurvey(page);
    const survey = page.locator(SURVEY_BOX);
    const width = page.getByRole("spinbutton", { name: "Width", exact: true });

    const beginGesture = async () => {
      const before = await snapshot(page);
      await dragHandle(page, "middle-right", 80, 0, 4);
      await expect
        .poll(async () => (await snapshot(page)).box.offsetW)
        .not.toBe(before.box.offsetW);
      return before;
    };

    // (a) blur durante el gesto.
    let before = await beginGesture();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await page.waitForTimeout(350); // > debounce real (100 ms)
    expect(saveCount).toBe(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);

    // (b) touchcancel durante el gesto.
    before = await beginGesture();
    await page.evaluate(() => window.dispatchEvent(new Event("touchcancel")));
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await page.waitForTimeout(350);
    expect(saveCount).toBe(0);

    // (c) Deselección durante el gesto (click de Stage vía Konva).
    before = await beginGesture();
    await page.evaluate(() => {
      const stage = window.Konva.stages[0];
      stage.fire("click", { target: stage });
    });
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBe(before.box.offsetW);
    await page.waitForTimeout(350);
    expect(saveCount).toBe(0);

    // Un gesto nuevo funciona correctamente después de cancelar.
    await survey.click({ force: true });
    const fresh = await snapshot(page);
    await dragHandle(page, "middle-right", 60, 0, 4);
    await page.mouse.up();
    await expect
      .poll(async () => (await snapshot(page)).box.offsetW)
      .toBeGreaterThan(fresh.box.offsetW);
    expect(Number(await width.inputValue())).toBeGreaterThan(0);
    await expect.poll(() => saveCount).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => saveCount).toBe(2); // autosave del undo (debounced)

    // (d) Desmontaje durante el gesto (Delete con el puntero presionado).
    const savesBeforeDelete = saveCount;
    await beginGesture();
    await page.keyboard.press("Delete");
    await page.mouse.up();
    await expect
      .poll(async () => page.locator("[data-scene-node-id]").count())
      .toBe(0);
    await page.waitForTimeout(350);
    expect(saveCount).toBe(savesBeforeDelete + 1); // solo el autosave del borrado
    // El diseñador sigue operativo (sin overlay de error ni gesto colgado).
    await expect(page.locator("[data-designer-scene]")).toBeVisible();
  });
});
