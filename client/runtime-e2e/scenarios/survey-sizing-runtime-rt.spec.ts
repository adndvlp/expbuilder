import { expect, test, type Page } from "@playwright/test";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { runtimeApiBaseUrl, loadPersistedSession } from "../support/session";
import { buildScenarioTrialPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { image, typed } from "../support/responsiveScene";
import {
  authorSurvey,
  completeSurvey,
  insideMainScroll,
  readFixtureVideo,
  sizingSnapshot,
  waitForVisibleWidthChange,
} from "../support/surveySizingScenario";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import {
  assertSurveySizingContract,
  collectSurveyMetrics,
  writeParitySection,
  type SurveyMetrics,
} from "../support/surveySizingMetrics";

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

