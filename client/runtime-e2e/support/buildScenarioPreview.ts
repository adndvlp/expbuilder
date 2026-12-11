import { expect } from "@playwright/test";
import { buildSelectedPreviewCode } from "../../src/pages/ExperimentBuilder/components/experiment-preview/selectedPreviewPersistence";
import { generateTrialCode } from "../../src/pages/ExperimentBuilder/utils/codegen/generateTrialCode";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import type { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { runtimeApiBaseUrl } from "./session";

export async function buildScenarioPreview(
  experimentId: string,
  selectionName: string,
  generatedCode: string,
  uploadedFiles?: UploadedFile[],
) {
  expect(generatedCode).toBeTruthy();
  const code = buildSelectedPreviewCode({
    experimentID: experimentId,
    selectionName,
    isSaveMode: false,
    generatedCode,
    uploadedFiles,
  });
  const response = await fetch(
    `${runtimeApiBaseUrl}/api/trials-preview/${experimentId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ generatedCode: code }),
    },
  );
  expect(response.ok).toBe(true);
  const { experimentUrl } = await response.json();
  return experimentUrl as string;
}

export async function buildScenarioTrialPreview(
  author: ScenarioAuthor,
  alias: string,
) {
  const { apiBaseUrl, client, experimentId } = author;
  const getTrial = (id: string | number) => client.getTrial(experimentId, id);
  const trial = await getTrial(author.id(alias));
  const { code } = await generateTrialCode(
    trial,
    [],
    experimentId,
    getTrial,
    false,
    undefined,
    false,
    { apiBaseUrl },
  );
  return buildScenarioPreview(experimentId, alias, code);
}
