import { render, waitFor } from "@testing-library/react";
import { Survey } from "survey-react-ui";
import { afterEach, expect, it, vi } from "vitest";
import { DESIGN_SIZE } from "../../../../../shared/dynamic-layout/scene";
import RuntimeCopyNode from "../../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/runtimeCopy/RuntimeCopyNode";
import { getHtmlSceneNodes } from "../../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/sceneModel";
import { component } from "./testHarness";

vi.unmock("survey-core");
vi.mock("survey-react-ui", () => ({ Survey: vi.fn(() => null) }));

afterEach(() => vi.unstubAllGlobals());

it("resizes the canvas survey in place and restores the authored width mode in Auto", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const defaultConfig = {
    min_width: { source: "typed", value: "620px" },
    survey_json: {
      source: "typed",
      value: {
        widthMode: "static",
        elements: [{ type: "text", name: "answer" }],
      },
    },
  };
  const makeNode = (survey_width: number | null, survey_height: number) =>
    getHtmlSceneNodes(
      [
        component("SurveyComponent", {
          ...defaultConfig,
          survey_width: { source: "typed", value: survey_width },
          survey_height: { source: "typed", value: survey_height },
        }),
      ],
      DESIGN_SIZE,
      {},
    )[0];
  const props = {
    uploadedFiles: [],
    isSelected: true,
    isDomActive: true,
    isTextEditing: false,
    onMeasure: vi.fn(),
  };

  const { container, rerender } = render(
    <RuntimeCopyNode {...props} node={makeNode(760, 520)} />,
  );
  await waitFor(() => expect(Survey).toHaveBeenCalled());
  const model = vi.mocked(Survey).mock.lastCall![0].model!;
  model.setValue("answer", "Keep this answer");
  expect(model.widthMode).toBe("responsive");

  const box = container.querySelector<HTMLElement>(
    "#jspsych-survey-surveyjs-container",
  )!;
  const host = box.querySelector<HTMLElement>(".jspsych-survey-container")!;
  expect(box.style.width).toBe("760px");
  expect(box.style.height).toBe("520px");
  expect(box.style.overflowY).toBe("auto");
  expect(host.style.minWidth).toBe("0px");

  rerender(<RuntimeCopyNode {...props} node={makeNode(null, 440)} />);

  expect(container.querySelector("#jspsych-survey-surveyjs-container")).toBe(
    box,
  );
  expect(vi.mocked(Survey).mock.lastCall![0].model).toBe(model);
  expect(box.style.width).toBe("");
  expect(box.style.height).toBe("440px");
  expect(host.style.minWidth).toBe("620px");
  expect(model.widthMode).toBe("static");
  expect(model.getValue("answer")).toBe("Keep this answer");
});
