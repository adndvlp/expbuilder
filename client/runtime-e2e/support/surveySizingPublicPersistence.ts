import { expect, type Page, type TestInfo } from "@playwright/test";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import type { Upload } from "../../src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/__tests__/publicBatchTestHarness";
import type { SurveyMetrics } from "./surveySizingMetrics";
import type { DimensionsResult } from "./surveySizingPublicDimensions";
import type { ServedPublicResource } from "./publishScenarioArtifact";
import { attachSurveyMetrics, attachSurveyScreenshot } from "./surveySizingEvidence";

/**
 * Comprobación final de persistencia del escenario público F4 (ocho eventos,
 * respuestas conservadas, contrato RT y una única finalización) y registro de
 * la evidencia en los artefactos de Playwright. Extraída del escenario
 * continuo por el límite de líneas del CI, sin cambios de comportamiento.
 */
export async function assertPublicPersistence(args: {
  page: Page;
  testInfo: TestInfo;
  runtime: RuntimeObserver;
  uploads: Upload[];
  servedHashes: ServedPublicResource[];
  dynamicScriptRequests: number;
  privateRefs: string[];
  dimensions: DimensionsResult;
  twinState: Awaited<ReturnType<typeof import("./surveySizingPublicIsolation").runPublicIsolation>>["twinState"];
}) {
  const { page, testInfo, runtime, uploads, servedHashes, dynamicScriptRequests, privateRefs, dimensions, twinState } = args;

  await runtime.waitForPersistence();
  const events = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? []);
  // Un evento por trial (8).
  const payloads = events.map((event) => JSON.stringify(event.payload));
  expect(payloads).toHaveLength(8);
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
  await attachSurveyScreenshot(testInfo, page, "public-survey-finish");
  const section: {
    expectedDynamicUrl: string;
    dynamicScriptRequests: number;
    privateRefs: string[];
    servedHashes: ServedPublicResource[];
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
    expectedDynamicUrl:
      "https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js",
    dynamicScriptRequests,
    privateRefs,
    servedHashes,
    short: dimensions.short,
    shortNarrow: dimensions.shortNarrow,
    tall: dimensions.tall,
    tallNarrow: dimensions.tallNarrow,
    auto: dimensions.auto,
    long: dimensions.long,
    scale: dimensions.scale,
    scaleFont: dimensions.scaleFont,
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
  await attachSurveyMetrics(testInfo, page, "public-survey-metrics", section);
}
