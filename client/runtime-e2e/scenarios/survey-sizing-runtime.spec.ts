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

async function sizingSnapshot(page: Page) {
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
async function insideMainScroll(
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

async function readFixtureVideo(url: URL): Promise<Buffer> {
  return readFile(url);
}

async function authorSurvey(mode: "local" | "public", contentScale: number) {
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

async function completeSurvey(page: Page, url: string, themeLengths: string[]) {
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

test("[RUNTIME-SURVEY-SIZING] sizes and scales a scrollable local survey and saves its response", async ({
  page,
}) => {
  const { author, artifact } = await authorSurvey("local", 85);
  const runtime = new RuntimeObserver(page);
  await completeSurvey(page, artifact.experimentUrl, ["13.6px", "6.8px"]);

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const responses = session.data.filter(
    (row) => String(row.builder_id) === String(author.id("Survey")),
  );
  // Una sola finalización del trial con las respuestas conservadas.
  expect(responses).toHaveLength(1);
  expect(JSON.stringify(responses[0])).toContain('"first0":"First response"');
  expect(JSON.stringify(responses[0])).toContain('"first5":"Last page response"');
  expect(JSON.stringify(responses[0])).toContain('"last":"Last response"');
  // Contrato RT (H-04): el Survey no registra targets pointer/teclado en
  // ResponseTimingManager; el trial termina por el handler de respuesta con
  // finishWithoutResponse y `rt` queda null de forma legítima (el RT numérico
  // se valida en [RUNTIME-SURVEY-SIZING-RT] con un componente botón).
  expect(responses[0].rt).toBeNull();
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-PUBLIC] completes a resized survey from the public artifact", async ({
  page,
}) => {
  const { author, artifact } = await authorSurvey("public", 110);
  const { url, uploads } = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
  );
  const runtime = new RuntimeObserver(page);
  await completeSurvey(page, url, ["17.6px", "8.8px"]);
  await expect(
    page.locator(
      'link[href="https://unpkg.com/@jspsych/plugin-survey@4.0.0/css/survey.css"]',
    ),
  ).toHaveCount(1);

  const events = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? []);
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events[0].payload)).toContain(
    '"first0":"First response"',
  );
  expect(JSON.stringify(events[0].payload)).toContain(
    '"first5":"Last page response"',
  );
  expect(JSON.stringify(events[0].payload)).toContain('"last":"Last response"');
  expect(
    uploads.filter((upload) => upload.action === "completeSession"),
  ).toEqual([expect.objectContaining({ expectedEventCount: 1 })]);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-HEIGHTS] fills explicit heights 520 and 900 with the same natural controls", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-heights-${Date.now()}`);
  for (const [alias, height, placeholder] of [
    ["Short", 520, "Short answer"],
    ["Tall", 900, "Tall answer"],
  ] as const) {
    await author.createTrial(alias);
    await author.configureDynamicTrial(alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(alias === "Short" ? "shortSurvey" : "tallSurvey"),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          survey_width: typed(760),
          survey_height: typed(height),
          survey_json: typed({
            elements: [
              { type: "text", name: "only", title: "Only question", placeholder },
            ],
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  const box = page.locator("#jspsych-survey-surveyjs-container");
  await expect(box).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(520);
  const short = await sizingSnapshot(page);
  expect(short.host?.attribute).toBe("fixed");
  expect(short.stylesheetCount).toBe(1);
  expect(short.rootCoversHost).toBe(true);
  expect(
    Math.abs(short.navGapToRootBottomLogical! - short.bodyPaddingBottom),
  ).toBeLessThanOrEqual(2.5);
  expect(short.scroller!.scrollH).toBeLessThanOrEqual(short.scroller!.clientH);
  const shortInput = short.input;

  await page.getByPlaceholder("Short answer").fill("short kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(900);
  const tall = await sizingSnapshot(page);
  expect(tall.host?.attribute).toBe("fixed");
  expect(tall.rootCoversHost).toBe(true);
  expect(
    Math.abs(tall.navGapToRootBottomLogical! - tall.bodyPaddingBottom),
  ).toBeLessThanOrEqual(2.5);
  expect(tall.scroller!.scrollH).toBeLessThanOrEqual(tall.scroller!.clientH);
  // Misma altura de input y fuente en ambos altos.
  expect(tall.input).toEqual(shortInput);

  await page.getByPlaceholder("Tall answer").fill("tall kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data;
  expect(JSON.stringify(rows)).toContain('"shortSurvey_response":{"only":"short kept"}');
  expect(JSON.stringify(rows)).toContain('"tallSurvey_response":{"only":"tall kept"}');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-ISOLATION] keeps two simultaneous surveys independent, including an Auto one", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-isolation-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("surveyA"),
        coordinates: { x: -33, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [
            { type: "text", name: "firstA", title: "A question", placeholder: "Answer A" },
          ],
        }),
      },
      {
        type: "SurveyComponent",
        name: typed("surveyB"),
        coordinates: { x: 33, y: 0 },
        min_width: typed("620px"),
        survey_json: typed({
          themeVariables: { "--sjs-primary-backcolor": "#7c3aed" },
          elements: [
            { type: "text", name: "firstB", title: "B question", placeholder: "Answer B" },
          ],
        }),
      },
    ]),
    require_response_components: typed(["surveyA", "surveyB"]),
    response_ends_trial: typed(true),
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  const box = page.locator("#jspsych-survey-surveyjs-container");

  // Ambos Surveys renderizan en el mismo contenedor dinámico; medir por nombre
  // de componente a través de la estructura del plugin.
  const bMetrics = () =>
    page.evaluate(() => {
      const containers = Array.from(
        document.querySelectorAll(".jspsych-survey-container"),
      );
      const themed = containers.find((host) => {
        const root = host.querySelector(".sd-root-modern");
        return (
          root &&
          getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor") ===
            "#7c3aed"
        );
      });
      if (!themed) return null;
      const root = themed.querySelector(".sd-root-modern") as HTMLElement;
      const box = themed.closest(
        "#jspsych-survey-surveyjs-container",
      ) as HTMLElement;
      const input = root.querySelector("input") as HTMLInputElement;
      return {
        boxW: box.offsetWidth,
        boxH: box.offsetHeight,
        hostH: (themed as HTMLElement).offsetHeight,
        rootH: root.offsetHeight,
        theme: getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor"),
        background: getComputedStyle(root).backgroundColor,
        attribute: themed.getAttribute("data-expbuilder-survey-height"),
        inputH: input.offsetHeight,
        inputFont: getComputedStyle(input).fontSize,
      };
    });

  await expect(box.first()).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  const initial = await sizingSnapshot(page);
  expect(initial.stylesheetCount).toBe(1);
  const bBefore = await bMetrics();
  expect(bBefore).not.toBeNull();
  expect(bBefore!.theme).toBe("#7c3aed");
  expect(bBefore!.attribute).toBeNull();
  // A explícito cubre su caja; B conserva su tamaño natural Auto.
  expect(initial.rootCoversHost).toBe(true);

  // Completar A no termina el trial (B es requerido) y no altera a B.
  await page.getByPlaceholder("Answer A").fill("A kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .first()
    .click();
  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  expect(await bMetrics()).toEqual(bBefore);

  await page.getByPlaceholder("Answer B").fill("B kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .last()
    .click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data.filter(
    (row) => String(row.builder_id) === String(author.id("Survey")),
  );
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows[0])).toContain('"surveyA_response":{"firstA":"A kept"}');
  expect(JSON.stringify(rows[0])).toContain('"surveyB_response":{"firstB":"B kept"}');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-NAVIGATION] respects top and hidden navigation and fitToContainer:false with a long survey", async ({
  page,
}) => {
  const runtime = new RuntimeObserver(page);

  // Navegación superior + tema + progress bar.
  {
    const author = new ScenarioAuthor(runtimeApiBaseUrl);
    await author.createExperiment(`survey-v9top-${Date.now()}`);
    await author.createTrial("Survey");
    await author.configureDynamicTrial("Survey", {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("survey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(760),
          survey_height: typed(520),
          survey_json: typed({
            themeVariables: {
              "--sjs-general-backcolor-dim": "#e8edf5",
              "--sjs-primary-backcolor": "#334155",
            },
            showNavigationButtons: "top",
            showProgressBar: "top",
            elements: [{ type: "text", name: "themed", title: "Themed question" }],
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
    const url = await buildScenarioTrialPreview(author, "Survey");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
    await expect
      .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
      .toBe(true);
    const themed = await sizingSnapshot(page);
    expect(themed.host?.attribute).toBe("fixed");
    expect(themed.navAbovePage).toBe(true);
    expect(themed.root?.background).toBe("rgb(232, 237, 245)");
    await expect(page.locator(".sd-progress-buttons--top").first()).toBeVisible();
    await page.getByRole("button", { name: "Complete", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
        ),
      )
      .toBe(true);
  }

  // Navegación oculta: sin navegación artificial en el DOM.
  {
    const author = new ScenarioAuthor(runtimeApiBaseUrl);
    await author.createExperiment(`survey-v9hidden-${Date.now()}`);
    await author.createTrial("Survey");
    await author.configureDynamicTrial("Survey", {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("survey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(760),
          survey_height: typed(520),
          survey_json: typed({
            showNavigationButtons: "none",
            elements: [{ type: "text", name: "noNav", title: "No navigation" }],
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
    const url = await buildScenarioTrialPreview(author, "Survey");
    await page.goto(url);
    await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
    await expect
      .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
      .toBe(true);
    expect(
      await page
        .locator("#jspsych-survey-surveyjs-container .sd-body__navigation")
        .count(),
    ).toBe(0);
    expect(
      await page
        .locator("#jspsych-survey-surveyjs-container .sd-navigation__complete-btn")
        .count(),
    ).toBe(0);
  }

  // fitToContainer:false con contenido largo y caja corta.
  {
    const author = new ScenarioAuthor(runtimeApiBaseUrl);
    await author.createExperiment(`survey-v9fit-${Date.now()}`);
    await author.createTrial("Survey");
    await author.configureDynamicTrial("Survey", {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed("survey"),
          coordinates: { x: 0, y: 0 },
          survey_width: typed(760),
          survey_height: typed(320),
          survey_json: typed({
            fitToContainer: false,
            elements: Array.from({ length: 8 }, (_, index) => ({
              type: "text",
              name: `q${index + 1}`,
              title: `Question ${index + 1}`,
            })),
          }),
        },
      ]),
      response_ends_trial: typed(true),
    });
    const url = await buildScenarioTrialPreview(author, "Survey");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
    await expect
      .poll(async () => {
        const state = await sizingSnapshot(page);
        return state.root && state.host && state.root.offsetH >= state.host.offsetH;
      })
      .toBe(true);
    const initial = await sizingSnapshot(page);
    expect(initial.root?.classes).not.toContain("sd-root-modern--full-container");
    expect(initial.scroller).toBeNull();
    expect(initial.box!.scrollH).toBeGreaterThan(initial.box!.clientH);
    expect(initial.root!.scrollH).toBe(initial.root!.offsetH);

    // Interacción real de usuario: rueda hasta la última pregunta y Complete.
    const box = page.locator("#jspsych-survey-surveyjs-container");
    const complete = page
      .locator("#jspsych-survey-surveyjs-container .sd-navigation__complete-btn")
      .first();
    for (let wheel = 0; wheel < 30; wheel++) {
      const boxRect = (await box.boundingBox())!;
      const rect = await complete.boundingBox();
      if (
        rect &&
        rect.y >= boxRect.y - 1 &&
        rect.y + rect.height <= boxRect.y + boxRect.height + 1
      ) {
        break;
      }
      await page.mouse.move(
        boxRect.x + boxRect.width / 2,
        boxRect.y + boxRect.height / 2,
      );
      await page.mouse.wheel(0, 300);
    }
    const boxRect = (await box.boundingBox())!;
    const completeRect = (await complete.boundingBox())!;
    expect(completeRect.y + completeRect.height).toBeLessThanOrEqual(
      boxRect.y + boxRect.height + 1,
    );
    // H-04: la última pregunta también queda geométricamente accesible.
    expect(
      await insideMainScroll(page, page.locator("[data-name='q8'] input")),
    ).toBe(true);
    expect((await sizingSnapshot(page)).box!.scrollTop).toBeGreaterThan(0);
    await complete.click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
        ),
      )
      .toBe(true);
  }

  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-CONTROLS] keeps mixed controls natural at normal and narrow viewports", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-controls-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [
            { type: "text", name: "rowLeft", title: "Left" },
            {
              type: "text",
              name: "rowRight",
              title: "Right",
              startWithNewLine: false,
            },
            {
              type: "rating",
              name: "rating",
              title: "Rate it",
              rateValues: ["1", "2", "3", "4", "5"],
            },
            {
              type: "radiogroup",
              name: "radio",
              title: "Pick one",
              choices: ["Alpha", "Beta", "Gamma"],
            },
            {
              type: "checkbox",
              name: "check",
              title: "Pick many",
              choices: ["One", "Two", "Three"],
            },
            { type: "dropdown", name: "drop", title: "Drop it", choices: ["A", "B", "C"] },
            { type: "comment", name: "comment", title: "Comment" },
            {
              type: "matrix",
              name: "matrix",
              title: "Wide matrix",
              columns: Array.from({ length: 8 }, (_, index) => ({
                value: `col${index + 1}`,
                text: `Column ${index + 1}`,
                cellType: "text",
                width: "180px",
              })),
              rows: ["Row one", "Row two"],
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  const url = await buildScenarioTrialPreview(author, "Survey");
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
    .toBe(true);

  await expect(page.locator(".sd-rating")).toBeVisible();
  await expect(page.locator("[data-name='radio'] .sd-radio").first()).toBeVisible();
  await expect(page.locator("[data-name='check'] .sd-checkbox").first()).toBeVisible();
  await expect(page.locator("textarea.sd-comment")).toBeVisible();

  const left = page.locator("[data-name='rowLeft'] input");
  const right = page.locator("[data-name='rowRight'] input");
  const leftBefore = await left.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));
  const rightBefore = await right.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));

  // Dropdown por teclado (popup y selección).
  await page.locator("[data-name='drop'] .sd-dropdown").click();
  await expect(page.locator(".sd-dropdown__filter-string-input")).toBeFocused();
  await page.keyboard.type("b");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sd-dropdown__value")).toContainText("B");

  // Matriz ancha: scroll horizontal del propio control con ArrowRight.
  const matrix = page.locator("[data-name='matrix']");
  const box = page.locator("#jspsych-survey-surveyjs-container");
  for (let wheel = 0; wheel < 25; wheel++) {
    const boxRect = (await box.boundingBox())!;
    const rect = await matrix.boundingBox();
    if (
      rect &&
      rect.y >= boxRect.y - 1 &&
      rect.y + rect.height <= boxRect.y + boxRect.height + 1
    ) {
      break;
    }
    await page.mouse.move(
      boxRect.x + boxRect.width / 2,
      boxRect.y + boxRect.height / 2,
    );
    await page.mouse.wheel(0, 300);
  }
  await expect
    .poll(async () =>
      matrix.evaluate((el) => el.scrollWidth > el.clientWidth),
    )
    .toBe(true);
  await matrix.locator(".sd-matrix__label").first().click();
  for (let arrow = 0; arrow < 8; arrow++) {
    if ((await matrix.evaluate((el) => el.scrollLeft)) > 0) break;
    await page.keyboard.press("ArrowRight");
  }
  expect(await matrix.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

  // Viewport estrecho: dimensiones lógicas de los controles intactas.
  await page.setViewportSize({ width: 720, height: 800 });
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(760);
  // (cast de tipos en las evaluaciones de DOM, sin cambios de comportamiento)

  expect(
    await left.evaluate((el) => ({
      width: (el as HTMLElement).offsetWidth,
      height: (el as HTMLElement).offsetHeight,
    })),
  ).toEqual(leftBefore);
  expect(
    await right.evaluate((el) => ({
      width: (el as HTMLElement).offsetWidth,
      height: (el as HTMLElement).offsetHeight,
    })),
  ).toEqual(rightBefore);
  expect((await sizingSnapshot(page)).rootCoversHost).toBe(true);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-MEDIA] preserves declared media sizes and submits with an unavailable image picker", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-media-size-${Date.now()}`);

  // H-04: Video Display con recurso local pequeño y determinista (fixture
  // runtime-e2e/fixtures/tiny-video.webm, 1.5 KB, WebM de 32×32).
  const videoBlob = new Blob([
    await readFixtureVideo(
      new URL("../fixtures/tiny-video.webm", import.meta.url),
    ),
  ]);
  const body = new FormData();
  body.append("files", videoBlob, "tiny-video.webm");
  const upload = await fetch(
    `${runtimeApiBaseUrl}/api/upload-files/${author.experimentId}`,
    { method: "POST", body },
  );
  expect(upload.ok).toBe(true);
  const { fileUrls } = (await upload.json()) as { fileUrls: string[] };
  expect(fileUrls).toHaveLength(1);
  const videoLink = `${runtimeApiBaseUrl}/${fileUrls[0]}`;

  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [
            {
              // survey-core 2.3.15 no registra un tipo "video" independiente:
              // el display de video es la pregunta image con contentMode video.
              type: "image",
              name: "clip",
              title: "Tiny clip",
              contentMode: "video",
              imageLink: videoLink,
              imageWidth: "160",
              imageHeight: "90",
            },
            {
              type: "image",
              name: "photo",
              imageLink: image,
              imageWidth: "120",
              imageHeight: "90",
            },
            {
              type: "imagepicker",
              name: "choice",
              isRequired: true,
              choices: [{ value: "a", text: "Option A", imageLink: "" }],
            },
            {
              type: "text",
              name: "note",
              title: "Note",
              placeholder: "Survey answer",
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  const url = await buildScenarioTrialPreview(author, "Survey");
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
    .toBe(true);

  // La imagen conserva las medidas declaradas en píxeles lógicos.
  const imageEl = page.locator("[data-name='photo'] img").first();
  await expect(imageEl).toBeVisible();
  const logicalImage = await imageEl.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));
  expect(logicalImage.width).toBe(120);
  expect(logicalImage.height).toBe(90);

  // H-04: el video conserva sus dimensiones explícitas declaradas.
  const videoEl = page.locator("[data-name='clip'] video").first();
  await expect(videoEl).toBeVisible();
  const logicalVideo = await videoEl.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));
  expect(logicalVideo.width).toBe(160);
  expect(logicalVideo.height).toBe(90);

  // El picker con recurso no disponible queda deshabilitado (comportamiento
  // nativo existente) y la validación permite continuar.
  await expect(page.getByRole("radio", { name: "Option A" })).toBeDisabled();

  await page.setViewportSize({ width: 720, height: 800 });
  await expect
    .poll(async () =>
      imageEl.evaluate((el) => ({ width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight })),
    )
    .toEqual(logicalImage);
  expect(await videoEl.evaluate((el) => ({ width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight }))).toEqual(
    logicalVideo,
  );
  // Sin regresión de overflow horizontal con la multimedia explícita.
  expect((await sizingSnapshot(page)).box!.scrollW).toBeLessThanOrEqual(
    (await sizingSnapshot(page)).box!.clientW + 1,
  );

  await page.getByPlaceholder("Survey answer").fill("Media response");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  // El preview de un solo trial vuelca los datos del trial al terminar; la
  // validación de Image Picker con recurso no disponible permite completar
  // (persistencia cubierta por [RUNTIME-SURVEY-MEDIA-UNAVAILABLE]).
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
      ),
    )
    .toBe(true);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-FUNCTION] keeps a deliberate widthMode override from survey_function horizontally accessible", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-function-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(400),
        survey_json: typed({
          elements: [
            { type: "text", name: "answer", title: "Override question" },
            {
              type: "matrix",
              name: "matrix",
              title: "Wide matrix",
              columns: Array.from({ length: 8 }, (_, index) => ({
                value: `col${index + 1}`,
                text: `Column ${index + 1}`,
                cellType: "text",
                width: "180px",
              })),
              rows: ["Row one", "Row two"],
            },
          ],
        }),
        // El plugin aplica el fallback responsive por la caja explícita; el
        // callback re-afirma la restricción deliberada del autor (static) y
        // activa la barra de progreso superior (marca observable del callback).
        survey_function: typed(
          '(survey) => { survey.widthMode = "static"; survey.showProgressBar = "top"; }',
        ),
      },
    ]),
    response_ends_trial: typed(true),
  });
  const url = await buildScenarioTrialPreview(author, "Survey");
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
    .toBe(true);

  const initial = await sizingSnapshot(page);
  // El callback se ejecuta en el artefacto real y su restricción deliberada
  // no se revierte: widthMode queda static (cuerpo sd-body--static, no el
  // fallback responsive) y la barra de progreso superior aparece.
  await expect
    .poll(async () =>
      page
        .locator(".sd-body--static")
        .count(),
    )
    .toBe(1);
  expect(
    await page
      .locator(".sd-body--responsive")
      .count(),
  ).toBe(0);
  await expect(page.locator(".sd-progress-buttons--top").first()).toBeVisible();
  // La superficie vertical sigue el contrato de alto fijo (fitToContainer).
  expect(initial.root?.classes).toContain("sd-root-modern--full-container");
  expect(initial.rootCoversHost).toBe(true);
  expect(initial.box!.clientW).toBe(760);
  expect(initial.host?.attribute).toBe("fixed");
  expect(initial.scroller).not.toBeNull();

  // Interacción real: la matriz conserva sus columnas anchas (static) y se
  // alcanzan por desplazamiento horizontal del propio control.
  const matrix = page.locator("[data-name='matrix']");
  await expect
    .poll(async () =>
      matrix.evaluate((el) => el.scrollWidth > el.clientWidth),
    )
    .toBe(true);
  await matrix.locator(".sd-matrix__label").first().click();
  for (let arrow = 0; arrow < 8; arrow++) {
    if ((await matrix.evaluate((el) => el.scrollLeft)) > 0) break;
    await page.keyboard.press("ArrowRight");
  }
  expect(await matrix.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

  const input = page.locator("[data-name='answer'] input");
  await input.click();
  await page.keyboard.type("kept");
  await page
    .locator(".sd-navigation__complete-btn")
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
      ),
    )
    .toBe(true);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-ROW-REFLOW] reflows two questions in one row between compiled widths without deforming controls", async ({
  page,
}) => {
  // H-01: mismo JSON de SurveyJS con dos preguntas en una fila, dos
  // configuraciones COMPILADAS distintas (760×520 y 420×520, escala 100%).
  const rowSurveyJson = {
    elements: [
      { type: "text", name: "rowLeft", title: "Left", placeholder: "Left answer" },
      {
        type: "text",
        name: "rowRight",
        title: "Right",
        placeholder: "Right answer",
        startWithNewLine: false,
      },
    ],
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-row-reflow-${Date.now()}`);
  for (const [alias, width] of [
    ["Wide", 760],
    ["Narrow", 420],
  ] as const) {
    await author.createTrial(alias);
    await author.configureDynamicTrial(alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(alias === "Wide" ? "wideSurvey" : "narrowSurvey"),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          survey_width: typed(width),
          survey_height: typed(520),
          survey_json: typed(rowSurveyJson),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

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
        stacked: right.top >= left.bottom - 1,
      };
    });
  const inputMetrics = () =>
    page.evaluate(() => {
      const left = document.querySelector("[data-name='rowLeft'] input") as HTMLElement;
      const right = document.querySelector("[data-name='rowRight'] input") as HTMLElement;
      return {
        left: { width: left.offsetWidth, height: left.offsetHeight, font: getComputedStyle(left).fontSize },
        right: { width: right.offsetWidth, height: right.offsetHeight, font: getComputedStyle(right).fontSize },
      };
    });

  // 760×520: comparten fila.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(760);
  // (cast de tipos en las evaluaciones de DOM, sin cambios de comportamiento)

  const wide = await sizingSnapshot(page);
  expect(wide.box?.offsetH).toBe(520);
  expect(wide.host?.attribute).toBe("fixed");
  const wideLayout = await rowLayout();
  expect(wideLayout.sameRow).toBe(true);
  expect(wideLayout.stacked).toBe(false);
  const wideInputs = await inputMetrics();
  expect(wide.box!.scrollW).toBeLessThanOrEqual(wide.box!.clientW + 1);

  await page.getByPlaceholder("Left answer").fill("left kept");
  await page.getByPlaceholder("Right answer").fill("right kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  // 420×520: reflow vertical, mismo alto, controles sin deformar.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(420);
  const narrow = await sizingSnapshot(page);
  expect(narrow.box?.offsetH).toBe(520);
  expect(narrow.host?.attribute).toBe("fixed");
  const narrowLayout = await rowLayout();
  expect(narrowLayout.sameRow).toBe(false);
  expect(narrowLayout.stacked).toBe(true);
  const narrowInputs = await inputMetrics();
  // H-01: tipografía y altura de inputs sin deformar entre configuraciones.
  expect(narrowInputs.left.font).toBe(wideInputs.left.font);
  expect(narrowInputs.left.height).toBe(wideInputs.left.height);
  expect(narrowInputs.right.height).toBe(wideInputs.right.height);
  // Sin overflow horizontal artificial tras el reflow.
  expect(narrow.box!.scrollW).toBeLessThanOrEqual(narrow.box!.clientW + 1);

  await page.getByPlaceholder("Left answer").fill("left kept");
  await page.getByPlaceholder("Right answer").fill("right kept");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data;
  expect(JSON.stringify(rows)).toContain('"wideSurvey_response":{"rowLeft":"left kept","rowRight":"right kept"}');
  expect(JSON.stringify(rows)).toContain('"narrowSurvey_response":{"rowLeft":"left kept","rowRight":"right kept"}');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-AXES] resolves Auto per axis with historical min_width and default scale", async ({
  page,
}) => {
  // H-02: configuraciones compiladas — ancho Auto/alto fijo, ancho fijo/alto
  // Auto y Auto/Auto con min_width histórico 620px (escala predeterminada 100%).
  const oneQuestion = {
    elements: [{ type: "text", name: "only", title: "Only question", placeholder: "Answer" }],
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-axes-${Date.now()}`);
  const variants = [
    { alias: "WidthAuto", name: "widthAutoSurvey", width: null, height: 520 },
    { alias: "HeightAuto", name: "heightAutoSurvey", width: 760, height: null },
    { alias: "BothAuto", name: "bothAutoSurvey", width: null, height: null },
  ] as const;
  for (const variant of variants) {
    await author.createTrial(variant.alias);
    await author.configureDynamicTrial(variant.alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(variant.name),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          ...(variant.width !== null ? { survey_width: typed(variant.width) } : {}),
          ...(variant.height !== null ? { survey_height: typed(variant.height) } : {}),
          survey_json: typed(oneQuestion),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  // 1) Ancho Auto + alto explícito: min_width histórico manda en el ancho.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(520);
  const widthAuto = await sizingSnapshot(page);
  expect(widthAuto.box?.offsetW).toBe(620);
  expect(widthAuto.host?.attribute).toBe("fixed");
  expect(widthAuto.rootCoversHost).toBe(true);
  await page.getByPlaceholder("Answer").fill("width auto");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  // 2) Ancho explícito + alto Auto: altura natural, sin contrato de alto fijo.
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(760);
  // (cast de tipos en las evaluaciones de DOM, sin cambios de comportamiento)

  const heightAuto = await sizingSnapshot(page);
  expect(heightAuto.host?.attribute).toBeNull();
  expect(heightAuto.rootCoversHost).toBe(true);
  expect(heightAuto.box!.offsetH).toBe(heightAuto.root!.offsetH);
  expect(heightAuto.box!.offsetH).toBeGreaterThan(160);
  await page.getByPlaceholder("Answer").fill("height auto");
  await page.getByRole("button", { name: "Complete", exact: true }).click();

  // 3) Auto/Auto: comportamiento histórico (620 de min_width, alto natural).
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(620);
  const bothAuto = await sizingSnapshot(page);
  expect(bothAuto.host?.attribute).toBeNull();
  expect(bothAuto.box!.offsetH).toBe(bothAuto.root!.offsetH);
  // Escala predeterminada 100%: comportamiento histórico sin overrides.
  const defaultScaleVars = await page.evaluate(() => {
    const root = document.querySelector(
      "#jspsych-survey-surveyjs-container .sd-root-modern",
    ) as HTMLElement;
    const style = getComputedStyle(root);
    return {
      fontSize: style.getPropertyValue("--sjs-font-size"),
      baseUnit: style.getPropertyValue("--sjs-base-unit"),
    };
  });
  expect(defaultScaleVars.fontSize).toBe("");
  expect(defaultScaleVars.baseUnit).toBe("");
  await page.getByPlaceholder("Answer").fill("both auto");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data;
  expect(JSON.stringify(rows)).toContain('"widthAutoSurvey_response":{"only":"width auto"}');
  expect(JSON.stringify(rows)).toContain('"heightAutoSurvey_response":{"only":"height auto"}');
  expect(JSON.stringify(rows)).toContain('"bothAutoSurvey_response":{"only":"both auto"}');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-SCALE-ISOLATION] isolates Content Scale 85% and 110% between simultaneous surveys", async ({
  page,
}) => {
  // H-02: dos Surveys simultáneos — A 85% explícito 760×520, B 110% Auto con
  // tema propio; las variables de una instancia no contaminan a la otra.
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-scale-isolation-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("surveyA"),
        coordinates: { x: -33, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          contentScale: 85,
          elements: [
            { type: "text", name: "firstA", title: "A question", placeholder: "Answer A" },
          ],
        }),
      },
      {
        type: "SurveyComponent",
        name: typed("surveyB"),
        coordinates: { x: 33, y: 0 },
        min_width: typed("620px"),
        survey_json: typed({
          contentScale: 110,
          themeVariables: { "--sjs-primary-backcolor": "#7c3aed" },
          elements: [
            { type: "text", name: "firstB", title: "B question", placeholder: "Answer B" },
          ],
        }),
      },
    ]),
    require_response_components: typed(["surveyA", "surveyB"]),
    response_ends_trial: typed(true),
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

      const scaleVars = () =>
    page.evaluate(() => {
      const hosts = Array.from(document.querySelectorAll(".jspsych-survey-container"));
      const byTheme = hosts.map((host) => {
        const root = host.querySelector(".sd-root-modern") as HTMLElement;
        // El título se compone con font-size:0 y el span interior consume
        // var(--sjs-font-questiontitle-size, var(--sjs-font-size, 16px)).
        const title = root.querySelector(".sd-element__title span") as HTMLElement | null;
        return {
          primary: getComputedStyle(root).getPropertyValue("--sjs-primary-backcolor"),
          fontSizeVar: getComputedStyle(root).getPropertyValue("--sjs-font-size"),
          baseUnitVar: getComputedStyle(root).getPropertyValue("--sjs-base-unit"),
          titleFont: title ? getComputedStyle(title).fontSize : null,
        };
      });
      return {
        a: byTheme.find((entry) => entry.primary !== "#7c3aed"),
        b: byTheme.find((entry) => entry.primary === "#7c3aed"),
      };
    });

  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  const initial = await sizingSnapshot(page);
  expect(initial.stylesheetCount).toBe(1);
  const vars = await scaleVars();
  // 85%: bases predeterminadas escaladas (13.6px / 6.8px).
  expect(vars.a?.fontSizeVar).toBe("13.6px");
  expect(vars.a?.baseUnitVar).toBe("6.8px");
  // 110%: 17.6px / 8.8px, con su tema propio intacto.
  expect(vars.b?.fontSizeVar).toBe("17.6px");
  expect(vars.b?.baseUnitVar).toBe("8.8px");
  expect(vars.b?.primary).toBe("#7c3aed");
  // Sin contaminación cruzada: los títulos consumen la base escalada propia.
  expect(vars.a?.titleFont).toBe("13.6px");
  expect(vars.b?.titleFont).toBe("17.6px");

  await page.getByPlaceholder("Answer A").fill("A kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .first()
    .click();
  await expect
    .poll(async () => (await sizingSnapshot(page)).fixedHostCount)
    .toBe(1);
  const afterA = await scaleVars();
  expect(afterA.a?.fontSizeVar).toBe("13.6px");
  expect(afterA.b?.fontSizeVar).toBe("17.6px");

  await page.getByPlaceholder("Answer B").fill("B kept");
  await page
    .locator(".jspsych-survey-container .sd-navigation__complete-btn")
    .last()
    .click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data.filter(
    (row) => String(row.builder_id) === String(author.id("Survey")),
  );
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows[0])).toContain('"surveyA_response":{"firstA":"A kept"}');
  expect(JSON.stringify(rows[0])).toContain('"surveyB_response":{"firstB":"B kept"}');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-RT] records a numeric RT through a registered pointer target and null without one", async ({
  page,
}) => {
  // H-04: contrato RT — SurveyComponent no registra targets de pointer/teclado
  // en ResponseTimingManager (finishWithoutResponse ⇒ rt null, validado en
  // [RUNTIME-SURVEY-SIZING]); con un botón que termina el trial, el manager
  // registra el evento pointer y `rt` debe ser numérico finito y no negativo.
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-rt-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [{ type: "text", name: "only", title: "Only question", placeholder: "Answer" }],
        }),
      },
      {
        type: "ButtonResponseComponent",
        name: typed("finish"),
        coordinates: { x: 0, y: -55 },
        choices: typed(["Continue"]),
        width: 20,
        height: 8,
      },
    ]),
    require_response_components: typed(["finish"]),
    response_ends_trial: typed(true),
  });
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);

  await page.getByPlaceholder("Answer").fill("survey kept");
  // Completar el Survey no termina el trial (el botón es el componente
  // requerido); el clic en el botón registra el RT numérico.
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).not.toBeVisible();
  // El botón del runtime se dibuja en el canvas dinámico (mismas coordenadas
  // de escena que confirma el escenario del slider: x 0, y -55).
  const scene = (await page
    .locator("canvas.dynamic-canvas-stage")
    .boundingBox())!;
  await page.mouse.click(
    scene.x + scene.width / 2,
    scene.y + scene.height * 0.775,
  );
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  await runtime.waitForPersistence();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  const rows = session.data.filter(
    (row) => String(row.builder_id) === String(author.id("Survey")),
  );
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows[0])).toContain('"survey_response":{"only":"survey kept"}');
  // H-06: comprobación estricta del valor original (sin coercion Number que
  // permita pasar null/false/"" como 0).
  const rt = rows[0].rt;
  expect(typeof rt).toBe("number");
  expect(Number.isFinite(rt)).toBe(true);
  expect(rt).toBeGreaterThanOrEqual(0);
  console.log(`[RT-STRICT] survey trial rt = ${typeof rt} ${JSON.stringify(rt)}`);
  await runtime.assertNoRuntimeFailures();
});

