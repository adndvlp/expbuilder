import { describe, expect, it } from "vitest";
import {
  checkInsertConflicts,
  prepareCodeInput,
} from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/GrapesEditors/GrapesHtmlEditor/codeInput";

describe("GrapesJS code input", () => {
  it("extracts embedded CSS in order and retains its media condition", () => {
    expect(
      prepareCodeInput({
        html: '<style>.one {color:red}</style><p class="one">Hello</p><style media="(min-width: 600px)">.one {color:blue}</style>',
        css: ".one {color:green}",
      }),
    ).toEqual({
      html: '<p class="one">Hello</p>',
      css: ".one {color:red}\n@media (min-width: 600px) {\n.one {color:blue}\n}\n.one {color:green}",
    });
  });

  it("diagnoses full-page input and HTML syntax errors", () => {
    expect(() =>
      prepareCodeInput({ html: "<!DOCTYPE html><html></html>", css: "" }),
    ).toThrow(/paste a fragment/);
    expect(() => prepareCodeInput({ html: "<p>\u0000</p>", css: "" })).toThrow(
      /HTML \(line 1/,
    );
  });

  it("rejects duplicate IDs at insertion and considers pseudo-states and media rules", () => {
    const existing =
      '<section id="old" class="existing"><img alt="Existing"></section>';
    expect(() =>
      checkInsertConflicts(existing, { html: '<p id="old">New</p>', css: "" }),
    ).toThrow(/duplicate ID "old"/);
    expect(() =>
      checkInsertConflicts(existing, {
        html: "<p>New</p>",
        css: "@media (min-width: 900px) { .existing img:hover { opacity:.5 } }",
      }),
    ).toThrow(/may affect the existing design/);
    expect(() =>
      checkInsertConflicts(existing, {
        html: '<p class="new">New</p>',
        css: ":root > .new:hover { opacity:.5 }",
      }),
    ).not.toThrow();
  });
});
