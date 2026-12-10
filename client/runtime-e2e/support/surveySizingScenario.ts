import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { buildScenarioTrialPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { image, typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
  writeParitySection,
  type SurveyMetrics,
} from "../support/surveySizingMetrics";

/**
 * F2 — Paridad del runtime y aislamiento (SDD trialdesigner-survey-sizing §6).
 * Usa el compilador real y el DynamicPlugin reconstruido (run.mjs compila el
 * bundle antes de ejecutar). Las medidas DOM usan píxeles lógicos (offset*) y
 * los rectángulos se normalizan con la escala real de la escena del runtime.
 */

export async function sizingSnapshot(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector(
      "#jspsych-survey-surveyjs-container",
    ) as HTMLElement | null;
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
    const pageEl = root?.querySelector(".sd-page") as HTMLElement | null;
    const input = root?.querySelector("input") as HTMLElement | null;
    const boxRect = box?.getBoundingClientRect() ?? null;
    const navRect = nav?.getBoundingClientRect() ?? null;
    const pageRect = pageEl?.getBoundingClientRect() ?? null;
    const scale =
      boxRect && box && box.offsetWidth > 0
        ? boxRect.width / box.offsetWidth
        : 1;
    return {
      box: box
        ? {
            offsetW: box.offsetWidth,
            offsetH: box.offsetHeight,
            clientW: box.clientWidth,
            clientH: box.clientHeight,
            scrollW: box.scrollWidth,
            scrollH: box.scrollHeight,
            scrollTop: box.scrollTop,
          }
        : null,
      host: host
        ? {
            offsetH: host.offsetHeight,
            height: host.style.height,
            attribute: host.getAttribute("data-expbuilder-survey-height"),
          }
        : null,
      root: root
        ? {
            offsetW: root.offsetWidth,
            offsetH: root.offsetHeight,
            scrollH: root.scrollHeight,
            classes: Array.from(root.classList),
            background: getComputedStyle(root).backgroundColor,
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
      bodyPaddingBottom: body
        ? parseFloat(getComputedStyle(body).paddingBottom)
        : 0,
      navGapToRootBottomLogical:
        boxRect && navRect ? (boxRect.bottom - navRect.bottom) / scale : null,
      navAbovePage: Boolean(navRect && pageRect && navRect.bottom <= pageRect.top),
      rootCoversHost:
        Boolean(root && host) &&
        Math.abs((root as HTMLElement).offsetHeight - (host as HTMLElement).offsetHeight) <= 1,
      stylesheetCount: document.querySelectorAll(
        "#expbuilder-survey-sizing-styles",
      ).length,
      fixedHostCount: document.querySelectorAll(
        "[data-expbuilder-survey-height='fixed']",
      ).length,
      input: input
        ? { height: input.offsetHeight, font: getComputedStyle(input).fontSize }
        : null,
    };
  });
}

/**
 * ¿Está el elemento completamente dentro del área visible del scroll
 * principal de la caja? (más estricto que toBeVisible).
 */
export async function insideMainScroll(
  page: Page,
  locator: ReturnType<Page["locator"]>,
): Promise<boolean> {
  const boxRect = await page
    .locator("#jspsych-survey-surveyjs-container")
    .first()
    .boundingBox();
  const rect = await locator.boundingBox();
  if (!boxRect || !rect) return false;
  return (
    rect.x >= boxRect.x - 1 &&
    rect.y >= boxRect.y - 1 &&
    rect.x + rect.width <= boxRect.x + boxRect.width + 1 &&
    rect.y + rect.height <= boxRect.y + boxRect.height + 1
  );
}

export async function readFixtureVideo(url: URL): Promise<Buffer> {
  return readFile(url);
}

