import type { Page } from "@playwright/test";
import { buildPublicExperimentCode } from "../../src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/buildPublicExperimentCode";
import { generateExperimentBaseCode } from "../../src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/generateExperimentBaseCode";
import {
  branchingEvaluationRuntimeCode,
  evaluateConditionRuntimeCode,
} from "../../src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/branchingRuntimeCode";
import {
  receipt,
  type Upload,
} from "../../src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/__tests__/publicBatchTestHarness";
import type { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import { scenarioAppearance } from "../authoring/scenarioTrialConfiguration";
import { publishScenarioArtifact } from "./publishScenarioArtifact";

export async function publishScenarioWithPersistence(
  page: Page,
  { apiBaseUrl, client, experimentId }: ScenarioAuthor,
  localUrl: string,
  uploadedFiles?: UploadedFile[],
  options?: { mode?: "local-bundle" | "f4-public" },
) {
  const baseCode = await generateExperimentBaseCode({
    apiBaseUrl,
    experimentID: experimentId,
    appearance: scenarioAppearance,
    uploadedFiles,
    getTrial: (id) => client.getTrial(experimentId, id),
    getLoop: (id) => client.getLoop(experimentId, id),
    getLoopTimeline: async (id) => {
      const graph = await client.getGraph(experimentId);
      return graph.scopes[String(id)]?.items ?? [];
    },
  });
  const publicCode = buildPublicExperimentCode({
    DATA_API_URL: `${apiBaseUrl}/apiData`,
    FIREBASE_DATABASE_URL: "https://example.invalid",
    firebaseWebConfig: {
      apiKey: "demo",
      authDomain: "example.invalid",
      projectId: "runtime-test",
      storageBucket: "example.invalid",
      messagingSenderId: "1",
      appId: "runtime-test",
    },
    experimentID: experimentId,
    useStorage: "googledrive",
    sessionNameTokens: [],
    sessionNameSeparator: "_",
    currentUid: "runtime-test-user",
    evaluateCondition: evaluateConditionRuntimeCode,
    branchingEvaluation: branchingEvaluationRuntimeCode,
    customPreInitCode: { local: "", public: "" },
    publicParams: {},
    extensions: "",
    progressBar: false,
    baseCode,
  });

  const publishOptions = options ?? {};
  const uploads: Upload[] = [];
  await page.addInitScript(() => {
    const database = Object.assign(
      () => ({
        ref: () => ({
          set: async () => {},
          update: async () => {},
          on: (
            _event: string,
            callback: (snapshot: { val(): boolean }) => void,
          ) => callback({ val: () => true }),
          onDisconnect: () => ({
            set: async () => {},
            update: async () => {},
            cancel: async () => {},
          }),
        }),
      }),
      { ServerValue: { TIMESTAMP: 1 } },
    );
    Object.assign(window, { firebase: { apps: [{}], database } });
  });
  await page.route(`${apiBaseUrl}/apiData`, async (route) => {
    const body = route.request().postDataJSON() as Upload;
    uploads.push(body);
    if (
      body.action === "createSession" ||
      body.action === "activateConnection"
    ) {
      await route.fulfill({
        json: {
          success: true,
          decision: "resume_allowed",
          lifecycle: "active",
          sessionProtocolVersion: 3,
          participantNumber: 0,
          receivedEvents: [],
          configuration: {
            batchConfig: {
              useIndexedDB: true,
              batchSize: 1,
              resumeTimeoutMinutes: 1,
            },
            recruitmentConfig: { platform: "none", prolificCompletionCode: "" },
            captchaConfig: {
              enabled: false,
              provider: "hcaptcha",
              siteKey: "",
            },
          },
          connection: {
            id: "runtime-connection",
            generation: 1,
            phase: body.action === "createSession" ? "connecting" : "active",
          },
        },
      });
      return;
    }
    await route.fulfill({ json: receipt(body) });
  });
  const { url, servedHashes } = await publishScenarioArtifact(
    page,
    experimentId,
    localUrl,
    {
      generatedPublicCode: publicCode,
      mode: publishOptions.mode,
    },
  );
  return { url, uploads, servedHashes };
}
