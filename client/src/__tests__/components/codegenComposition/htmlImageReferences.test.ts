import {
  describe,
  expect,
  getColumnValue,
  it,
  useTrialCode,
} from "./testHarness";
import { resolveHtmlImages } from "../../../pages/ExperimentBuilder/utils/htmlImageReferences";
import { writeHtmlBuilderFragment } from "../../../pages/ExperimentBuilder/utils/htmlBuilderFragment/format";

const files = [
  { name: "foto #1%.png", url: "img/foto%20%231%25.png", type: "img" },
  { name: "foto.png", url: "img/foto.png", type: "img" },
  { name: "a,b.png", url: "img/a%2Cb.png", type: "img" },
];

const typed = <T>(value: T) => ({ source: "typed" as const, value });
const csv = (value: string) => ({ source: "csv" as const, value });
const photo = '<img src="foto #1%.png" alt="Photo">';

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
    trialName: "Images in HTML",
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

describe("images within authored HTML", () => {
  it("scopes localized Survey fragments after mapping and prepares a declarative override", () => {
    const source = writeHtmlBuilderFragment({ html: photo, css: "img:hover{opacity:.5}" });
    const { mappedJson } = compile({
      columnMapping: {
        response_components: typed([
          {
            type: "SurveyComponent",
            survey_json: typed({ elements: [
              { type: "html", name: "intro", html: { default: source, es: source } },
              { type: "html", name: "detail", html: source },
            ] }),
          },
        ]),
      },
    });
    const [intro, detail] = mappedJson[0].response_components[0].survey_json.elements;
    expect(new Set([intro.html.default, intro.html.es, detail.html]).size).toBe(3);
    expect(intro.html.es).toContain('src="img/foto%20%231%25.png"');
    expect(detail.html).toMatch(/:where\(\[data-expbuilder-html-scope="[a-f\d]+"\]\) img:hover/);
    const overridden = compile({
      pluginName: "plugin-html-keyboard-response",
      parameters: [{ key: "stimulus", type: "html_string" }],
      columnMapping: { stimulus: typed("<p>Old</p>") },
      paramsOverride: [{ id: 1, rules: [], paramsToOverride: { stimulus: typed(source) } }],
    });
    expect(JSON.stringify(overridden.mappedJson)).toContain("data-expbuilder-html-scope");
  });

  it("changes only image references and keeps srcset descriptors, CSS and authored markup", () => {
    const script = '<script>const source = "<img src=missing.png>";</script>';
    const external =
      '<img src="https://example.com/photo.png?a=1&amp;b=2#main">';
    const outsideLibrary =
      '<img src="/assets/foto.png"><img src="{{ photo }}">';
    const html = [
      "<!-- <img src=missing.png> -->",
      script,
      external,
      outsideLibrary,
      `<picture><source srcset="data:image/png;base64,AAA 1x, a,b.png 2x">${photo}</picture>`,
      "<div style='background: linear-gradient(black, white), url(\"foto.png\"); color: red'>foto.png</div>",
      '<style>.selected { background-image: url("foto.png?v=2#image"); content: "foto.png" }</style>',
      '<video><source srcset="missing.png 2x"></video>',
    ].join("\n");

    expect(resolveHtmlImages(html, files)).toBe(
      html
        .replace(photo, '<img src="img/foto%20%231%25.png" alt="Photo">')
        .replace("a,b.png 2x", "img/a%2Cb.png 2x")
        .replace('url("foto.png")', 'url("img/foto.png")')
        .replace('url("foto.png?v=2#image")', 'url("img/foto.png?v=2#image")'),
    );
  });

  it("normalizes native HTML fields and preserves script tags within data", () => {
    const params = [{ key: "stimulus", type: "html_string" }];
    const source = `${photo}<script>console.log("authored");</script>`;
    const { mappedJson, genTrialCode } = compile({
      pluginName: "plugin-html-keyboard-response",
      parameters: params,
      columnMapping: { stimulus: typed(source) },
    });
    expect(mappedJson[0].stimulus).toBe(
      source.replace("foto #1%.png", files[0].url),
    );
    expect(genTrialCode()).toContain("\\u003c/script>");
    expect(genTrialCode()).not.toContain("</script>");
  });

  it("uses each selected CSV fragment and handles nested localized Survey HTML", () => {
    const responseComponents = [
      {
        type: "SurveyComponent",
        name: typed("survey"),
        survey_json: typed({
          pages: [
            {
              elements: [
                {
                  type: "panel",
                  elements: [
                    {
                      type: "html",
                      name: "illustration",
                      html: { default: photo, es: '<img src="a,b.png">' },
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
    ];
    const { mappedJson } = compile({
      columnMapping: {
        components: typed([
          { type: "HtmlComponent", stimulus: csv("fragment") },
        ]),
        response_components: typed(responseComponents),
      },
      csvJson: [
        { stimulus: '<img src="wrong.png">', fragment: photo },
        { fragment: '<img src="foto.png">' },
      ],
    });
    expect(mappedJson.map((row) => row.components[0].stimulus)).toEqual([
      `<img src="${files[0].url}" alt="Photo">`,
      '<img src="img/foto.png">',
    ]);
    expect(
      mappedJson[0].response_components[0].survey_json.pages[0].elements[0]
        .elements[0].html,
    ).toEqual({
      default: `<img src="${files[0].url}" alt="Photo">`,
      es: '<img src="img/a%2Cb.png">',
    });
    expect(
      responseComponents[0].survey_json.value.pages[0].elements[0].elements[0]
        .html.default,
    ).toBe(photo);
  });

  it("identifies the exact HTML attribute and CSV row in a diagnostic", () => {
    expect(() =>
      compile({
        columnMapping: {
          components: typed([
            {
              type: "HtmlComponent",
              name: typed("illustration"),
              stimulus: csv("fragment"),
            },
          ]),
        },
        csvJson: [
          { fragment: '<img src="foto.png">' },
          { fragment: '<img src="missing.png">' },
        ],
      }),
    ).toThrow(
      'Trial "Images in HTML", illustration.stimulus img[src], CSV data row 2, column "fragment": media file "missing.png" is missing',
    );
  });

  it("identifies an ambiguous image in a Survey question's background style", () => {
    expect(() =>
      compile({
        columnMapping: {
          response_components: typed([
            {
              type: "SurveyComponent",
              name: typed("survey"),
              survey_json: typed({
                elements: [
                  {
                    name: "intro",
                    type: "html",
                    html: '<div style="background-image:url(foto.png)">Intro</div>',
                  },
                ],
              }),
            },
          ]),
        },
        uploadedFiles: [
          ...files,
          { name: "foto.png", url: "img/other/foto.png", type: "img" },
        ],
      }),
    ).toThrow(
      /survey\.survey_json\.intro\.html background-image: media file "foto\.png" is ambiguous/,
    );
  });

  it("resolves the HTML passed by a declarative override", () => {
    const { mappedJson } = compile({
      columnMapping: {
        components: typed([
          {
            type: "HtmlComponent",
            name: typed("illustration"),
            stimulus: typed("<p>Default</p>"),
          },
        ]),
      },
      csvJson: [{ replacement: photo }],
      paramsOverride: [
        {
          id: 1,
          rules: [],
          paramsToOverride: {
            "components::illustration::stimulus": csv("replacement"),
          },
        },
      ],
    });
    const overrides = Object.entries(mappedJson[0]).find(([key]) =>
      key.startsWith("__expbuilderMediaOverrides"),
    )?.[1];
    expect(overrides[0]["components::illustration::stimulus"]).toBe(
      photo.replace("foto #1%.png", files[0].url),
    );
    expect(mappedJson[0].components[0].stimulus).toBe("<p>Default</p>");
  });
});
