import {
  describe,
  expect,
  getColumnValue,
  it,
  toCodeIdentifier,
  useTrialCode,
} from "./testHarness";
import { generateSingleTrialCode } from "../../../pages/ExperimentBuilder/utils/generateTrialLoopCodes";
import { loop, timelineTrial, trial } from "../../helpers/trialFactories";
import { resolveButtonChoices } from "../../../../../shared/media/buttonImages";

const files = [
  { name: "a.png", url: "img/a.png", type: "img" },
  { name: "face #1.png", url: "img/face%20%231.png", type: "img" },
  { name: "a.png", url: "aud/a.png", type: "aud" },
];

const typed = <T>(value: T) => ({ source: "typed" as const, value });
const csv = (value: string) => ({ source: "csv" as const, value });

function compile(options: Partial<Parameters<typeof useTrialCode>[0]> = {}) {
  return useTrialCode({
    id: 1,
    branches: [],
    branchConditions: [],
    pluginName: "plugin-dynamic",
    parameters: [{ key: "components", type: "complex" }],
    data: [],
    getColumnValue,
    columnMapping: {},
    uploadedFiles: files,
    csvJson: [],
    trialName: "Media trial",
    includesExtensions: false,
    extensions: "",
    orders: false,
    stimuliOrders: [],
    categories: false,
    categoryData: [],
    validateMedia: true,
    ...options,
  });
}

