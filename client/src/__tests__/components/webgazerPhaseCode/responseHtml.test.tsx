import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useWebgazerPhaseHarness } from "./testHarness";

it("validates the effective HTML supplied by CSV before generating a camera phase", () => {
  const html = '<label for="visit">Visit</label><input id="visit" type="date" data-expbuilder-response="1" name="visit">';
  const { result } = renderHook(() => useWebgazerPhaseHarness({
    pluginName: "plugin-webgazer-init-camera",
    initialMapping: { message: { source: "csv", value: "message" } },
    initialCsvJson: [{ message: html }, { message: html.replace('name="visit"', 'name=""') }],
  }));
  expect(result.current.phase.mappedJson[0].message).toContain("data-expbuilder-html-scope");
  expect(result.current.phase.htmlError).toMatch(/message \/ row 2.*non-empty response name/);
  expect(result.current.phase.trialCode).toBe("");
});
