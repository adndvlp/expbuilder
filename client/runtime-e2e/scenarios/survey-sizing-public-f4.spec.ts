import { expect, test } from "@playwright/test";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { runtimeApiBaseUrl } from "../support/session";
import { assertSurveySizingContract } from "../support/surveySizingMetrics";
import {
  authorDimensionsFixture,
  authorIsolationFixture,
} from "../support/surveySizingPublicAuthoring";
import { runPublicDimensions } from "../support/surveySizingPublicDimensions";
import { runPublicIsolation } from "../support/surveySizingPublicIsolation";
import { assertPublicPersistence } from "../support/surveySizingPublicPersistence";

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
 *
 * El escenario es CONTINUO (ocho trials en una misma sesión): la
 * autorización, las dimensiones, el aislamiento y la persistencia se ejecutan
 * en este orden, extraídos a módulos de apoyo por el límite de líneas del CI.
 */
test("[RUNTIME-SURVEY-SIZING-PUBLIC-ARTIFACT] the published experiment uses the prepared public artifact end to end", async ({
  page,
}, testInfo) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-f4-public-${Date.now()}`);

  await authorDimensionsFixture(author);
  await authorIsolationFixture(author);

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
  await expect(page.locator(`script[src="${expectedDynamicUrl}"]`)).toHaveCount(1);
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

  const dimensions = await runPublicDimensions(page, testInfo);
  const { twinState } = await runPublicIsolation(page);

  // Una sola carga del script del DynamicPlugin.
  expect(dynamicRequests).toHaveLength(1);

  // Persistencia final: 8 eventos, respuestas, RT y una única finalización.
  await assertPublicPersistence({
    page,
    testInfo,
    runtime,
    uploads,
    servedHashes,
    dynamicScriptRequests: dynamicRequests.length,
    privateRefs,
    dimensions,
    twinState,
  });
});
