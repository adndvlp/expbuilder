import {
  expect,
  test,
  type FrameLocator,
  type Locator,
  type Page,
} from "@playwright/test";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { browserTestEnv } from "../../e2e/harness/browserTestEnv";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { runtimeApiBaseUrl } from "../support/session";
import { generateSingleTrialCode } from "../../src/pages/ExperimentBuilder/utils/generateTrialLoopCodes";
import type { UploadedFile } from "../../src/pages/ExperimentBuilder/utils/codegen/types";
import { writeHtmlBuilderFragment } from "../../src/pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import { buildScenarioPreview } from "../support/buildScenarioPreview";
import { checkComponentCodeEditor, checkSurveyCodeEditor } from "../support/checkHtmlCodeEditor";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { image, typed } from "../support/responsiveScene";

const first = "face-a.png";
const second = "face #2.png";
const firstPath = `img/${first}`;
const secondPath = `img/${encodeURIComponent(second)}`;
const trialName = "HTML images";
const imageFragment = (src: string) =>
  writeHtmlBuilderFragment({
    html: `<img src="${src}" alt="HTML illustration" style="width:80px">`,
    css: ":root{--gold:rgb(12, 34, 56)} @media(min-width:100px){@supports(display:grid){img{border:2px solid var(--gold)}}}",
  });

async function createImageExperiment() {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`html-images-${Date.now()}`);
  const upload = new FormData();
  upload.append(
    "files",
    new Blob([Buffer.from(image.split(",")[1], "base64")], {
      type: "image/png",
    }),
    first,
  );
  const bytes = await readFile(
    new URL("../../src/assets/image.png", import.meta.url),
  );
  upload.append("files", new Blob([bytes], { type: "image/png" }), second);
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

