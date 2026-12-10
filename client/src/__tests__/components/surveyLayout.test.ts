import { describe, expect, it } from "vitest";
import {
  DEFAULT_SURVEY_MIN_WIDTH,
  resolveSurveyContentScale,
  resolveSurveyLayout,
  resolveSurveyThemeVariables,
} from "../../../../shared/dynamic-layout/survey";
import surveyMetadata from "../../../../server/components-metadata/survey-component.json";
import {
  ensureSurveySizingStyles,
  SURVEY_HEIGHT_ATTRIBUTE,
  SURVEY_HEIGHT_FIXED,
} from "../../../../shared/dynamic-layout/surveyPresentation";

describe("Survey sizing stylesheet", () => {
  it("installs a single identifiable static stylesheet per document", () => {
    ensureSurveySizingStyles(document);
    ensureSurveySizingStyles(document);
    const styles = document.head.querySelectorAll(
      "#expbuilder-survey-sizing-styles",
    );
    expect(styles).toHaveLength(1);
    const text = styles[0].textContent ?? "";
    expect(text).toContain(
      `${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"`,
    );
    expect(text).toContain("min-height: 100%");
    expect(text).toContain("margin-block-start: auto");
    // Sin !important y sin interpolación de datos de usuario.
    expect(text).not.toContain("!important");
    expect(text).not.toContain("${");
  });
});

