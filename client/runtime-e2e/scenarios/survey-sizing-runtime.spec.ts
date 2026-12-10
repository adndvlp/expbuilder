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

