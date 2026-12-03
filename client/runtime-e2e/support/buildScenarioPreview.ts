import { expect } from "@playwright/test";
import { buildSelectedPreviewCode } from "../../src/pages/ExperimentBuilder/components/experiment-preview/selectedPreviewPersistence";
import { runtimeApiBaseUrl } from "./session";

export async function buildScenarioPreview(
  experimentId: string,
  selectionName: string,
  generatedCode: string,
) {
  expect(generatedCode).toBeTruthy();
  const code = buildSelectedPreviewCode({
    experimentID: experimentId,
    selectionName,
    isSaveMode: false,
    generatedCode,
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