async function waitForVisibleWidthChange(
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

test("[RUNTIME-SURVEY-SIZING-PARITY] measures the common one-question fixture in Run Demo and local execution", async ({
  page,
}) => {
  // H-03: fixture común reproducible (una pregunta, sin tema ni escala) igual
  // al escenario `?scenario=parity` del diseñador. Registra mediciones reales
  // en docs/verification/survey-sizing/F2-parity.json.
  const parityJson = {
    elements: [
      { type: "text", name: "only", title: "Only question", placeholder: "Answer" },
    ],
  };
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-parity-${Date.now()}`);
  for (const [alias, height] of [
    ["Short", 520],
    ["Tall", 900],
  ] as const) {
    await author.createTrial(alias);
    await author.configureDynamicTrial(alias, {
      components: typed([]),
      response_components: typed([
        {
          type: "SurveyComponent",
          name: typed(alias === "Short" ? "shortSurvey" : "tallSurvey"),
          coordinates: { x: 0, y: 0 },
          min_width: typed("620px"),
          survey_width: typed(760),
          survey_height: typed(height),
          survey_json: typed(parityJson),
        },
      ]),
      response_ends_trial: typed(true),
    });
  }
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  const parity: Record<string, unknown> = {
    fixture: "one-question-760x520-and-760x900-scale-100",
  };

  // Ejecución local: 520 y 900 en viewport normal y estrecho.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(artifact.experimentUrl);
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(520);
  parity.local520Normal = await collectSurveyMetrics(page);
  const local520Normal = parity.local520Normal as SurveyMetrics;
  const localBaseline = local520Normal.input
    ? {
        width: local520Normal.input.offsetWidth!,
        height: local520Normal.input.offsetHeight!,
        fontSize: local520Normal.input.computed!.fontSize!,
      }
    : undefined;
  assertSurveySizingContract(local520Normal, {
    boxWidth: 760,
    boxHeight: 520,
    inputBaseline: localBaseline,
  });
  const local520NormalWidth = (await page
    .locator("#jspsych-survey-surveyjs-container")
    .first()
    .boundingBox())!.width;
  await page.setViewportSize({ width: 720, height: 800 });
  await waitForVisibleWidthChange(page, local520NormalWidth);
  parity.local520Narrow = await collectSurveyMetrics(page);
  const local520Narrow = parity.local520Narrow as SurveyMetrics;
  assertSurveySizingContract(local520Narrow, {
    boxWidth: 760,
    boxHeight: 520,
    inputBaseline: localBaseline,
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(async () => {
      const rect = await page
        .locator("#jspsych-survey-surveyjs-container")
        .first()
        .boundingBox();
      return rect ? rect.width : 0;
    })
    .toBeGreaterThan(300);
  await page.getByPlaceholder("Answer").fill("short parity");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
    .toBe(900);
  parity.local900Normal = await collectSurveyMetrics(page);
  assertSurveySizingContract(parity.local900Normal as SurveyMetrics, {
    boxWidth: 760,
    boxHeight: 900,
    inputBaseline: localBaseline,
  });
  const local900NormalWidth = (await page
    .locator("#jspsych-survey-surveyjs-container")
    .first()
    .boundingBox())!.width;
  await page.setViewportSize({ width: 720, height: 800 });
  await waitForVisibleWidthChange(page, local900NormalWidth);
  parity.local900Narrow = await collectSurveyMetrics(page);
  assertSurveySizingContract(parity.local900Narrow as SurveyMetrics, {
    boxWidth: 760,
    boxHeight: 900,
    inputBaseline: localBaseline,
  });
  await page.getByPlaceholder("Answer").fill("tall parity");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  // Run Demo (ruta real /api/trials-preview): mismas medidas.
  let previewBaseline:
    | { width: number; height: number; fontSize: string }
    | undefined;
  for (const [alias, height] of [
    ["Short", 520],
    ["Tall", 900],
  ] as const) {
    const url = await buildScenarioTrialPreview(author, alias);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await expect
      .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
      .toBe(height);
    parity[`preview${height}Normal`] = await collectSurveyMetrics(page);
    const previewNormal = parity[`preview${height}Normal`] as SurveyMetrics;
    if (height === 520 && previewNormal.input) {
      previewBaseline = {
        width: previewNormal.input.offsetWidth!,
        height: previewNormal.input.offsetHeight!,
        fontSize: previewNormal.input.computed!.fontSize!,
      };
    }
    assertSurveySizingContract(previewNormal, {
      boxWidth: 760,
      boxHeight: height,
      inputBaseline: previewBaseline,
    });
    const previewNormalWidth = (await page
      .locator("#jspsych-survey-surveyjs-container")
      .first()
      .boundingBox())!.width;
    await page.setViewportSize({ width: 720, height: 800 });
    await waitForVisibleWidthChange(page, previewNormalWidth);
    await expect
      .poll(async () => (await sizingSnapshot(page)).box?.offsetH)
      .toBe(height);
    parity[`preview${height}Narrow`] = await collectSurveyMetrics(page);
    assertSurveySizingContract(parity[`preview${height}Narrow`] as SurveyMetrics, {
      boxWidth: 760,
      boxHeight: height,
      inputBaseline: previewBaseline,
    });
  }

  writeParitySection("runtime", parity);
  await runtime.assertNoRuntimeFailures();
});
