import { expect, test, type Page } from "@playwright/test";
import { RuntimeObserver } from "../runtime/RuntimeObserver";
import { runtimeApiBaseUrl } from "../support/session";
import { generateSingleTrialCode } from "../../src/pages/ExperimentBuilder/utils/generateTrialLoopCodes";
import { writeHtmlBuilderFragment } from "../../src/pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import { buildScenarioPreview } from "../support/buildScenarioPreview";
import { publishScenarioWithPersistence } from "../support/publicScenarioRuntime";
import { typed } from "../support/responsiveScene";
import { createImageExperiment, expectImage, first, second, firstPath, secondPath } from "../support/htmlImageRuntime";

const trialName = "HTML images";
const imageFragment = (src: string) =>
  writeHtmlBuilderFragment({
    html: `<img src="${src}" alt="HTML illustration" style="width:80px">`,
    css: ":root{--gold:rgb(12, 34, 56)} @media(min-width:100px){@supports(display:grid){img{border:2px solid var(--gold)}}}",
  });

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
