import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { generateSingleTrialCode } from "../../src/pages/ExperimentBuilder/utils/generateTrialLoopCodes";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { buildScenarioPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { image, typed } from "../support/responsiveScene";
import { loadPersistedSession, runtimeApiBaseUrl } from "../support/session";

const trial = "Choose image";
const overrideTrial = "Override image";
const first = "face-a #1%.png";
const second = "a.png";
const firstPath = `img/${encodeURIComponent(first)}`;
const secondPath = `img/${second}`;
const csv = (value: string) => ({ source: "csv" as const, value });

function imageButtons(
  choices: ReturnType<typeof typed> | ReturnType<typeof csv>,
) {
  return {
    response_components: typed([
      { type: "ButtonResponseComponent", name: typed("photo"), choices },
    ]),
    response_ends_trial: typed(true),
  };
}

async function authorImageChoices() {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`button-images-${Date.now()}`);
  const upload = new FormData();
  upload.append(
    "files",
    new Blob([Buffer.from(image.split(",")[1], "base64")], {
      type: "image/png",
    }),
    first,
  );
  const png = await readFile(
    new URL("../../src/assets/image.png", import.meta.url),
  );
  upload.append("files", new Blob([png], { type: "image/png" }), second);
  const { experimentId } = author;
  const response = await fetch(
    `${runtimeApiBaseUrl}/api/upload-files/${experimentId}`,
    {
      method: "POST",
      body: upload,
    },
  );
  expect(response.ok).toBe(true);
  const library = await fetch(
    `${runtimeApiBaseUrl}/api/list-files/all/${experimentId}`,
  );
  expect(library.ok).toBe(true);
  const { files } = (await library.json()) as { files: UploadedFile[] };

  await author.createTrial(trial);
  await author.configureDynamicTrial(trial, imageButtons(csv("choice")));
  await author.session.canvasDependencies().updateTrial(author.id(trial), {
    csvJson: [{ choice: first }, { choice: secondPath }],
    csvColumns: ["choice"],
  });
  return { author, files };
}

async function chooseImage(page: Page, value: string, path: string) {
  const button = page.getByRole("button", { name: value, exact: true });
  const picture = button.locator("img");
  await expect(picture).toHaveAttribute("src", path);
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await button.click();
}

function photoResponses(rows: Record<string, unknown>[]) {
  return rows.flatMap((row) =>
    typeof row.photo_response === "string" ? [row.photo_response] : [],
  );
}

test("[RUNTIME-BUTTON-IMAGE-DEMO] demo preloads the catalog URL and returns the original CSV choices", async ({
  page,
}) => {
  const { author, files } = await authorImageChoices();
  const { client, experimentId } = author;
  const getTrial = (id: string | number) => client.getTrial(experimentId, id);
  const code = await generateSingleTrialCode(
    await getTrial(author.id(trial)),
    files,
    experimentId,
    getTrial,
    undefined,
    undefined,
    { apiBaseUrl: runtimeApiBaseUrl, validateMedia: true },
  );
  const url = await buildScenarioPreview(experimentId, trial, code, files);
  const runtime = new RuntimeObserver(page);
  const loaded = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/${firstPath}`),
  );

  await page.goto(url);
  await chooseImage(page, first, firstPath);
  await chooseImage(page, secondPath, secondPath);

  expect((await loaded).ok()).toBe(true);
  const output = page.locator("#jspsych-data-display");
  await expect(output).toBeVisible();
  expect(photoResponses(JSON.parse((await output.textContent())!))).toEqual([
    first,
    secondPath,
  ]);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-BUTTON-IMAGE-LOCAL] typed images load and comma-separated text remains one response", async ({
  page,
}) => {
  const { author, files } = await authorImageChoices();
  const label = "Continue, please";
  await author.createTrial("Typed image");
  await author.configureDynamicTrial(
    "Typed image",
    imageButtons(typed([first, label])),
  );
  const artifact = await author.compileAndBuild(files);
  const runtime = new RuntimeObserver(page);
  await page.goto(artifact.experimentUrl);
  await chooseImage(page, first, firstPath);
  await chooseImage(page, secondPath, secondPath);
  const picture = page
    .getByRole("button", { name: first, exact: true })
    .locator("img");
  await expect(picture).toHaveAttribute("src", firstPath);
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: label, exact: true }).click();

  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const { session } = await loadPersistedSession(
    author.experimentId,
    await runtime.sessionId(),
  );
  expect(photoResponses(session.data)).toEqual([first, secondPath, label]);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-BUTTON-IMAGE-PUBLIC] the published bundle uses an overridden CSV image and retains its choice value", async ({
  page,
}) => {
  const { author, files } = await authorImageChoices();
  await author.createTrial(overrideTrial);
  await author.configureDynamicTrial(
    overrideTrial,
    imageButtons(typed([second, "Continue"])),
  );
  await author.session
    .canvasDependencies()
    .updateTrial(author.id(overrideTrial), {
      csvJson: [{ replacement: first }],
      csvColumns: ["replacement"],
    });
  await author.configureParamsOverride(overrideTrial, [
    {
      id: 1,
      rules: [
        {
          trialAlias: trial,
          column: "photo_response",
          op: "==",
          value: secondPath,
        },
      ],
      paramsToOverride: {
        "response_components::photo::choices": csv("replacement"),
      },
    },
  ]);

  const artifact = await author.compileAndBuild(files);
  const { url, uploads } = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
    files,
  );
  const runtime = new RuntimeObserver(page);
  await page.goto(url);
  await chooseImage(page, first, firstPath);
  await chooseImage(page, secondPath, secondPath);
  await chooseImage(page, first, firstPath);

  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  const rows = uploads
    .filter((upload) => upload.action === "appendEvents")
    .flatMap((upload) =>
      (upload.data.events ?? []).map((event) => event.payload),
    );
  expect(photoResponses(rows)).toEqual([first, secondPath, first]);
  await runtime.assertNoRuntimeFailures();
});
