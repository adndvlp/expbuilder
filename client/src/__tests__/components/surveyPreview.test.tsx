import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { Model } from "survey-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SurveyPreview from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Preview";

vi.unmock("react-router");

describe("SurveyPreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders an empty placeholder for missing survey JSON", () => {
    render(<SurveyPreview surveyJson={{}} />);

    expect(screen.getByText("Preview Area")).toBeInTheDocument();
    expect(
      screen.getByText("Your survey will appear here as you build it"),
    ).toBeInTheDocument();
    expect(Model).not.toHaveBeenCalled();
  });

  it("resolves uploaded survey images against the experiment in live preview", () => {
    const elements = [
      {
        type: "image",
        name: "legacy",
        imageLink: "http://localhost:3299/img/cover.png",
      },
      {
        type: "imagepicker",
        name: "pick",
        choices: [
          { value: "one", imageLink: "img/one%20photo.png" },
          { value: "blank", imageLink: "" },
        ],
      },
    ];
    render(
      <MemoryRouter initialEntries={["/exp-id"]}>
        <Routes>
          <Route
            path="/:id"
            element={<SurveyPreview surveyJson={{ pages: [{ elements }] }} />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(Model).toHaveBeenCalledWith({
      pages: [
        {
          elements: [
            {
              ...elements[0],
              imageLink: "http://localhost:3000/exp-id/img/cover.png",
            },
            {
              ...elements[1],
              choices: [
                {
                  value: "one",
                  imageLink: "http://localhost:3000/exp-id/img/one%20photo.png",
                },
                { value: "blank", imageLink: "" },
              ],
            },
          ],
        },
      ],
    });
  });

  it("sanitizes rating and choice fields before creating the Survey model", async () => {
    const model = { instance: null as any, applyTheme: vi.fn() };
    vi.mocked(Model).mockImplementation(function (this: any) {
      this.mode = "edit";
      this.applyTheme = model.applyTheme;
      model.instance = this;
    } as any);
    const surveyJson = {
      title: "Survey",
      elements: [
        {
          type: "rating",
          name: "rating_null",
          rateValues: null,
        },
        {
          type: "rating",
          name: "rating_custom",
          rateMin: 1,
          rateMax: 7,
          rateValues: [
            null,
            { value: "A" },
            { text: "B" },
            {},
            { value: "", text: "" },
          ],
        },
        {
          type: "rating",
          name: "rating_bad_values",
          rateValues: "bad",
        },
        {
          type: "rating",
          name: "rating_empty_with_bounds",
          rateValues: [],
          rateMin: 2,
          rateMax: 4,
        },
        {
          type: "radiogroup",
          name: "radio",
          choices: [
            "yes",
            { value: "no" },
            { text: "maybe", imageLink: "maybe.png" },
            {},
          ],
        },
        {
          type: "dropdown",
          name: "null_choices",
          choices: null,
        },
        {
          type: "checkbox",
          name: "bad_choices",
          choices: "not-array",
        },
      ],
    };

    render(<SurveyPreview surveyJson={surveyJson} />);

    await waitFor(() => {
      expect(Model).toHaveBeenCalled();
    });

    expect(vi.mocked(Model).mock.calls[0][0]).toEqual({
      title: "Survey",
      elements: [
        {
          type: "rating",
          name: "rating_null",
          rateValues: [],
          rateMin: 1,
          rateMax: 5,
        },
        {
          type: "rating",
          name: "rating_custom",
          rateValues: [
            { value: "A", text: "A" },
            { value: "B", text: "B" },
          ],
        },
        {
          type: "rating",
          name: "rating_bad_values",
          rateValues: [],
          rateMin: 1,
          rateMax: 5,
        },
        {
          type: "rating",
          name: "rating_empty_with_bounds",
          rateValues: [],
          rateMin: 2,
          rateMax: 4,
        },
        {
          type: "radiogroup",
          name: "radio",
          choices: [
            { value: "yes", text: "yes" },
            { value: "no", text: "no" },
            { value: "maybe", text: "maybe", imageLink: "maybe.png" },
            { value: "", text: "" },
          ],
        },
        {
          type: "dropdown",
          name: "null_choices",
          choices: [],
        },
        {
          type: "checkbox",
          name: "bad_choices",
          choices: [],
        },
      ],
    });
    expect(model.instance.mode).toBe("display");
  });

  it("creates a survey model when no elements array is present", async () => {
    vi.mocked(Model).mockImplementation(function (this: any) {
      this.mode = "edit";
      this.applyTheme = vi.fn();
    } as any);

    render(
      <SurveyPreview
        surveyJson={{ title: "Only title" }}
        displayMode={false}
      />,
    );

    await waitFor(() => {
      expect(Model).toHaveBeenCalledWith({ title: "Only title" });
    });
  });

  it("applies the authored theme and updates Content Scale in the live preview", () => {
    const applyTheme = vi.fn();
    vi.mocked(Model).mockImplementation(function (this: Model) {
      this.applyTheme = applyTheme;
      return this;
    });
    const definition = { title: "Survey", widthMode: "static", width: "640px" };
    const themeVariables = { "--sjs-primary-backcolor": "#123456" };
    const surveyJson = { ...definition, themeVariables };
    const { rerender } = render(<SurveyPreview surveyJson={surveyJson} />);
    const theme = {
      themeName: "plain",
      colorPalette: "light",
      isPanelless: false,
    };
    expect(applyTheme).toHaveBeenLastCalledWith({
      ...theme,
      cssVariables: themeVariables,
    });

    rerender(
      <SurveyPreview surveyJson={{ ...surveyJson, contentScale: 85 }} />,
    );
    expect(Model).toHaveBeenLastCalledWith(definition);
    expect(applyTheme).toHaveBeenLastCalledWith({
      ...theme,
      cssVariables: {
        ...themeVariables,
        "--sjs-font-size": "13.6px",
        "--sjs-base-unit": "6.8px",
      },
    });
  });

  it("shows a preview error when survey-core rejects the JSON", async () => {
    vi.mocked(Model).mockImplementation(function () {
      throw new Error("Invalid schema");
    } as any);

    render(
      <SurveyPreview
        surveyJson={{
          title: "Broken",
          elements: [{ type: "unsupported", name: "q1" }],
        }}
      />,
    );

    expect(await screen.findByText(/Preview Error:/)).toBeInTheDocument();
    expect(screen.getByText(/Invalid schema/)).toBeInTheDocument();
  });

  it("shows a generic preview error when survey-core throws a non-error value", async () => {
    vi.mocked(Model).mockImplementation(function () {
      throw "bad schema";
    } as any);

    render(<SurveyPreview surveyJson={{ title: "Broken" }} />);

    expect(await screen.findByText(/Preview Error:/)).toBeInTheDocument();
    expect(screen.getByText(/Invalid survey JSON/)).toBeInTheDocument();
  });
});
