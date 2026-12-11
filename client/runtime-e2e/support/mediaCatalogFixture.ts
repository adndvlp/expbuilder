import { expect } from "@playwright/test";
import sharp from "sharp";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { typed } from "./responsiveScene";
import { runtimeApiBaseUrl } from "./session";

export const csvTrial = "Images from CSV";
export const typedTrial = "Images from Typed Value";
export const skippedTrial = "Unselected route";
export const endTrial = "Original value matched";
const loopName = "Media loop";
export const red = "a.png";
export const green = "face-a.png";
export const blue = "foto á #1%.png";
export const rgb = {
  [red]: [255, 0, 0],
  [green]: [0, 255, 0],
  [blue]: [0, 0, 255],
};
export const catalogUrl = (name: string) => `img/${encodeURIComponent(name)}`;
const csv = (value: string) => ({ source: "csv", value });
type Binding = ReturnType<typeof csv> | ReturnType<typeof typed>;

function visualTrial(stimulus: Binding, background: Binding, choices: Binding) {
  return {
    components: typed([
      {
        type: "ImageComponent",
        name: typed("main"),
        coordinates: { x: 0, y: 0 },
        stimulus,
        width: typed(12),
        height: typed(12),
      },
    ]),
    response_components: typed([
      {
        type: "SketchpadComponent",
        name: typed("sketch"),
        coordinates: { x: 60, y: 0 },
        canvas_shape: typed("rectangle"),
        canvas_width: typed(96),
        canvas_height: typed(96),
        stroke_color: typed("#222"),
        stroke_width: typed(2),
        stroke_color_palette: typed(["#222"]),
        background_color: typed("#ffffff"),
        background_image: background,
        key_to_draw: typed(null),
        prompt: typed(null),
      },
      {
        type: "ButtonResponseComponent",
        name: typed("choice"),
        choices,
        coordinates: { x: 0, y: -60 },
        image_button_width: typed(72),
        image_button_height: typed(72),
      },
    ]),
    response_ends_trial: typed(true),
  };
}

async function uploadImages(experimentId: string) {
  const body = new FormData();
  for (const [name, [r, g, b]] of Object.entries(rgb)) {
    const buffer = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r, g, b } },
    })
      .png()
      .toBuffer();
    body.append(
      "files",
      new Blob([new Uint8Array(buffer)], { type: "image/png" }),
      name,
    );
  }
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
  const { files } = (await library.json()) as { files: UploadedFile[] };
  expect(files).toEqual(
    expect.arrayContaining(
      Object.keys(rgb).map((name) => ({
        name,
        type: "img",
        url: catalogUrl(name),
      })),
    ),
  );
  return files;
}

export async function authorMediaExperiment() {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`media-acceptance-${Date.now()}`);
  const files = await uploadImages(author.experimentId);
  await author.createTrial(csvTrial);
  await author.createLoop(loopName, [csvTrial]);
  await author.configureDynamicTrial(
    csvTrial,
    visualTrial(csv("picture"), csv("background"), csv("option")),
  );
  const rows = [
    {
      picture: red,
      background: green,
      option: blue,
      stimulus: "wrong.png",
      background_image: "wrong.png",
    },
    {
      picture: catalogUrl(green),
      background: catalogUrl(red),
      option: catalogUrl(blue),
      stimulus: "wrong.png",
      background_image: "wrong.png",
    },
  ];
  const update = author.session.canvasDependencies();
  await update.updateLoop(author.id(loopName), {
    csvJson: rows,
    csvColumns: Object.keys(rows[0]),
    randomize: false,
    repetitions: 1,
  });
  await update.updateTrial(author.id(csvTrial), { csvFromLoop: true });

  await author.createTrial(typedTrial);
  await author.createTrial(skippedTrial);
  await author.addRootBranch(typedTrial, endTrial);
  await author.configureDynamicTrial(
    typedTrial,
    visualTrial(typed(green), typed(red), typed([blue, "Other response"])),
  );
  await author.configureButtonTrial(skippedTrial);
  await author.configureButtonTrial(endTrial);
  await author.configureBranchConditions(typedTrial, [
    {
      id: 91,
      rules: [{ column: "choice_response", op: "==", value: blue }],
      nextTrialAlias: endTrial,
    },
  ]);
  const graph = await author.assertHealthyGraph();
  return { author, files, graph };
}
