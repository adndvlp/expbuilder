import { describe, expect, it } from "vitest";
import {
  resolveSurveyContentScale,
  resolveSurveyThemeVariables,
} from "../../../../shared/dynamic-layout/survey";

describe("Survey theme", () => {
  it.each([undefined, null, "85", NaN, Infinity, 79, 120.5, 121, 85.5])(
    "recovers the default for an invalid Content Scale %s",
    (contentScale) => {
      expect(resolveSurveyContentScale(contentScale)).toBe(100);
      expect(resolveSurveyThemeVariables({ contentScale })).toEqual({});
    },
  );

  it.each([
    [80, "12.8px", "6.4px"],
    [85, "13.6px", "6.8px"],
    [110, "17.6px", "8.8px"],
    [120, "19.2px", "9.6px"],
  ])(
    "sets the base font and spacing at %i%%",
    (contentScale, fontSize, baseUnit) => {
      expect(resolveSurveyThemeVariables({ contentScale })).toEqual({
        "--sjs-font-size": fontSize,
        "--sjs-base-unit": baseUnit,
      });
    },
  );

  it("reuses authored CSS lengths and preserves the original theme between scales", () => {
    const themeVariables = Object.freeze({
      "--sjs-font-size": "1.25rem",
      "--sjs-base-unit": "calc(6px + 0.25rem)",
      "--sjs-font-questiontitle-size": "22px",
      "--sjs-primary-backcolor": "#334155",
    });

    expect(
      resolveSurveyThemeVariables({ contentScale: 85, themeVariables }),
    ).toEqual({
      ...themeVariables,
      "--sjs-font-size": "calc(1.25rem * 0.85)",
      "--sjs-base-unit": "calc(calc(6px + 0.25rem) * 0.85)",
    });
    expect(
      resolveSurveyThemeVariables({ contentScale: 110, themeVariables })[
        "--sjs-font-size"
      ],
    ).toBe("calc(1.25rem * 1.1)");
    expect(
      resolveSurveyThemeVariables({ contentScale: 100, themeVariables }),
    ).toEqual(themeVariables);
    expect(
      resolveSurveyThemeVariables({ contentScale: 85 })["--sjs-font-size"],
    ).toBe("13.6px");
  });

  it("uses base defaults for missing values and preserves a zero authored length", () => {
    expect(
      resolveSurveyThemeVariables({
        contentScale: 85,
        themeVariables: { "--sjs-font-size": "  ", "--sjs-base-unit": "0" },
      }),
    ).toEqual({
      "--sjs-font-size": "13.6px",
      "--sjs-base-unit": "calc(0px * 0.85)",
    });
  });
});