describe("Survey layout", () => {
  it("uses natural sizing and the metadata minimum width for a new survey", () => {
    expect(surveyMetadata.parameters.min_width.default).toBe(
      DEFAULT_SURVEY_MIN_WIDTH,
    );
    expect(resolveSurveyLayout()).toEqual({
      width: null,
      height: null,
      containerStyle: {
        width: "",
        height: "",
        maxHeight: "90cqh",
        boxSizing: "",
        overflowX: "hidden",
        overflowY: "auto",
      },
      hostStyle: {
        width: "",
        height: "",
        minWidth: "min(100cqw, 800px)",
        minHeight: "",
        boxSizing: "",
        overflowX: "auto",
        overflowY: "auto",
      },
    });
  });

  it.each(["620px", "min(100vw, 800px)", "50cqw"])(
    "recovers the historical minimum width %s in Auto",
    (min_width) => {
      const config = Object.freeze({ min_width });
      expect(
        resolveSurveyLayout({ ...config, survey_width: 760 }).hostStyle
          .minWidth,
      ).toBe("0px");
      expect(resolveSurveyLayout(config).hostStyle.minWidth).toBe(min_width);
      expect(
        resolveSurveyLayout({ ...config, survey_height: 520 }).hostStyle
          .minWidth,
      ).toBe(min_width);
    },
  );

  it("rounds resolved numeric strings and sets an explicit scrollable box", () => {
    expect(
      resolveSurveyLayout({ survey_width: " 760.4 ", survey_height: 519.8 }),
    ).toEqual({
      width: 760,
      height: 520,
      containerStyle: {
        width: "760px",
        height: "520px",
        maxHeight: "",
        boxSizing: "border-box",
        overflowX: "auto",
        overflowY: "auto",
      },
      hostStyle: {
        width: "100%",
        height: "100%",
        minWidth: "0px",
        minHeight: "0px",
        boxSizing: "border-box",
        overflowX: "visible",
        overflowY: "visible",
      },
    });
  });

  it("keeps each axis independent and clears styles when returning to Auto", () => {
    const explicit = resolveSurveyLayout({
      survey_width: 760,
      survey_height: 520,
    });
    const widthOnly = resolveSurveyLayout({ survey_width: 760 });
    expect(widthOnly.containerStyle).toMatchObject({
      height: "",
      maxHeight: "90cqh",
    });

    const heightOnly = resolveSurveyLayout({ survey_height: 520 });
    expect(heightOnly.containerStyle).toMatchObject({
      width: "",
      height: "520px",
      overflowX: "auto",
    });
    expect(heightOnly.hostStyle).toMatchObject({
      width: "",
      height: "100%",
      minHeight: "0px",
      boxSizing: "border-box",
      overflowY: "visible",
    });
    // El alto fijo no altera el contrato horizontal histórico del eje libre.
    expect(heightOnly.hostStyle.minWidth).toBe("min(100cqw, 800px)");

    const explicitWidthHost = resolveSurveyLayout({
      survey_width: 760,
    }).hostStyle;
    expect(explicitWidthHost).toMatchObject({
      width: "100%",
      height: "",
      minHeight: "",
      boxSizing: "",
    });

    const container = document.createElement("div");
    Object.assign(container.style, explicit.containerStyle);
    Object.assign(container.style, resolveSurveyLayout().containerStyle);
    expect(container.style.width).toBe("");
    expect(container.style.height).toBe("");
    expect(container.style.maxHeight).toBe("90cqh");
    expect(container.style.overflowX).toBe("hidden");

    const host = document.createElement("div");
    Object.assign(host.style, explicit.hostStyle);
    Object.assign(host.style, resolveSurveyLayout().hostStyle);
    expect(host.style.width).toBe("");
    expect(host.style.height).toBe("");
    expect(host.style.minWidth).toBe("min(100cqw, 800px)");
    expect(host.style.minHeight).toBe("");
    expect(host.style.boxSizing).toBe("");
    expect(host.style.overflowX).toBe("auto");
    expect(host.style.overflowY).toBe("auto");
  });

  it("transmits an explicit height to the host and cleans every property back to Auto", () => {
    const explicit = resolveSurveyLayout({
      survey_width: 760,
      survey_height: 520,
    });
    expect(explicit.hostStyle.height).toBe("100%");
    expect(explicit.hostStyle.minHeight).toBe("0px");
    expect(explicit.hostStyle.boxSizing).toBe("border-box");

    const auto = resolveSurveyLayout();
    expect(auto.hostStyle.height).toBe("");
    expect(auto.hostStyle.minHeight).toBe("");
    expect(auto.hostStyle.boxSizing).toBe("");

    // Limpieza real de estilos en línea al volver a Auto.
    const host = document.createElement("div");
    Object.assign(host.style, explicit.hostStyle);
    Object.assign(host.style, auto.hostStyle);
    expect(host.style.height).toBe("");
    expect(host.style.minHeight).toBe("");
    expect(host.style.boxSizing).toBe("");
  });

  it("keeps width behavior intact when only the height is explicit", () => {
    const layout = resolveSurveyLayout({
      survey_height: 900,
      min_width: "620px",
    });
    expect(layout).toMatchObject({ width: null, height: 900 });
    expect(layout.hostStyle).toEqual({
      width: "",
      height: "100%",
      minWidth: "620px",
      minHeight: "0px",
      boxSizing: "border-box",
      overflowX: "visible",
      overflowY: "visible",
    });
  });

  it("clamps positive sizes to the scene on the corresponding axis", () => {
    expect(
      resolveSurveyLayout({ survey_width: 1, survey_height: "1" }),
    ).toMatchObject({
      width: 280,
      height: 160,
    });
    expect(
      resolveSurveyLayout({ survey_width: 3000, survey_height: "2000" }),
    ).toMatchObject({
      width: 2560,
      height: 1450,
    });
    expect(
      resolveSurveyLayout(
        { survey_width: 900, survey_height: 700 },
        { width: 800, height: 600 },
      ),
    ).toMatchObject({
      width: 800,
      height: 600,
    });
  });

  it.each([
    undefined,
    null,
    "",
    "  ",
    "760px",
    "Auto",
    false,
    0,
    -10,
    NaN,
    Infinity,
  ])("uses Auto for an invalid dimension %s", (value) => {
    expect(
      resolveSurveyLayout({ survey_width: value, survey_height: value }),
    ).toEqual(resolveSurveyLayout());
  });
});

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
