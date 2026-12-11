import { describe, expect, it } from "vitest";
import {
  projectHtmlBuilderFragment,
  readHtmlBuilderFragment,
  writeHtmlBuilderFragment,
} from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import { prepareHtmlForRender } from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/prepare";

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
});
