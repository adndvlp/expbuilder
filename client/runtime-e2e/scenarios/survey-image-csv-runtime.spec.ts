import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { generateLoopCode } from "../../src/pages/ExperimentBuilder/utils/codegen/generateLoopCode";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { buildScenarioPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { image, typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

const trialName = "Survey";
const loopName = "Survey images";
const first = "face one.png";
const second = "face-two.png";
const firstPath = `img/${encodeURIComponent(first)}`;
const secondPath = `img/${second}`;
const rows = [
  { photo: first, left: second, right: firstPath },
  { photo: secondPath, left: "", right: second },
  { photo: "img/deleted.png", left: "", right: "" },
];

async function uploadSurveyFiles(
  experimentId: string,
): Promise<UploadedFile[]> {
  const body = new FormData();
  body.append(
    "files",
    new Blob([Buffer.from(image.split(",")[1], "base64")], {
      type: "image/png",
    }),
    first,
  );
  const secondImage = await readFile(
    new URL("../../src/assets/image.png", import.meta.url),
  );
  body.append("files", new Blob([secondImage], { type: "image/png" }), second);
  const upload = await fetch(
    `${runtimeApiBaseUrl}/api/upload-files/${experimentId}`,
    {
      method: "POST",
      body,
    },
  );
  expect(upload.ok).toBe(true);

  const library = await fetch(
    `${runtimeApiBaseUrl}/api/list-files/all/${experimentId}`,
  );
  expect(library.ok).toBe(true);
  const { files } = await library.json();
  expect(files).toEqual(
    expect.arrayContaining([
      { name: first, url: firstPath, type: "img" },
      { name: second, url: secondPath, type: "img" },
    ]),
  );
  return files;
}

async function authorSurvey(inheritCsv: boolean) {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-images-${Date.now()}`);
  const uploadedFiles = await uploadSurveyFiles(author.experimentId);
  await author.createTrial(trialName);
  await author.configureDynamicTrial(trialName, {
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_json: typed({
          pages: [
            {
              elements: [
                {
                  type: "image",
                  name: "stimulus",
                  altText: "Survey stimulus",
                  imageLink: firstPath,
                  imageLinkColumn: "photo",
                  imageWidth: "160",
                  imageHeight: "100",
                },
                {
                  type: "imagepicker",
                  name: "choice",
                  isRequired: true,
                  showLabel: true,
                  imageWidth: 80,
                  imageHeight: 80,
                  choices: [
                    { value: "left-id", text: "Left", imageLinkColumn: "left" },
                    {
                      value: "right-id",
                      text: "Right",
                      imageLinkColumn: "right",
                    },
                  ],
                },
                { type: "text", name: "note", placeholder: "Survey answer" },
              ],
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });

  if (inheritCsv) {
    await author.createLoop(loopName, [trialName]);
    await author.session.canvasDependencies().updateLoop(author.id(loopName), {
      csvJson: rows,
      csvColumns: Object.keys(rows[0]),
      repetitions: 1,
      randomize: false,
    });
  }
  await author.session.canvasDependencies().updateTrial(author.id(trialName), {
    csvFromLoop: inheritCsv,
    csvJson: inheritCsv ? [{ photo: "unused.png" }] : rows,
  });

  return { author, uploadedFiles };
}

const answers = [
  { note: "First row", choice: "left-id" },
  { note: "Second row", choice: "right-id" },
  { note: "Third row", choice: null },
];

async function completeRows(page: Page) {
  const stimulus = page.getByAltText("Survey stimulus");
  const survey = page.locator("#jspsych-survey-surveyjs-container");
  const complete = page.getByRole("button", { name: "Complete", exact: true });
  const left = page.getByRole("radio", { name: "Left", exact: true });
  const right = page.getByRole("radio", { name: "Right", exact: true });
  const note = page.getByPlaceholder("Survey answer");

  await expect(stimulus).toHaveAttribute("src", firstPath);
  await expect
    .poll(() => stimulus.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(survey.locator(`img[src="${secondPath}"]`)).toBeVisible();
  await page.getByText("Left", { exact: true }).click();
  await note.fill(answers[0].note);
  await complete.click();

  await expect(stimulus).toHaveAttribute("src", secondPath);
  await expect
    .poll(() => stimulus.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(left).toBeDisabled();
  await expect(right).toBeEnabled();
  await complete.click();
  await expect(
    page.getByText("Response required.", { exact: false }),
  ).toBeVisible();
  await page.getByText("Right", { exact: true }).click();
  await note.fill(answers[1].note);
  await complete.click();

  await expect(left).toBeDisabled();
  await expect(right).toBeDisabled();
  await expect(stimulus).toBeHidden();
  await note.fill(answers[2].note);
  await complete.click();
}

function expectResponses(
  rows: Record<string, unknown>[],
  trialId: number | string,
) {
  const responses = rows
    .filter((row) => String(row.builder_id) === String(trialId))
    .map((row) => row.survey_response);
  expect(responses).toMatchObject(answers);
  expect(responses).toHaveLength(answers.length);
}

test("[RUNTIME-SURVEY-CSV-DEMO] Run Demo renders the images for each inherited CSV row", async ({
  page,
}) => {
  const { author, uploadedFiles } = await authorSurvey(true);
  const { client, experimentId } = author;
  const loop = await client.getLoop(experimentId, author.id(loopName));
  const graph = await author.assertHealthyGraph();
  const code = await generateLoopCode(
    loop,
    experimentId,
    uploadedFiles,
    (id) => client.getTrial(experimentId, id),
    async (id) => graph.scopes[String(id)]?.items ?? [],
    (id) => client.getLoop(experimentId, id),
    { apiBaseUrl: runtimeApiBaseUrl },
  );
  const url = await buildScenarioPreview(experimentId, loopName, code);
  const runtime = new RuntimeObserver(page);
  await page.goto(url);
  await completeRows(page);

  const output = page.locator("#jspsych-data-display");
  await expect(output).toBeVisible();
  expectResponses(
    JSON.parse((await output.textContent())!),
    author.id(trialName),
  );
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-CSV-LOCAL] a local artefact renders trial CSV images and persists each answer", async ({
  page,
}) => {
  const { author, uploadedFiles } = await authorSurvey(false);
  const artifact = await author.compileAndBuild(uploadedFiles);
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  await completeRows(page);

  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  expectResponses(session.data, author.id(trialName));
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-CSV-PUBLIC] the public artefact loads published images for each inherited CSV row", async ({
  page,
}) => {
  const { author, uploadedFiles } = await authorSurvey(true);
  const artifact = await author.compileAndBuild(uploadedFiles);
  const { url, uploads } = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
    uploadedFiles,
  );
  const runtime = new RuntimeObserver(page);
  const publishedImage = page.waitForResponse(`${url}${firstPath}`);
  await page.goto(url);
  await completeRows(page);

  expect((await publishedImage).ok()).toBe(true);
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const events = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) => upload.data.events ?? []);
  expectResponses(
    events.map((event) => event.payload),
    author.id(trialName),
  );
  expect(
    uploads.filter((upload) => upload.action === "completeSession"),
  ).toEqual([
    expect.objectContaining({ expectedEventCount: events.length }),
  ]);
  await runtime.assertNoRuntimeFailures();
});
