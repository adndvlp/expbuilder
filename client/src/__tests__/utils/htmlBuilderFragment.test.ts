import { describe, expect, it } from "vitest";
import {
  projectHtmlBuilderFragment,
  readHtmlBuilderFragment,
  writeHtmlBuilderFragment,
} from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import { prepareHtmlForRender } from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/prepare";
import { compileButtonDesign } from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/buttonDesign";
import { validateLocalizedResponseFields } from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/responseFields";
import { resolveSurveyImageColumns } from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/utils/surveyImageLinks";

const response = '<label for="amount">Amount</label><input id="amount" name="amount" type="number" min="0" step="any" data-expbuilder-response="1">';

describe("HTML Builder fragments", () => {
  it("round-trips authored HTML and CSS and scopes conditional rules in place", () => {
    const source = {
      html: '<div class="card" style="padding:12px">{participant}</div>',
      css: ":root{--gold:blue}.card:hover,#title::before{color:var(--gold)}@media(max-width:800px){@supports(display:grid){.card{display:grid}}}",
    };
    const saved = writeHtmlBuilderFragment(source);
    expect(readHtmlBuilderFragment(saved)).toEqual(source);
    const rendered = projectHtmlBuilderFragment(saved, ["trial", "element"]);
    const scope = rendered.match(/data-expbuilder-html-scope="[a-f0-9]+"/)![0];
    const selector = `:where([${scope}])`;
    expect(rendered).toContain(`[${scope}]{--gold:blue}`);
    expect(rendered).toContain(
      `${selector} .card:hover,${selector} #title::before`,
    );
    expect(rendered).toContain(
      `@media(max-width:800px){@supports(display:grid){${selector} .card{display:grid}}}`,
    );
    expect(rendered).toContain(source.html);
    expect(projectHtmlBuilderFragment(rendered, ["other"])).toBe(rendered);
    expect(projectHtmlBuilderFragment(saved, ["trial", "other"])).not.toContain(
      scope,
    );
  });

  it("prepares image references in a copy while preserving array items and legacy markup", () => {
    const source = {
      html: '<picture><source srcset="foto.png 2x"><img src="foto.png"></picture>',
      css: 'picture { background-image: url("foto.png") }',
    };
    const saved = writeHtmlBuilderFragment(source);
    const legacy = '<div class="card"><style>.card{color:blue}</style></div>';
    const files = [{ name: "foto.png", url: "img/foto.png", type: "img" }];
    const first = prepareHtmlForRender([saved, legacy], files) as string[];
    expect(first[0]).toContain('srcset="img/foto.png 2x"');
    expect(first[0]).toContain('src="img/foto.png"');
    expect(first[0]).toContain('url("img/foto.png")');
    expect(first[1]).toBe(legacy);
    expect(prepareHtmlForRender(first, files)).toEqual(first);
    const preview = prepareHtmlForRender(
      saved,
      files,
      undefined,
      (path) => `/exp/${path}`,
    );
    expect(preview).toContain('srcset="/exp/img/foto.png 2x"');
    expect(preview).toContain('url("/exp/img/foto.png")');
    expect(readHtmlBuilderFragment(saved)).toEqual(source);
  });

  it.each([
    ["body .card { color: blue }", /document selector/],
    [
      "@media(max-width:10px){ :root + .other { color: blue } }",
      /fragment root/,
    ],
    ["@keyframes rise { from { opacity: 0 } }", /Unsupported @keyframes/],
    [
      ".card { & > img { color: blue } }",
      /Nested style rules|Unsupported selector/,
    ],
  ])("rejects unscopable CSS in %s", (css, message) => {
    expect(() =>
      writeHtmlBuilderFragment({ html: "<p>Card</p>", css }),
    ).toThrow(message);
  });

  it("validates effective response fields after resolving HTML and retains the fragment format", () => {
    const legacy = '<input name="amount" type="number">';
    const result = prepareHtmlForRender([response, legacy], []) as string[];
    expect(result[0]).toContain("data-expbuilder-html-scope");
    expect(result[0]).toContain(response);
    expect(result[1]).toBe(legacy);
    expect(prepareHtmlForRender(result, [])).toEqual(result);

    const location = { trial: "Intake", field: "prompt", row: 2, column: "stimuli" };
    expect(() => prepareHtmlForRender(response.replace('min="0"', 'min="4" max="2"'), [], location))
      .toThrow(/Intake \/ prompt \/ row 2 \/ stimuli, line 1.*Minimum must be less/);
    expect(() => prepareHtmlForRender(response.replace('name="amount"', 'name="__proto__"'), []))
      .toThrow(/reserved keys/);
    expect(() => prepareHtmlForRender(response + '<script></script>', []))
      .toThrow(/unsupported <script>/);
  });

  it("keeps mixed button source and extracts the separately scoped fields", () => {
    const source = writeHtmlBuilderFragment({
      html: `<div class="row"><button>Go</button>${response}<button>Again</button></div>`,
      css: ".row input { color: navy }",
    });
    const design = compileButtonDesign(source)!;
    expect(design.choices).toEqual(["Go", "Again"]);
    expect(design.template).not.toContain("data-expbuilder-response");
    expect(design.buttonDesign?.source).toBe(source);
    const fields = readHtmlBuilderFragment(design.buttonDesign!.fields)!;
    expect(fields.html).toContain('<div class="row">');
    expect(fields.html).toContain(response);
    expect(fields.html).not.toContain("<button");
    expect(fields.css).toContain(".row input");
  });

  it("allows localized labels and bounds while keeping response identity and type", () => {
    const translated = response.replace("Amount", "Cantidad").replace('min="0"', 'min="-1"');
    expect(() => validateLocalizedResponseFields({ default: response, es: translated }, "Survey")).not.toThrow();
    expect(() => validateLocalizedResponseFields({
      default: response, es: translated.replace('name="amount"', 'name="cantidad"'),
    }, "Survey")).toThrow(/Survey \(es\).*same names and input types/);
  });

  it("rejects Survey name collisions before generating an artifact and scopes repeated panels", () => {
    const custom = { type: "html", name: "payment", html: response };
    const prepareSurvey = (definition: Record<string, unknown>) => resolveSurveyImageColumns(
      definition, undefined, [], undefined, { trial: "Intake", field: "Survey" },
    );
    expect(() => prepareSurvey({
      pages: [
        { elements: [{ type: "text", name: "income", valueName: "amount" }] },
        { elements: [custom] },
      ],
    })).toThrow(/Intake.*amount.*payment.*income/);
    expect(() => prepareSurvey({
      elements: [
        { type: "text", name: "amount" },
        { type: "paneldynamic", name: "payments", templateElements: [custom] },
        { type: "paneldynamic", name: "refunds", templateElements: [custom] },
      ],
    })).not.toThrow();
    expect(() => prepareSurvey({
      elements: [custom, { ...custom, name: "other" }],
    })).toThrow(/amount.*other.*payment/);
  });
});
