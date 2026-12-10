import { expect, type Page } from "@playwright/test";

/**
 * Ejecución y aserciones de aislamiento del escenario público (F4): dos
 * Surveys simultáneos con dimensiones y escalas diferentes, el fixture con
 * target de respuesta (RT numérico real) y el plugin-survey independiente.
 * Extraído del escenario continuo por el límite de líneas del CI, sin
 * cambios de comportamiento.
 */

export async function runPublicIsolation(page: Page) {
  // (f) Dos instancias con dimensiones y escalas DIFERENTES: 620×520
  // (escala 100) y 500×400 (escala 120, dentro del rango 80–120 del SDD).
  await expect(page.getByPlaceholder("Twin A answer").first()).toBeVisible();
  await expect(page.getByPlaceholder("Twin B answer").first()).toBeVisible();
  const twinState = await page.evaluate(() => {
    const boxes = Array.from(
      document.querySelectorAll("#jspsych-survey-surveyjs-container"),
    ).map((box) => {
      const host = box.querySelector(".jspsych-survey-container");
      const root = box.querySelector(".sd-root-modern");
      let font = root
        ? getComputedStyle(root).getPropertyValue("--sjs-font-size")
        : null;
      if (!font && root) {
        let node: HTMLElement | null = root.parentElement;
        while (node && !font) {
          font = getComputedStyle(node).getPropertyValue("--sjs-font-size");
          node = node.parentElement;
        }
      }
      const inlineStyle = root?.getAttribute("style") ?? null;
      return {
        boxW: (box as HTMLElement).offsetWidth,
        boxH: (box as HTMLElement).offsetHeight,
        hostAttribute: host?.getAttribute("data-expbuilder-survey-height"),
        hostH: (host as HTMLElement | null)?.offsetHeight ?? null,
        rootH: (root as HTMLElement | null)?.offsetHeight ?? null,
        fontSize: font,
        inlineStyle,
      };
    });
    return {
      boxes,
      stylesheetCount: document.querySelectorAll(
        "#expbuilder-survey-sizing-styles",
      ).length,
      fixedHostCount: document.querySelectorAll(
        "[data-expbuilder-survey-height='fixed']",
      ).length,
    };
  });
  expect(twinState.boxes).toHaveLength(2);
  const explicitTwin = twinState.boxes.find((b) => b.hostAttribute === "fixed" && b.boxW === 620);
  const scaledTwin = twinState.boxes.find((b) => b.hostAttribute === "fixed" && b.boxW === 500);
  expect(explicitTwin, "twin 620×520 fijo").toBeDefined();
  expect(scaledTwin, "twin 500×400 fijo con escala 120").toBeDefined();
  expect(explicitTwin!.boxW).toBe(620);
  expect(explicitTwin!.boxH).toBe(520);
  expect(Math.abs(explicitTwin!.hostH! - explicitTwin!.boxH)).toBeLessThanOrEqual(1);
  expect(Math.abs(explicitTwin!.rootH! - explicitTwin!.boxH)).toBeLessThanOrEqual(1);
  expect(scaledTwin!.boxW).toBe(500);
  expect(scaledTwin!.boxH).toBe(400);
  // Escala 100 no fija la variable (heredada); la escala 120 la fija en la
  // raíz (16px × 1.2 = 19.2px). El aislamiento se comprueba comparando ambas.
  expect(explicitTwin!.fontSize === "" || explicitTwin!.fontSize === "16px").toBe(true);
  expect(scaledTwin!.fontSize).toBe("19.2px"); // escala 120
  expect(Math.abs(scaledTwin!.hostH! - scaledTwin!.boxH)).toBeLessThanOrEqual(1);
  expect(Math.abs(scaledTwin!.rootH! - scaledTwin!.boxH)).toBeLessThanOrEqual(1); // raíz == caja de 400
  expect(twinState.stylesheetCount).toBe(1); // hoja única
  expect(twinState.fixedHostCount).toBe(2);
  await page.getByPlaceholder("Twin A answer").first().fill("twin A kept");
  await page.getByPlaceholder("Twin B answer").first().fill("twin B kept");
  await page.getByRole("button", { name: "Complete", exact: true }).first().click();

  // (g) Fixture con target de respuesta registrado: el clic en el botón del
  // canvas termina el trial y registra el RT numérico (la ficha persistida se
  // verifica en la comprobación final).
  await expect(page.getByPlaceholder("Button survey answer").first()).toBeVisible();
  await page.getByPlaceholder("Button survey answer").first().fill("button kept");
  await page
    .getByRole("button", { name: "Complete", exact: true })
    .first()
    .click();
  await expect(
    page.getByText("Experiment complete. Thank you!")
  ).not.toBeVisible();
  // El Complete del Survey NO termina el trial: el botón del canvas (target
  // de respuesta registrado) lo hace y dispara el RT numérico.
  const scene = (await page
    .locator("canvas.dynamic-canvas-stage")
    .boundingBox())!;
  await page.mouse.click(
    scene.x + scene.width / 2,
    scene.y + scene.height * 0.775,
  );

  // (h) Plugin-survey independiente: DOM propio, funcionalidad y ausencia de
  // los atributos específicos de SurveyComponent.
  const independentAnswer = page.getByPlaceholder("Independent answer").first();
  await expect(independentAnswer).toBeVisible();
  // Los surveys dinámicos anteriores permanecen en el DOM del runtime; la
  // ausencia de marcadores se comprueba en el SUBÁRBOL del survey
  // independiente (sus ancestros no contienen el contenedor ni el atributo
  // específicos de SurveyComponent).
  expect(
    await page.evaluate(() => {
      const input = document.querySelector(
        "input[placeholder='Independent answer']",
      ) as HTMLElement | null;
      if (!input) return false;
      let node: HTMLElement | null = input;
      while (node) {
        if (
          node.id === "jspsych-survey-surveyjs-container" ||
          node.hasAttribute("data-expbuilder-survey-height") ||
          node.id === "expbuilder-survey-sizing-styles"
        ) {
          return false;
        }
        node = node.parentElement;
      }
      return true;
    }),
    "sin marcadores de SurveyComponent en el plugin independiente",
  ).toBe(true);
  await independentAnswer.fill("independent kept");
  await page
    .getByRole("button", { name: /(Complete|Submit)/i })
    .first()
    .click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  return { twinState };
}
