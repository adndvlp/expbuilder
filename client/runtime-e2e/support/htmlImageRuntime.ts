import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import { runtimeApiBaseUrl } from "./session";

export const first = "face-a.png";
export const second = "face #2.png";
export const firstPath = `img/${first}`;
export const secondPath = `img/${encodeURIComponent(second)}`;

export async function createImageExperiment() {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-images-${Date.now()}`);
  const upload = new FormData();
  for (const [asset, name] of [["audio.png", first], ["image.png", second]]) {
    const bytes = await readFile(new URL(`../../src/assets/${asset}`, import.meta.url));
    upload.append("files", new Blob([bytes], { type: "image/png" }), name);
  }
  const { experimentId } = author;
  const uploadResponse = await fetch(
    `${runtimeApiBaseUrl}/api/upload-files/${experimentId}`,
    {
      method: "POST",
      body: upload,
    },
  );
  expect(uploadResponse.ok).toBe(true);
  const library = await fetch(
    `${runtimeApiBaseUrl}/api/list-files/all/${experimentId}`,
  );
  expect(library.ok).toBe(true);
  const { files } = (await library.json()) as { files: UploadedFile[] };
  return { author, files };
}

export async function expectImage(
  scope: Page | Locator | FrameLocator,
  alt: string,
  urlSuffix: string,
) {
  const picture = scope.getByAltText(alt, { exact: true });
  await expect(picture).toBeVisible();
  await expect
    .poll(() =>
      picture.evaluate((img: HTMLImageElement) =>
        img.naturalWidth > 0 ? new URL(img.currentSrc).pathname : "",
      ),
    )
    .toEqual(expect.stringContaining(`/${urlSuffix}`));
}
