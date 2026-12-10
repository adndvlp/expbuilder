import { mockSurveyDesigner } from "../harness/surveyDesignerRoutes";
import { expect, test } from "@playwright/test";
import {
  activateSurvey,
  elementInsideBox,
  selectSurvey,
  setSurveySize,
  snapshot,
  SURVEY_BOX,
} from "./survey-sizing-designer-helpers";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
} from "../../runtime-e2e/support/surveySizingMetrics";

test.describe("Survey sizing F1 (canvas)", () => {
  test.beforeEach(async ({ page }) => {
    await mockSurveyDesigner(page);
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
});
