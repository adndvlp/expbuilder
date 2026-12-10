import { expect, test, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { typed } from "../support/responsiveScene";
import { runtimeApiBaseUrl } from "../support/session";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
  type SurveyMetrics,
} from "../support/surveySizingMetrics";

/**
 * F4 — Paridad de distribución pública (AC-12 / AC-13).
 *
 * Usa la ruta REAL de publicación con la modalidad "f4-public": el CDN
 * (unpkg) se sustituye por recursos públicos EXACTOS, versionados y
 * verificables por SHA-256 (fixtures/public-cdn/manifest.json):
 * - DynamicPlugin IIFE compilado en esta fase (1.3.0, dist/index.iife.js).
 * - jsPsych 8.2.2 UMD descargado de la URL publicada.
 * - CSS exacto de jsPsych 8.2.2.
 * - CSS exacto de @jspsych/plugin-survey@4.0.0.
 *
 * Documentado: esto NO declara una verificación de una release real en unpkg
 * (la release 1.3.0 aún no está publicada).
 */

const PUBLIC_METRICS_PATH = fileURLToPath(
  new URL(
    "../../../docs/verification/survey-sizing/F4-public-metrics.json",
    import.meta.url,
  ),
);

function writePublicMetrics(section: string, data: unknown) {
  const existing = (() => {
    try {
      return JSON.parse(readFileSync(PUBLIC_METRICS_PATH, "utf8"));
    } catch {
      return {};
    }
  })();
  existing[section] = data;
  existing.updatedAt = new Date().toISOString();
  writeFileSync(PUBLIC_METRICS_PATH, `${JSON.stringify(existing, null, 2)}\n`);
}

