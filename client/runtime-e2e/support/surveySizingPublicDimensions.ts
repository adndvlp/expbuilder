import { expect, type Page, type TestInfo } from "@playwright/test";
import { attachSurveyScreenshot } from "./surveySizingEvidence";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
  type SurveyMetrics,
} from "./surveySizingMetrics";
import { insideMainScroll } from "./surveySizingPublicFixtures";

export type DimensionsResult = {
  short: SurveyMetrics;
  shortNarrow: SurveyMetrics;
  tall: SurveyMetrics;
  tallNarrow: SurveyMetrics;
  auto: SurveyMetrics;
  long: SurveyMetrics;
  scale: SurveyMetrics;
  scaleFont: string | null;
};

/**
 * Ejecución y aserciones de los cinco primeros trials del escenario público
 * (F1–F4): contrato completo en 760×520 y 760×900 (viewport normal y
 * estrecho), Auto y Content Scale, con la validación required del Survey
 * corto. Extraído del escenario continuo por el límite de líneas del CI, sin
 * cambios de comportamiento.
 */
export async function runPublicDimensions(
  page: Page,
  testInfo: TestInfo,
): Promise<DimensionsResult> {
  // (a) Survey corto 760×520: contrato completo en viewport NORMAL y ESTRECHO.
  await expect(page.locator(".sd-root-modern")).toBeVisible();
  const shortMetrics = await collectSurveyMetrics(page);
  const shortBaseline = shortMetrics.input
    ? {
        width: shortMetrics.input.offsetWidth!,
        height: shortMetrics.input.offsetHeight!,
        fontSize: shortMetrics.input.computed!.fontSize!,
      }
    : undefined;
  assertSurveySizingContract(shortMetrics, {
    boxWidth: 760,
    boxHeight: 520,
    inputBaseline: shortBaseline,
  });
  await page.setViewportSize({ width: 720, height: 800 });
  const shortNarrow = await collectSurveyMetrics(page);
  assertSurveySizingContract(shortNarrow, {
    boxWidth: 760,
    boxHeight: 520,
    inputBaseline: shortBaseline,
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  // Required: intentar Complete ANTES de rellenar → error visible, el trial
  // no termina y después se completa con la respuesta válida.
  await page.getByRole("button", { name: "Complete", exact: true }).first().click();
  await expect(
    page.locator(".sd-question--error .sd-question__erbox").first(),
  ).toBeVisible();
  await expect(page.getByText("Experiment complete. Thank you!")).not.toBeVisible();
  // Captura ligera representativa.
  await attachSurveyScreenshot(testInfo, page, "public-survey-short-760x520");
  await page.getByPlaceholder("Short answer").first().fill("short kept");
  await page.getByRole("button", { name: "Complete", exact: true }).first().click();

  // (b) Survey 760×900: contrato completo en ambos viewports.
  await expect
    .poll(async () =>
      page
        .locator("#jspsych-survey-surveyjs-container")
        .first()
        .evaluate((el) => (el as HTMLElement).offsetHeight),
    )
    .toBe(900);
  // El input conserva ancho, alto y fuente entre las dos alturas (misma
  // línea base que el Survey corto: mismo fixture y contenido).
  const tallMetrics = await collectSurveyMetrics(page);
  assertSurveySizingContract(tallMetrics, {
    boxWidth: 760,
    boxHeight: 900,
    inputBaseline: shortBaseline,
  });
  await page.setViewportSize({ width: 720, height: 800 });
  const tallNarrow = await collectSurveyMetrics(page);
  assertSurveySizingContract(tallNarrow, {
    boxWidth: 760,
    boxHeight: 900,
    inputBaseline: shortBaseline,
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByPlaceholder("Tall answer").first().fill("tall kept");
  await page.getByRole("button", { name: "Complete", exact: true }).first().click();

  // (c) Auto/Auto: sin atributo de alto fijo y caja natural.
  await expect(page.getByPlaceholder("Auto answer").first()).toBeVisible();
  const autoMetrics = await collectSurveyMetrics(page);
  expect(autoMetrics.host?.attribute).toBeNull();
  expect(autoMetrics.box?.offsetWidth).toBeGreaterThanOrEqual(620);
  await page.getByPlaceholder("Auto answer").first().fill("auto kept");
  await page.getByRole("button", { name: "Complete", exact: true }).first().click();

  // (d) Survey largo: scroll accesible GEOMÉTRICO (rueda hasta que la última
  // pregunta quede dentro del área visible real) y acceso al Complete.
  await expect(page.getByPlaceholder("Long answer 1").first()).toBeVisible();
  const longBox = page.locator("#jspsych-survey-surveyjs-container").first();
  const lastQuestion = page.getByPlaceholder("Long answer 16").first();
  for (let wheel = 0; wheel < 60; wheel++) {
    if (await insideMainScroll(page, lastQuestion)) break;
    const boxRect = (await longBox.boundingBox())!;
    await page.mouse.move(
      boxRect.x + boxRect.width / 2,
      boxRect.y + boxRect.height / 2,
    );
    await page.mouse.wheel(0, 400);
  }
  expect(await insideMainScroll(page, lastQuestion), "última pregunta accesible").toBe(
    true,
  );
  const longMetrics = await collectSurveyMetrics(page);
  if (!longMetrics.scroller) throw new Error("scroller ausente en el survey largo");
  expect(longMetrics.scroller.scrollHeight).toBeGreaterThan(
    longMetrics.scroller.clientHeight!,
  );
  await page.getByPlaceholder("Long answer 1").first().fill("long kept");
  const completeLong = page
    .getByRole("button", { name: "Complete", exact: true })
    .first();
  await completeLong.scrollIntoViewIfNeeded();
  expect(await insideMainScroll(page, completeLong), "Complete accesible").toBe(true);
  await completeLong.click();

  // (e) Content Scale 120: escala independiente con caja explícita intacta.
  await expect(page.getByPlaceholder("Scaled answer").first()).toBeVisible();
  const scaleMetrics = await collectSurveyMetrics(page);
  if (!scaleMetrics.box) throw new Error("caja ausente en el survey de escala");
  expect(Math.abs(scaleMetrics.box.offsetWidth! - 760)).toBeLessThanOrEqual(1);
  expect(Math.abs(scaleMetrics.box.offsetHeight! - 520)).toBeLessThanOrEqual(1);
  const scaledFont = await page.evaluate(() => {
    const root = document.querySelector(".sd-root-modern") as HTMLElement | null;
    return root ? getComputedStyle(root).getPropertyValue("--sjs-font-size") : null;
  });
  expect(scaledFont).toBe("19.2px"); // 16px × 1.2
  await page.getByPlaceholder("Scaled answer").first().fill("scaled kept");
  await page.getByRole("button", { name: "Complete", exact: true }).first().click();

  return {
    short: shortMetrics,
    shortNarrow,
    tall: tallMetrics,
    tallNarrow,
    auto: autoMetrics,
    long: longMetrics,
    scale: scaleMetrics,
    scaleFont: scaledFont,
  };
}