describe("media bindings", () => {
  it("uses the exact image catalog match without rewriting the button response", () => {
    const choices = ["face #1.png", "img/a.png?variant=1", "Continue, please"];
    const { mappedJson } = compile({
      columnMapping: {
        response_components: typed([
          { type: "ButtonResponseComponent", choices: typed(choices) },
        ]),
      },
    });
    expect(mappedJson[0].response_components[0].choices).toEqual(choices);
    expect(resolveButtonChoices(choices, files)).toEqual([
      { value: choices[0], imageUrl: "img/face%20%231.png" },
      { value: choices[1], imageUrl: choices[1] },
      { value: choices[2], imageUrl: null },
    ]);
    const external = "https://example.test/answer.png?a=1&b=2#top";
    expect(resolveButtonChoices(["img/a.png", external], [])).toEqual([
      { value: "img/a.png", imageUrl: "img/a.png" },
      { value: external, imageUrl: external },
    ]);
  });

  it("points to the CSV cell containing a missing button image", () => {
    expect(() =>
      compile({
        columnMapping: {
          response_components: typed([
            {
              type: "ButtonResponseComponent",
              name: typed("option"),
              choices: csv("picture"),
            },
          ]),
        },
        csvJson: [{ picture: "Keep going" }, { picture: "missing.png" }],
      }),
    ).toThrow(
      'option.choices, CSV data row 2, column "picture": media file "missing.png" is missing',
    );
  });

  it("resolves typed images and CSV Sketchpad backgrounds while preserving text", () => {
    const { mappedJson } = compile({
      columnMapping: {
        components: typed([
          { type: "ImageComponent", stimulus: typed("a.png") },
          { type: "SketchpadComponent", background_image: csv("background") },
          { type: "TextComponent", text: typed("a.png, face #1.png") },
          { type: "HtmlComponent", stimulus: typed("<em>a.png</em>") },
        ]),
      },
      isInLoop: true,
      csvJson: [
        { stimulus: "missing.png", background: "face #1.png" },
        { stimulus: "missing.png", background: "./img/face%20%231.png" },
      ],
    });

    const expected = [
      { type: "ImageComponent", stimulus: "img/a.png" },
      { type: "SketchpadComponent", background_image: "img/face%20%231.png" },
      { type: "TextComponent", text: "a.png, face #1.png" },
      { type: "HtmlComponent", stimulus: "<em>a.png</em>" },
    ];
    expect(
      mappedJson.map(
        (row) => row[`components_${toCodeIdentifier("Media trial")}`],
      ),
    ).toEqual([expected, expected]);
  });

  it("reports the trial, field, data row and selected column when a CSV image is missing", () => {
    expect(() =>
      compile({
        columnMapping: {
          components: typed([
            {
              type: "ImageComponent",
              name: typed("photo"),
              stimulus: csv("actual"),
            },
          ]),
        },
        csvJson: [{ actual: "" }, { actual: "missing.png", stimulus: "a.png" }],
      }),
    ).toThrow(
      'Trial "Media trial", photo.stimulus, CSV data row 2, column "actual": media file "missing.png" is missing',
    );
  });

  it("reports ambiguous fixed filenames even when a homonymous CSV column exists", () => {
    expect(() =>
      compile({
        pluginName: "plugin-image-keyboard-response",
        parameters: [
          { key: "stimulus", type: "string", metadataType: "image" },
        ],
        columnMapping: { stimulus: typed("a.png") },
        uploadedFiles: [
          ...files,
          { name: "a.png", url: "img/subfolder/a.png", type: "img" },
        ],
        csvJson: [{ stimulus: "face #1.png" }],
      }),
    ).toThrow(
      'Trial "Media trial", stimulus: media file "a.png" is ambiguous.',
    );
  });

  it("uses the mapped override cell at runtime and keeps the baseline component intact", () => {
    const { genTrialCode } = compile({
      columnMapping: {
        components: typed([
          {
            type: "ImageComponent",
            name: typed("photo"),
            stimulus: typed("a.png"),
          },
        ]),
      },
      csvJson: [{ replacement: "face #1.png" }, { replacement: "a.png" }],
      paramsOverride: [
        {
          id: 1,
          rules: [],
          paramsToOverride: {
            "components::photo::stimulus": csv("replacement"),
          },
        },
      ],
    });

    const timeline: any[] = [];
    let currentRow: number;
    const jsPsych = {
      timelineVariable: (name: string) => name,
      evaluateTimelineVariable: (name: string) =>
        timeline[0].timeline_variables[currentRow][name],
      data: { get: () => ({ values: () => [] }) },
    };
    const window = {
      ExpBuilderBranching: { evaluateReferencedCondition: () => true },
    };
    new Function(
      "timeline",
      "DynamicPlugin",
      "window",
      "jsPsych",
      genTrialCode(),
    )(timeline, {}, window, jsPsych);
    currentRow = 0;
    const originalComponents = jsPsych.evaluateTimelineVariable("components");
    const trial = { components: originalComponents };
    const onStart = timeline[0].timeline[0].on_start;
    onStart(trial);
    expect(trial.components[0].stimulus).toBe("img/face%20%231.png");
    expect(originalComponents[0].stimulus).toBe("img/a.png");

    currentRow = 1;
    const nextTrial = {
      components: jsPsych.evaluateTimelineVariable("components"),
    };
    onStart(nextTrial);
    expect(nextTrial.components[0].stimulus).toBe("img/a.png");
  });

  it("checks the parent's CSV when previewing a trial that inherits it", async () => {
    const parent = loop({
      id: "parent",
      trials: [1],
      csvJson: [{ photo: "missing.png" }],
    });
    const child = trial({
      id: 1,
      name: "Inherited image",
      plugin: "plugin-dynamic",
      parentLoopId: parent.id,
      csvFromLoop: true,
      csvJson: [{ photo: "a.png" }],
      columnMapping: {
        components: typed([{ type: "ImageComponent", stimulus: csv("photo") }]),
      },
    });
    const fetchImpl: typeof fetch = async () =>
      Response.json({
        parameters: {
          components: { type: "complex" },
          response_components: { type: "complex" },
        },
      });

    await expect(
      generateSingleTrialCode(
        child,
        files,
        "test",
        async () => child,
        async () => [timelineTrial({ id: 1, name: child.name })],
        async () => parent,
        { validateMedia: true, fetchImpl },
      ),
    ).rejects.toThrow(
      'Trial "Inherited image", ImageComponent.stimulus, CSV data row 1, column "photo"',
    );
  });
});