export async function authorSurvey(mode: "local" | "public", contentScale: number) {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-sizing-${mode}-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        min_width: typed("900px"),
        survey_width: typed(760),
        survey_height: typed(320),
        survey_json: typed({
          widthMode: "static",
          width: "1100px",
          contentScale,
          pages: [
            {
              elements: Array.from({ length: 6 }, (_, index) => ({
                type: "text",
                name: `first${index}`,
                title: `Note ${index + 1}`,
                placeholder: `Answer ${index + 1}`,
                ...(index === 0 ? { isRequired: true } : {}),
              })),
            },
            {
              elements: [
                {
                  type: "text",
                  name: "last",
                  title: "Last note",
                  placeholder: "Last answer",
                },
              ],
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });

  return { author, artifact: await author.compileAndBuild() };
}

export async function completeSurvey(page: Page, url: string, themeLengths: string[]) {
  await page.setViewportSize({ width: 1280, height: 725 });
  await page.goto(url);

  const box = page.locator("#jspsych-survey-surveyjs-container");
  const form = box.locator(".sd-root-modern");
  await expect(form).toBeVisible();

  const initial = await sizingSnapshot(page);
  expect(initial.box).toMatchObject({ offsetW: 760, offsetH: 320 });
  expect(initial.host?.attribute).toBe("fixed");
  expect(initial.stylesheetCount).toBe(1);
  expect(initial.fixedHostCount).toBe(1);
  // Superficie continua: la raíz cubre el host en el runtime real.
  expect(initial.rootCoversHost).toBe(true);
  // Política de scroll F1: con fitToContainer (por defecto) el scroller nativo
  // es el propietario; la caja exterior ya no desborda verticalmente.
  expect(initial.scroller).not.toBeNull();
  expect(initial.scroller!.scrollH).toBeGreaterThan(initial.scroller!.clientH);
  expect(initial.box!.scrollH).toBeLessThanOrEqual(initial.box!.clientH);
  // Sin scroll horizontal artificial (el ancho 1100 del JSON queda anulado por
  // el modo responsive de la caja explícita).
  expect(initial.box!.scrollW).toBeLessThanOrEqual(initial.box!.clientW + 1);
  expect(
    await form.evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        style.getPropertyValue("--sjs-font-size"),
        style.getPropertyValue("--sjs-base-unit"),
      ];
    }),
  ).toEqual(themeLengths);

  // V4: validación required — Next sin responder muestra el error accesible.
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const errorBox = page
    .locator(".sd-question--error .sd-question__erbox")
    .first();
  await expect(errorBox).toBeVisible();
  // El mensaje de error queda dentro del área visible del scroll principal.
  expect(await insideMainScroll(page, errorBox)).toBe(true);

  await page.getByPlaceholder("Answer 1").fill("First response");
  // Alcanza la última pregunta de la página con la rueda y comprueba su
  // accesibilidad geométrica antes de continuar.
  const lastPageQuestion = page.getByPlaceholder("Answer 6");
  for (let wheel = 0; wheel < 25; wheel++) {
    if (await insideMainScroll(page, lastPageQuestion)) break;
    const boxRect = (await box.boundingBox())!;
    await page.mouse.move(
      boxRect.x + boxRect.width / 2,
      boxRect.y + boxRect.height / 2,
    );
    await page.mouse.wheel(0, 300);
  }
  expect(await insideMainScroll(page, lastPageQuestion)).toBe(true);
  await lastPageQuestion.fill("Last page response");

  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.scrollIntoViewIfNeeded();
  // La interacción real desplaza al propietario real del scroll.
  await expect
    .poll(async () => (await sizingSnapshot(page)).scroller!.scrollTop)
    .toBeGreaterThan(0);
  await next.click();
  const lastAnswer = page.getByPlaceholder("Last answer");
  await lastAnswer.fill("Last response");

  // Página corta: medir caja, host, raíz y navegación inferior.
  const shortPage = await sizingSnapshot(page);
  expect(shortPage.rootCoversHost).toBe(true);
  expect(
    Math.abs(shortPage.navGapToRootBottomLogical! - shortPage.bodyPaddingBottom),
  ).toBeLessThanOrEqual(2.5);

  // V4: navegar atrás conserva la respuesta; volver adelante la mantiene.
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByPlaceholder("Answer 1")).toHaveValue("First response");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(lastAnswer).toHaveValue("Last response");

  await lastAnswer.focus();
  const input = await lastAnswer.elementHandle();
  const initialVisibleWidth = await box.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  await page.setViewportSize({ width: 720, height: 800 });
  await expect
    .poll(() =>
      box.evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeLessThan(initialVisibleWidth);
  await expect(lastAnswer).toBeFocused();
  await expect(lastAnswer).toHaveValue("Last response");
  expect(
    await lastAnswer.evaluate(
      (element, previous) => element === previous,
      input,
    ),
  ).toBe(true);
  // Paridad en viewport estrecho: la superficie sigue cubriendo la caja.
  expect((await sizingSnapshot(page)).rootCoversHost).toBe(true);

  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
}

export async function waitForVisibleWidthChange(
  page: Page,
  previousWidth: number,
): Promise<void> {
  await expect
    .poll(async () => {
      const rect = await page
        .locator("#jspsych-survey-surveyjs-container")
        .first()
        .boundingBox();
      return rect ? rect.width : 0;
    })
    .not.toBe(previousWidth);
}
