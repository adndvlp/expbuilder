import { expect, test } from "@playwright/test";
import { buildSelectedPreviewCode } from "../../src/pages/ExperimentBuilder/components/experiment-preview/selectedPreviewPersistence";
import { generateTrialCode } from "../../src/pages/ExperimentBuilder/utils/codegen/generateTrialCode";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { image, typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

const note = { type: "text", name: "note", placeholder: "Survey answer" };

async function configureSurveyTrial(
  author: ScenarioAuthor,
  elements: object[],
) {
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_json: typed({ pages: [{ elements: [...elements, note] }] }),
      },
    ]),
    response_ends_trial: typed(true),
  });
}

async function buildSurveyPreview(author: ScenarioAuthor) {
  const { experimentId } = author;
  const getTrial = (id: string | number) =>
    author.client.getTrial(experimentId, id);
  const trial = await getTrial(author.id("Survey"));
  const { code } = await generateTrialCode(
    trial,
    [],
    experimentId,
    getTrial,
    false,
    undefined,
    false,
    { apiBaseUrl: runtimeApiBaseUrl },
  );
  expect(code).toBeTruthy();
  const generatedCode = buildSelectedPreviewCode({
    experimentID: experimentId,
    selectionName: "Survey",
    isSaveMode: false,
    generatedCode: code,
  });
  const response = await fetch(
    `${runtimeApiBaseUrl}/api/trials-preview/${experimentId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ generatedCode }),
    },
  );
  expect(response.ok).toBe(true);
  const { experimentUrl } = await response.json();
  return experimentUrl as string;
}

test("[RUNTIME-SURVEY-MEDIA] submits a survey with an unset image", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-no-image-${Date.now()}`);
  await configureSurveyTrial(author, [
    { type: "image", name: "unset" },
    { type: "image", name: "cleared", imageLink: "" },
    {
      type: "imagepicker",
      name: "choice",
      showLabel: true,
      isRequired: true,
      choices: [{ value: "a", text: "Option A", imageLink: "" }],
    },
  ]);
  const artifact = await author.compileAndBuild();
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  await expect(page.getByRole("radio", { name: "Option A" })).toBeDisabled();
  await page.getByPlaceholder("Survey answer").fill("Still responding");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  expect(JSON.stringify(session.data)).toContain('"choice":null');
  expect(JSON.stringify(session.data)).toContain('"note":"Still responding"');
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-MEDIA-UNAVAILABLE] submits when a survey image file is unavailable", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-upload-${Date.now()}`);
  const body = new FormData();
  body.append(
    "files",
    new Blob([Buffer.from(image.split(",")[1], "base64")], {
      type: "image/png",
    }),
    "survey image.png",
  );
  const upload = await fetch(
    `${runtimeApiBaseUrl}/api/upload-files/${author.experimentId}`,
    {
      method: "POST",
      body,
    },
  );
  expect(upload.ok).toBe(true);
  const {
    fileUrls: [photo],
  } = await upload.json();
  const missing = "img/deleted.png";
  await configureSurveyTrial(author, [
    {
      type: "image",
      name: "valid",
      imageLink: `${runtimeApiBaseUrl}/${photo}`,
      altText: "Available image",
    },
    { type: "image", name: "deleted", imageLink: missing },
    {
      type: "imagepicker",
      name: "choice",
      showLabel: true,
      isRequired: true,
      choices: [
        { value: "available", text: "Available option", imageLink: photo },
        {
          value: "unavailable",
          text: "Unavailable option",
          imageLink: missing,
        },
      ],
    },
  ]);
  const previewUrl = await buildSurveyPreview(author);
  const runtime = new RuntimeObserver(page);
  const missingImage = page.waitForResponse((response) =>
    response.url().endsWith(`/${missing}`),
  );
  await page.goto(previewUrl);
  expect((await missingImage).status()).toBe(404);
  await expect
    .poll(() =>
      page
        .getByAltText("Available image")
        .evaluate((element: HTMLImageElement) => element.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect
    .poll(async () =>
      (await runtime.snapshot()).events.map((event) => event.type),
    )
    .toContain("survey-media-error");
  await expect(
    page.getByRole("radio", { name: "Unavailable option" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("radio", { name: "Available option", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(
    page.getByText("Response required.", { exact: false }),
  ).toBeVisible();
  await page.getByText("Available option", { exact: true }).click();
  await page.getByPlaceholder("Survey answer").fill("Still responding");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.locator("#jspsych-data-display")).toContainText(
    '"available"',
  );
  expect((await runtime.snapshot()).errors).toEqual([]);
});