/**
 * ¿Está el elemento completamente dentro del área visible del scroll
 * principal de la caja? (comprobación geométrica aprobada en F1/F2, más
 * estricta que toBeVisible).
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

async function configureSurvey(
  author: ScenarioAuthor,
  alias: string,
  survey: {
    survey_width?: number;
    survey_height?: number;
    min_width?: string;
    survey_json?: unknown;
  },
) {
  await author.createTrial(alias);
  await author.configureDynamicTrial(alias, {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed(`survey-${alias.toLowerCase()}`),
        coordinates: { x: 0, y: 0 },
        min_width: typed(survey.min_width ?? "900px"),
        ...(survey.survey_width !== undefined && {
          survey_width: typed(survey.survey_width),
        }),
        ...(survey.survey_height !== undefined && {
          survey_height: typed(survey.survey_height),
        }),
        survey_json: typed(survey.survey_json),
      },
    ]),
    response_ends_trial: typed(true),
  });
}

const shortSurveyJson = (placeholder: string, title = "Question") => ({
  elements: [
    { type: "text", name: "only", title, placeholder, isRequired: true },
  ],
});

const longSurveyJson = (count: number) => ({
  pages: [
    {
      elements: Array.from({ length: count }, (_, index) => ({
        type: "text",
        name: `long-${index}`,
        title: `Long question ${index + 1}`,
        placeholder: `Long answer ${index + 1}`,
      })),
    },
  ],
});

test("[RUNTIME-SURVEY-SIZING-PUBLIC-ARTIFACT] the published experiment uses the prepared public artifact end to end", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-f4-public-${Date.now()}`);

  // (a) Survey corto 760×520 explícito.
  await configureSurvey(author, "Short", {
    survey_width: 760,
    survey_height: 520,
    survey_json: shortSurveyJson("Short answer"),
  });
  // (b) Survey 760×900 explícito.
  await configureSurvey(author, "Tall", {
    survey_width: 760,
    survey_height: 900,
    survey_json: shortSurveyJson("Tall answer", "Tall question"),
  });
  // (c) Width/Height Auto.
  await configureSurvey(author, "Auto", {
    min_width: "620px",
    survey_json: shortSurveyJson("Auto answer", "Auto question"),
  });
  // (d) Survey largo con scroll accesible en 520 de alto.
  await configureSurvey(author, "Long", {
    survey_width: 760,
    survey_height: 520,
    survey_json: longSurveyJson(16),
  });
  // (e) Content Scale independiente (120).
  await configureSurvey(author, "Scale", {
    survey_width: 760,
    survey_height: 520,
    survey_json: {
      widthMode: "static",
      width: "900px",
      contentScale: 120,
      elements: [
        { type: "text", name: "scaled", title: "Scaled", placeholder: "Scaled answer" },
      ],
    },
  });
  // (f) Dos instancias con dimensiones y escalas DIFERENTES: 620×520
  // (escala 100) y 500×400 (escala 120, dentro del rango 80–120 del SDD).
  await author.createTrial("Twin");
  await author.configureDynamicTrial("Twin", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("twinA"),
        coordinates: { x: -40, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(620),
        survey_height: typed(520),
        survey_json: typed(shortSurveyJson("Twin A answer", "Twin A")),
      },
      {
        type: "SurveyComponent",
        name: typed("twinB"),
        coordinates: { x: 40, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(500),
        survey_height: typed(400),
        survey_json: typed({
          widthMode: "static",
          width: "620px",
          contentScale: 120,
          elements: [
            {
              type: "text",
              name: "twinB",
              title: "Twin B",
              placeholder: "Twin B answer",
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  // (g) Fixture con target de respuesta registrado (RT numérico real).
  await author.createTrial("Button");
  await author.configureDynamicTrial("Button", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("surveyButton"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed(
          shortSurveyJson("Button survey answer", "Button survey"),
        ),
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
  // (h) Plugin-survey independiente (no DynamicPlugin).
  await author.createTrial("Independent");
  await author.session
    .canvasDependencies()
    .updateTrial(author.id("Independent"), {
      plugin: "plugin-survey",
      parameters: {},
      columnMapping: {
        survey_json: {
          source: "typed",
          value: {
            elements: [
              {
                type: "text",
                name: "independent",
                title: "Independent survey",
                placeholder: "Independent answer",
              },
            ],
          },
        },
      },
    } as never);

  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  const published = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
    undefined,
    { mode: "f4-public" },
  );
  const uploads = published.uploads;
  const servedHashes = published.servedHashes;

  // ——— Cabecera pública: URL exacta, carga única, CSS y sin dependencias ———
  await page.setViewportSize({ width: 1280, height: 800 });
  const dynamicRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("jspsych-expbuilder-plugin-dynamic@1.3.0")) {
      dynamicRequests.push(request.url());
    }
  });
  await page.goto(published.url);

  const expectedDynamicUrl =
    "https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js";
  await expect(
    page.locator(`script[src="${expectedDynamicUrl}"]`),
  ).toHaveCount(1);
  await expect(
    page.locator('link[href="https://unpkg.com/jspsych@8.2.2/css/jspsych.css"]'),
  ).toHaveCount(1);
  await expect(
    page.locator(
      'link[href="https://unpkg.com/@jspsych/plugin-survey@4.0.0/css/survey.css"]',
    ),
  ).toHaveCount(1);
  const privateRefs = await page.evaluate(() => {
    const refs = Array.from(document.querySelectorAll("script[src], link[href]"))
      .map(
        (el) =>
          (el as HTMLElement).getAttribute("src") ??
          (el as HTMLElement).getAttribute("href") ??
          "",
      )
      .filter(
        (ref) =>
          !ref.startsWith("https://unpkg.com/") && !ref.startsWith("data:"),
      );
    return refs;
  });
  expect(privateRefs, "sin referencias privadas del editor").toEqual([]);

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
  await page.screenshot({
    path: "/tmp/F4-public-short-760x520.png",
    fullPage: false,
  });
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
  // El input conserva ancho, alto y fuente entre las dos alturas: misma
  // línea base que el Survey corto (mismo fixture y contenido).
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

  // (f) Dos instancias con dimensiones y escalas diferentes: comprobación
  // individual de caja/host/raíz/atributo/variables de tema + hoja única.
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
  expect(scaledTwin, "twin 500×400 fijo con escala 130").toBeDefined();
  expect(explicitTwin!.boxW).toBe(620);
  expect(explicitTwin!.boxH).toBe(520);
  expect(Math.abs(explicitTwin!.hostH! - explicitTwin!.boxH)).toBeLessThanOrEqual(1);
  expect(Math.abs(explicitTwin!.rootH! - explicitTwin!.boxH)).toBeLessThanOrEqual(1);
  expect(scaledTwin!.boxW).toBe(500);
  expect(scaledTwin!.boxH).toBe(400);
  // Escala 100 no fija la variable (heredada); la escala 130 la fija en la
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

  // (g) Fixture con target de respuesta: el clic en el botón registra RT
  // numérico real (el Complete del Survey NO termina el trial).
  await expect(page.getByPlaceholder("Button survey answer").first()).toBeVisible();
  await page.getByPlaceholder("Button survey answer").first().fill("button kept");
  await page
    .getByRole("button", { name: "Complete", exact: true })
    .first()
    .click();
  // El Complete del Survey NO termina el trial: el botón del canvas (target
  // de respuesta registrado) lo hace y dispara el RT numérico.
  await expect(page.getByText("Experiment complete. Thank you!")).not.toBeVisible();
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

  // Una sola carga del script del DynamicPlugin.
  expect(dynamicRequests).toHaveLength(1);

  // ——— Persistencia y RT ———
  await runtime.waitForPersistence();
  const events = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? []);
  expect(events).toHaveLength(8); // Short, Tall, Auto, Long, Scale, Twin, Button, Independent
  const payloads = events.map((event) => JSON.stringify(event.payload));
  const joined = payloads.join("\n");
  expect(joined).toContain("short kept");
  expect(joined).toContain("tall kept");
  expect(joined).toContain("auto kept");
  expect(joined).toContain("long kept");
  expect(joined).toContain("scaled kept");
  expect(joined).toContain("twin A kept");
  expect(joined).toContain("button kept");
  expect(joined).toContain("independent kept");

  // RT conforme al contrato F2: los surveys dinámicos → rt === null (sin
  // target registrado); el trial con botón → número finito no negativo; el
  // plugin-survey independiente registra su propio timing numérico.
  const byTrial = new Map(
    events.map((event) => [String(event.payload.trial_name), event.payload]),
  );
  for (const name of ["Short", "Tall", "Auto", "Long", "Scale", "Twin"]) {
    expect(byTrial.get(name)?.rt, `rt null en ${name}`).toBeNull();
  }
  const buttonRt = byTrial.get("Button")?.rt;
  if (typeof buttonRt !== "number") {
    throw new Error(`button rt must be numeric, got ${typeof buttonRt}`);
  }
  expect(Number.isFinite(buttonRt)).toBe(true);
  expect(buttonRt).toBeGreaterThanOrEqual(0);
  const independentRt = byTrial.get("Independent")?.rt;
  if (typeof independentRt !== "number") {
    throw new Error(`independent rt must be numeric, got ${typeof independentRt}`);
  }
  expect(Number.isFinite(independentRt)).toBe(true);
  expect(independentRt).toBeGreaterThanOrEqual(0);

  const completions = uploads.filter(
    (upload) => upload.action === "completeSession",
  );
  expect(completions).toEqual([
    expect.objectContaining({ expectedEventCount: 8 }),
  ]);
  await runtime.assertNoRuntimeFailures();

  // Evidencia ligera + métricas tipadas.
  await page.screenshot({ path: "/tmp/F4-public-finish.png", fullPage: false });
  const section: {
    expectedDynamicUrl: string;
    dynamicScriptRequests: number;
    privateRefs: string[];
    servedHashes: typeof servedHashes;
    short: SurveyMetrics;
    shortNarrow: SurveyMetrics;
    tall: SurveyMetrics;
    tallNarrow: SurveyMetrics;
    auto: SurveyMetrics;
    long: SurveyMetrics;
    scale: SurveyMetrics;
    scaleFont: string | null;
    twin: typeof twinState;
    rt: {
      surveyTrialsNull: string[];
      button: { type: string; finite: boolean; nonNegative: boolean; value: unknown };
      independent: { type: string; finite: boolean; nonNegative: boolean; value: unknown };
    };
    singleCompletion: number;
  } = {
    expectedDynamicUrl,
    dynamicScriptRequests: dynamicRequests.length,
    privateRefs,
    servedHashes,
    short: shortMetrics,
    shortNarrow,
    tall: tallMetrics,
    tallNarrow,
    auto: autoMetrics,
    long: longMetrics,
    scale: scaleMetrics,
    scaleFont: scaledFont,
    twin: twinState,
    rt: {
      surveyTrialsNull: ["Short", "Tall", "Auto", "Long", "Scale", "Twin"],
      button: {
        type: typeof buttonRt,
        finite: Number.isFinite(buttonRt),
        nonNegative: buttonRt >= 0,
        value: buttonRt,
      },
      independent: {
        type: typeof independentRt,
        finite: Number.isFinite(independentRt),
        nonNegative: independentRt >= 0,
        value: independentRt,
      },
    },
    singleCompletion: completions.length,
  };
  writePublicMetrics("public", section);
});
