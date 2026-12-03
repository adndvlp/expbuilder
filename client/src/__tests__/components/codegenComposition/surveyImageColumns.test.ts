import {
  describe,
  expect,
  it,
  useTrialCode,
  type ColumnMappingEntry,
} from "./testHarness";
import { resolveColumnValue } from "../../../pages/ExperimentBuilder/utils/codegen/columnValues";

const files = [
  { name: "a.png", url: "img/a.png", type: "img" },
  { name: "face-a.png", url: "img/face-a.png", type: "img" },
  { name: "face b.png", url: "img/face%20b.png", type: "img" },
  { name: "tone.mp3", url: "aud/tone.mp3", type: "aud" },
];

function typed(value: unknown): ColumnMappingEntry {
  return { source: "typed", value };
}

function compile(
  columnMapping: Record<string, ColumnMappingEntry>,
  csvJson: Record<string, unknown>[],
  { isInLoop = false, pluginName = "plugin-dynamic" } = {},
) {
  const parameters = Object.keys(columnMapping).map((key) => ({
    key,
    type: "object",
  }));
  return useTrialCode({
    id: 1,
    branches: [],
    branchConditions: [],
    pluginName,
    parameters,
    data: [],
    getColumnValue: (mapping, row, fallback, key) =>
      resolveColumnValue(parameters, mapping, row, fallback, key),
    columnMapping,
    uploadedFiles: files,
    csvJson,
    trialName: "survey",
    includesExtensions: false,
    extensions: "",
    orders: false,
    stimuliOrders: [],
    categories: false,
    categoryData: [],
    isInLoop,
  });
}

function dynamicSurvey(survey: unknown) {
  return {
    response_components: typed([
      { type: "SurveyComponent", survey_json: typed(survey) },
    ]),
  };
}

describe("Survey image column generation", () => {
  it("resolves flat Survey images per row and clears unresolvable cells", () => {
    const image = {
      type: "image",
      name: "stimulus",
      imageLink: "img/a.png",
      imageLinkColumn: "photo",
    };
    const { mappedJson, genTrialCode } = compile(
      dynamicSurvey({ elements: [image] }),
      [
        { photo: " face-a.png " },
        { photo: "face b.png" },
        { photo: " " },
        { photo: "img/deleted.png" },
        { photo: "http://localhost:3001/img/deleted.png" },
        { photo: "tone.mp3" },
        { other: "face-a.png" },
      ],
    );

    const elements = mappedJson.map(
      (row) => row.response_components[0].survey_json.elements[0],
    );
    expect(elements).toEqual(
      ["img/face-a.png", "img/face%20b.png", "", "", "", "", ""].map(
        (imageLink) => ({ type: "image", name: "stimulus", imageLink }),
      ),
    );
    expect(image).toEqual({
      type: "image",
      name: "stimulus",
      imageLink: "img/a.png",
      imageLinkColumn: "photo",
    });

    const code = genTrialCode();
    expect(code).toContain(
      'response_components: jsPsych.timelineVariable("response_components")',
    );
    expect(code).toContain('"imageLink":"img/face-a.png"');
    expect(code).toContain('"imageLink":"img/face%20b.png"');
    expect(code).not.toContain("imageLinkColumn");
  });

  it("resolves nested images in a serialized, paged loop Survey", () => {
    const survey = {
      pages: [
        { elements: [{ type: "text", name: "intro" }] },
        {
          elements: [
            {
              type: "panel",
              name: "stimuli",
              elements: [
                { type: "image", name: "stimulus", imageLinkColumn: "photo" },
              ],
            },
          ],
        },
      ],
    };
    const externalImage = "https://example.test/stimulus.png";
    const { mappedJson, genTrialCode } = compile(
      dynamicSurvey(JSON.stringify(survey)),
      [
        { photo: "./img/face b.png" },
        { photo: "/img/face-a.png" },
        { photo: externalImage },
      ],
      { isInLoop: true },
    );

    const compiledImages = mappedJson.map((row) => {
      const json = row.response_components_survey[0].survey_json;
      expect(typeof json).toBe("string");
      const resolved = JSON.parse(json);
      expect(resolved.pages[0]).toEqual(survey.pages[0]);
      return resolved.pages[1].elements[0].elements[0];
    });
    expect(compiledImages).toEqual(
      ["img/face%20b.png", "img/face-a.png", externalImage].map(
        (imageLink) => ({ type: "image", name: "stimulus", imageLink }),
      ),
    );
    expect(genTrialCode()).toContain(
      'response_components: jsPsych.timelineVariable("response_components_survey")',
    );
  });

  it("resolves each Image Picker choice and keeps its response value", () => {
    const fixed = {
      text: "Fixed",
      value: "fixed",
      imageLink: { default: "img/a.png", es: "img/face-a.png" },
    };
    const { mappedJson } = compile(
      dynamicSurvey({
        elements: [
          {
            type: "imagepicker",
            name: "choice",
            isRequired: true,
            choices: [
              { text: "Left", value: "left", imageLinkColumn: "left_image" },
              { text: "Right", value: "right", imageLinkColumn: "right_image" },
              fixed,
            ],
          },
        ],
      }),
      [
        { left_image: "a.png", right_image: "face-a.png" },
        { left_image: "face-a.png", right_image: "" },
      ],
    );
    const choices = mappedJson.map(
      (row) => row.response_components[0].survey_json.elements[0].choices,
    );
    expect(choices).toEqual([
      [
        { text: "Left", value: "left", imageLink: "img/a.png" },
        { text: "Right", value: "right", imageLink: "img/face-a.png" },
        fixed,
      ],
      [
        { text: "Left", value: "left", imageLink: "img/face-a.png" },
        { text: "Right", value: "right", imageLink: "" },
        fixed,
      ],
    ]);
  });

  it("resolves the standalone Survey definition with the same rules", () => {
    const { mappedJson } = compile(
      {
        survey_json: typed({
          elements: [
            { type: "image", name: "bound", imageLinkColumn: "photo" },
            {
              type: "image",
              name: "legacy",
              imageLink: "http://localhost:3000/img/a.png",
            },
          ],
        }),
      },
      [{ photo: "face-a.png" }],
      { pluginName: "plugin-survey" },
    );
    expect(mappedJson[0].survey_json.elements).toEqual([
      { type: "image", name: "bound", imageLink: "img/face-a.png" },
      { type: "image", name: "legacy", imageLink: "img/a.png" },
    ]);
  });

  it("clears a bound image when the trial has no CSV rows", () => {
    const { mappedJson } = compile(
      dynamicSurvey({
        elements: [
          {
            type: "image",
            name: "stimulus",
            imageLink: "img/a.png",
            imageLinkColumn: "photo",
          },
        ],
      }),
      [],
    );
    expect(mappedJson[0].response_components[0].survey_json.elements).toEqual([
      { type: "image", name: "stimulus", imageLink: "" },
    ]);
  });
});
