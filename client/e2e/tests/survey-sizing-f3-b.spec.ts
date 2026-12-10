import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";
import {
  dragHandle,
  F3_ANCHORS,
  guideLineCount,
  handlePosition,
  konvaSelectionMetrics,
} from "./survey-sizing-designer-f3-helpers";

test.describe("Survey sizing F3 (live resize)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
    await page.route("**/survey-designer/save", (route) =>
      route.fulfill({ status: 200, json: {} }),
    );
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