async function expectImage(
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

async function followRows(page: Page) {
  for (const path of [firstPath, secondPath]) {
    await expectImage(page, "HTML illustration", path);
    await expect(page.getByAltText("HTML illustration", { exact: true })).toHaveCSS("border-top-color", "rgb(12, 34, 56)");
    await expectImage(page, "Survey illustration", secondPath);
    await expect(page.getByText("First scoped question")).toHaveCSS(
      "color",
      "rgb(12, 34, 56)",
    );
    await expect(page.getByText("Second scoped question")).toHaveCSS(
      "color",
      "rgb(78, 90, 12)",
    );
    await expect(page.getByText("Outside both fragments")).not.toHaveCSS(
      "color",
      "rgb(78, 90, 12)",
    );
    await expect
      .poll(() =>
        page
          .locator("#picture-background")
          .evaluate((el) => getComputedStyle(el).backgroundImage),
      )
      .toContain(firstPath);
    await page.getByRole("button", { name: "Complete", exact: true }).click();
  }
}

test("[RUNTIME-HTML-IMAGE-ARTIFACTS] resolves HTML in inherited CSV rows and in Survey across demo, local and public artifacts", async ({
  page,
}) => {
  const { author, files } = await createImageExperiment();
  const { experimentId, client } = author;
  const trial = await author.createTrial(trialName);
  await author.configureDynamicTrial(trialName, {
    components: typed([
      {
        type: "HtmlComponent",
        name: typed("artwork"),
        coordinates: { x: -38, y: 0 },
        stimulus: { source: "csv", value: "markup" },
      },
    ]),
    response_components: typed([
      {
        type: "SurveyComponent",
        coordinates: { x: 35, y: 0 },
        survey_json: typed({
          elements: [
            {
              type: "html",
              name: "illustration",
              html: writeHtmlBuilderFragment({
                html: `<p class="shared-color">First scoped question</p><picture><source media="(min-width: 100px)" srcset="${encodeURIComponent(second)} 1x"><img src="${first}" alt="Survey illustration" style="width:80px"></picture><div id="picture-background"></div>`,
                css: `:root{--gold:rgb(12, 34, 56)} .shared-color{color:var(--gold)} #picture-background{background-image:url('${first}');width:80px;height:20px}`,
              }),
            },
            {
              type: "html",
              name: "other",
              html: writeHtmlBuilderFragment({
                html: '<p class="shared-color">Second scoped question</p>',
                css: ".shared-color { color: rgb(78, 90, 12) }",
              }),
            },
            { type: "html", name: "outside", html: '<p class="shared-color">Outside both fragments</p>' },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  await author.createLoop("HTML loop", [trialName]);
  await author.session.canvasDependencies().updateLoop(author.id("HTML loop"), {
    csvJson: [
      { markup: imageFragment(first) },
      { markup: imageFragment(secondPath) },
    ],
    csvColumns: ["markup"],
    randomize: false,
  });
  await author.session
    .canvasDependencies()
    .updateTrial(author.id(trialName), { csvFromLoop: true });
  const graph = await author.assertHealthyGraph();
  const getTrial = (id: string | number) => client.getTrial(experimentId, id);
  const code = await generateSingleTrialCode(
    trial,
    files,
    experimentId,
    getTrial,
    async (id) => graph.scopes[String(id)]?.items ?? [],
    (id) => client.getLoop(experimentId, id),
    { apiBaseUrl: runtimeApiBaseUrl, validateMedia: true },
  );

  const runtime = new RuntimeObserver(page);
  const preview = await buildScenarioPreview(
    experimentId,
    trialName,
    code,
    files,
  );
  await page.goto(preview);
  await followRows(page);
  await expect(page.locator("#jspsych-data-display")).toBeVisible();

  const artifact = await author.compileAndBuild(files);
  await page.goto(artifact.experimentUrl);
  await followRows(page);
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();

  const { url } = await publishScenarioWithPersistence(
    page,
    author,
    artifact.experimentUrl,
    files,
  );
  await page.goto(url);
  await followRows(page);
  await expect(page.getByText("Experiment complete. Thank you!")).toBeVisible();
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-HTML-IMAGE-EDITOR] displays the image in the Survey editor and GrapesJS canvas and saves its original reference", async ({
  page,
}) => {
  const { author } = await createImageExperiment();
  const { experimentId } = author;
  const proxy = {
    target: runtimeApiBaseUrl,
    changeOrigin: true,
    headers: { origin: runtimeApiBaseUrl },
  };
  const vite = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    envFile: false,
    define: Object.fromEntries(
      Object.entries(browserTestEnv(runtimeApiBaseUrl)).map(([key, value]) => [
        `import.meta.env.${key}`,
        JSON.stringify(value),
      ]),
    ),
    server: {
      host: "127.0.0.1",
      hmr: false,
      proxy: { "/api": proxy, [`/${experimentId}/img`]: proxy },
    },
  });
  try {
    await vite.listen(0);
    const url = new URL(
      "e2e/harness/survey-designer.html",
      vite.resolvedUrls!.local[0],
    );
    url.searchParams.set("scenario", "html-images");
    url.searchParams.set("experimentId", experimentId);
    let saved: any;
    await page.route("**/survey-designer/save", async (route) => {
      saved = route.request().postDataJSON();
      await route.fulfill({ json: {} });
    });
    await page.goto(url.href);
    await expectImage(page, "Component illustration", firstPath);
    await page.locator('[data-scene-node-id="html-1"]').click({ force: true });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const frame = page.frameLocator("iframe.gjs-frame");
    await expectImage(frame, "Component illustration", firstPath);
    await page.getByRole("button", { name: "Save HTML", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Save HTML", exact: true }),
    ).toHaveCount(0);
    expect(saved).toBeUndefined();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await checkComponentCodeEditor(page, frame);

    await expectImage(page, "Survey illustration", firstPath);
    await page
      .locator('[data-scene-node-id="survey-1"]')
      .click({ force: true });
    await page.getByRole("button", { name: "Design Survey" }).click();
    const editor = page.getByRole("region", { name: "Survey editor" });
    const livePreview = page
      .getByText("Live Preview", { exact: true })
      .locator("..");
    await expectImage(livePreview, "Survey illustration", firstPath);
    await editor.getByText("Illustration", { exact: true }).click();
    await expect(editor.getByLabel("HTML language")).toHaveValue("es");
    const openCanvas = editor.getByRole("button", { name: "Visual Editor" });
    await openCanvas.click();
    const picture = frame.getByAltText("Survey illustration");
    await checkSurveyCodeEditor(page, frame);
    await expect(picture).toHaveAttribute(
      "src",
      new RegExp(`/${experimentId}/${firstPath}$`),
    );
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await page.getByRole("button", { name: "Save HTML", exact: true }).click();
    await expect(editor.getByLabel("HTML Content")).toHaveValue(/src="face-a.png"/);
    await expect(livePreview.getByAltText("Survey illustration")).toHaveCSS("opacity", "0.5");
    await openCanvas.click();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await page.getByRole("button", { name: "Save HTML", exact: true }).click();
    await page.getByRole("button", { name: "Save Survey" }).click();
    const editedSource = /opacity:\s*\.5[^<]*<\/style><img src="face-a\.png"/;
    await expect
      .poll(() => saved?.response_components?.value?.[0]?.survey_json?.value?.elements?.[0]?.html)
      .toEqual({
        default: "<p>Default illustration</p>",
        es: expect.stringMatching(editedSource),
      });
  } finally {
    await vite.close();
  }
});
