import { expect, test } from "@playwright/test";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { runtimeApiBaseUrl, loadPersistedSession } from "../support/session";
import { buildScenarioTrialPreview } from "../support/buildScenarioPreview";
import { image, typed } from "../support/responsiveScene";
import {
  readFixtureVideo,
  sizingSnapshot,
} from "../support/surveySizingScenario";
import { ScenarioAuthor } from "../authoring/ScenarioAuthor";

test("[RUNTIME-SURVEY-SIZING-CONTROLS] keeps mixed controls natural at normal and narrow viewports", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-controls-${Date.now()}`);
  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [
            { type: "text", name: "rowLeft", title: "Left" },
            {
              type: "text",
              name: "rowRight",
              title: "Right",
              startWithNewLine: false,
            },
            {
              type: "rating",
              name: "rating",
              title: "Rate it",
              rateValues: ["1", "2", "3", "4", "5"],
            },
            {
              type: "radiogroup",
              name: "radio",
              title: "Pick one",
              choices: ["Alpha", "Beta", "Gamma"],
            },
            {
              type: "checkbox",
              name: "check",
              title: "Pick many",
              choices: ["One", "Two", "Three"],
            },
            { type: "dropdown", name: "drop", title: "Drop it", choices: ["A", "B", "C"] },
            { type: "comment", name: "comment", title: "Comment" },
            {
              type: "matrix",
              name: "matrix",
              title: "Wide matrix",
              columns: Array.from({ length: 8 }, (_, index) => ({
                value: `col${index + 1}`,
                text: `Column ${index + 1}`,
                cellType: "text",
                width: "180px",
              })),
              rows: ["Row one", "Row two"],
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  const url = await buildScenarioTrialPreview(author, "Survey");
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
    .toBe(true);

  await expect(page.locator(".sd-rating")).toBeVisible();
  await expect(page.locator("[data-name='radio'] .sd-radio").first()).toBeVisible();
  await expect(page.locator("[data-name='check'] .sd-checkbox").first()).toBeVisible();
  await expect(page.locator("textarea.sd-comment")).toBeVisible();

  const left = page.locator("[data-name='rowLeft'] input");
  const right = page.locator("[data-name='rowRight'] input");
  const leftBefore = await left.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));
  const rightBefore = await right.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));

  // Dropdown por teclado (popup y selección).
  await page.locator("[data-name='drop'] .sd-dropdown").click();
  await expect(page.locator(".sd-dropdown__filter-string-input")).toBeFocused();
  await page.keyboard.type("b");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".sd-dropdown__value")).toContainText("B");

  // Matriz ancha: scroll horizontal del propio control con ArrowRight.
  const matrix = page.locator("[data-name='matrix']");
  const box = page.locator("#jspsych-survey-surveyjs-container");
  for (let wheel = 0; wheel < 25; wheel++) {
    const boxRect = (await box.boundingBox())!;
    const rect = await matrix.boundingBox();
    if (
      rect &&
      rect.y >= boxRect.y - 1 &&
      rect.y + rect.height <= boxRect.y + boxRect.height + 1
    ) {
      break;
    }
    await page.mouse.move(
      boxRect.x + boxRect.width / 2,
      boxRect.y + boxRect.height / 2,
    );
    await page.mouse.wheel(0, 300);
  }
  await expect
    .poll(async () =>
      matrix.evaluate((el) => el.scrollWidth > el.clientWidth),
    )
    .toBe(true);
  await matrix.locator(".sd-matrix__label").first().click();
  for (let arrow = 0; arrow < 8; arrow++) {
    if ((await matrix.evaluate((el) => el.scrollLeft)) > 0) break;
    await page.keyboard.press("ArrowRight");
  }
  expect(await matrix.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

  // Viewport estrecho: dimensiones lógicas de los controles intactas.
  await page.setViewportSize({ width: 720, height: 800 });
  await expect
    .poll(async () => (await sizingSnapshot(page)).box?.offsetW)
    .toBe(760);
  // (cast de tipos en las evaluaciones de DOM, sin cambios de comportamiento)

  expect(
    await left.evaluate((el) => ({
      width: (el as HTMLElement).offsetWidth,
      height: (el as HTMLElement).offsetHeight,
    })),
  ).toEqual(leftBefore);
  expect(
    await right.evaluate((el) => ({
      width: (el as HTMLElement).offsetWidth,
      height: (el as HTMLElement).offsetHeight,
    })),
  ).toEqual(rightBefore);
  expect((await sizingSnapshot(page)).rootCoversHost).toBe(true);
  await runtime.assertNoRuntimeFailures();
});

test("[RUNTIME-SURVEY-SIZING-MEDIA] preserves declared media sizes and submits with an unavailable image picker", async ({
  page,
}) => {
  const author = new ScenarioAuthor(runtimeApiBaseUrl);
  await author.createExperiment(`survey-media-size-${Date.now()}`);

  // H-04: Video Display con recurso local pequeño y determinista (fixture
  // runtime-e2e/fixtures/tiny-video.webm, 1.5 KB, WebM de 32×32).
  const videoBlob = new Blob([
    await readFixtureVideo(
      new URL("../fixtures/tiny-video.webm", import.meta.url),
    ),
  ]);
  const body = new FormData();
  body.append("files", videoBlob, "tiny-video.webm");
  const upload = await fetch(
    `${runtimeApiBaseUrl}/api/upload-files/${author.experimentId}`,
    { method: "POST", body },
  );
  expect(upload.ok).toBe(true);
  const { fileUrls } = (await upload.json()) as { fileUrls: string[] };
  expect(fileUrls).toHaveLength(1);
  const videoLink = `${runtimeApiBaseUrl}/${fileUrls[0]}`;

  await author.createTrial("Survey");
  await author.configureDynamicTrial("Survey", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("survey"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed({
          elements: [
            {
              // survey-core 2.3.15 no registra un tipo "video" independiente:
              // el display de video es la pregunta image con contentMode video.
              type: "image",
              name: "clip",
              title: "Tiny clip",
              contentMode: "video",
              imageLink: videoLink,
              imageWidth: "160",
              imageHeight: "90",
            },
            {
              type: "image",
              name: "photo",
              imageLink: image,
              imageWidth: "120",
              imageHeight: "90",
            },
            {
              type: "imagepicker",
              name: "choice",
              isRequired: true,
              choices: [{ value: "a", text: "Option A", imageLink: "" }],
            },
            {
              type: "text",
              name: "note",
              title: "Note",
              placeholder: "Survey answer",
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  const url = await buildScenarioTrialPreview(author, "Survey");
  const runtime = new RuntimeObserver(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.locator("#jspsych-survey-surveyjs-container")).toBeVisible();
  await expect
    .poll(async () => (await sizingSnapshot(page)).rootCoversHost)
    .toBe(true);

  // La imagen conserva las medidas declaradas en píxeles lógicos.
  const imageEl = page.locator("[data-name='photo'] img").first();
  await expect(imageEl).toBeVisible();
  const logicalImage = await imageEl.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));
  expect(logicalImage.width).toBe(120);
  expect(logicalImage.height).toBe(90);

  // H-04: el video conserva sus dimensiones explícitas declaradas.
  const videoEl = page.locator("[data-name='clip'] video").first();
  await expect(videoEl).toBeVisible();
  const logicalVideo = await videoEl.evaluate((el) => ({
    width: (el as HTMLElement).offsetWidth,
    height: (el as HTMLElement).offsetHeight,
  }));
  expect(logicalVideo.width).toBe(160);
  expect(logicalVideo.height).toBe(90);

  // El picker con recurso no disponible queda deshabilitado (comportamiento
  // nativo existente) y la validación permite continuar.
  await expect(page.getByRole("radio", { name: "Option A" })).toBeDisabled();

  await page.setViewportSize({ width: 720, height: 800 });
  await expect
    .poll(async () =>
      imageEl.evaluate((el) => ({ width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight })),
    )
    .toEqual(logicalImage);
  expect(await videoEl.evaluate((el) => ({ width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight }))).toEqual(
    logicalVideo,
  );
  // Sin regresión de overflow horizontal con la multimedia explícita.
  expect((await sizingSnapshot(page)).box!.scrollW).toBeLessThanOrEqual(
    (await sizingSnapshot(page)).box!.clientW + 1,
  );

  await page.getByPlaceholder("Survey answer").fill("Media response");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  // El preview de un solo trial vuelca los datos del trial al terminar; la
  // validación de Image Picker con recurso no disponible permite completar
  // (persistencia cubierta por [RUNTIME-SURVEY-MEDIA-UNAVAILABLE]).
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.body.innerText.includes('"trial_type": "DynamicPlugin"'),
      ),
    )
    .toBe(true);
  await runtime.assertNoRuntimeFailures();
});

