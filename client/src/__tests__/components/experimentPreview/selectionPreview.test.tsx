import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  previewMocks,
  registerExperimentPreviewLifecycle,
  requestBodyFromLastPreviewPost,
} from "./testHarness";
import ExperimentPreview from "../../../pages/ExperimentBuilder/components/ExperimentPreview";
import { ExperimentMediaCatalogContext } from "../../../pages/ExperimentBuilder/contexts/ExperimentMediaCatalogContext";
import { MediaReferenceError } from "../../../pages/ExperimentBuilder/utils/codegen/mediaFields";

describe("ExperimentPreview selected item previews", () => {
  registerExperimentPreviewLifecycle();

  it("waits for the active experiment's catalog and reports a missing image before posting", async () => {
    previewMocks.devMode = { isDevMode: false, isSaveMode: false, code: "" };
    previewMocks.trialsContext.selectedTrial = { id: 3, name: "Picture Trial" };
    const files = [{ name: "good.png", url: "img/good.png", type: "img" }];
    const loadFiles = vi.fn(async () => files);
    const error = new MediaReferenceError("bad.png", "missing", {
      trial: "Picture Trial",
      field: "stimulus",
      row: 2,
      column: "photo",
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    previewMocks.generateSingleTrialCode.mockRejectedValueOnce(error);

    render(
      <ExperimentMediaCatalogContext.Provider value={loadFiles}>
        <ExperimentPreview autoStart />
      </ExperimentMediaCatalogContext.Provider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(error.message);
    expect(previewMocks.generateSingleTrialCode).toHaveBeenCalledWith(
      previewMocks.trialsContext.selectedTrial,
      files,
      "test-exp-123",
      previewMocks.getTrial,
      previewMocks.getLoopTimeline,
      previewMocks.getLoop,
      { validateMedia: true },
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("wraps a selected trial preview with participant bootstrap code", async () => {
    previewMocks.devMode = { isDevMode: false, isSaveMode: true, code: "" };
    previewMocks.trialsContext.selectedTrial = {
      id: 3,
      name: "Choice Trial",
      plugin: "plugin-html-button-response",
    };

    render(<ExperimentPreview autoStart />);

    await waitFor(() => {
      expect(previewMocks.generateSingleTrialCode).toHaveBeenCalledWith(
        previewMocks.trialsContext.selectedTrial,
        [],
        "test-exp-123",
        previewMocks.getTrial,
        previewMocks.getLoopTimeline,
        previewMocks.getLoop,
        { validateMedia: false },
      );
    });

    const body = requestBodyFromLastPreviewPost();
    expect(body.generatedCode).toContain('"Choice Trial_result_"');
    expect(body.generatedCode).toContain(
      "window.JSPSYCH_FILE_UPLOAD_ENDPOINT = '/api/participant-files/test-exp-123';",
    );
    expect(body.generatedCode).toContain(
      "const localOutbox = _createLocalOutbox",
    );
    expect(body.generatedCode).toContain(
      "sessionStorage.setItem(_previewSessionKey",
    );
    expect(body.generatedCode).toContain(
      "localStorage.setItem(_previewSessionKey",
    );
    expect(body.generatedCode).toContain(
      "storedSessionId || _newPreviewSessionId()",
    );
    expect(body.generatedCode).toContain(
      "'/api/session-results/' + \"test-exp-123\"",
    );
    expect(body.generatedCode).toContain("localOutbox.enqueue(data)");
    expect(body.generatedCode).toContain("void localOutbox.flush().catch");
    expect(body.generatedCode).toContain("expectedEventCount: stats.total");
    expect(body.generatedCode).toContain(
      "body.storedEventCount !== stats.total",
    );
    expect(body.generatedCode).toContain(
      "const finishCompleted = await completePreviewSession()",
    );
    expect(body.generatedCode).toContain(
      "setTimeout(attemptPreviewCompletion, retryAfter)",
    );
    expect(body.generatedCode).toContain("const singleTrial = {};");
    expect(body.generatedCode).toContain(
      'RESUME_TRIAL_KEY = "expbuilder:preview:test-exp-123:Choice Trial:resume-trial"',
    );
    expect(body.generatedCode).toContain(
      "window.ExpBuilderNavigation.attachPreview(jsPsych, timeline)",
    );
    expect(body.generatedCode).toContain("jsPsych.run(timeline);");
  });

  it("generates selected loop previews with loop timeline helpers", async () => {
    previewMocks.devMode = { isDevMode: false, isSaveMode: false, code: "" };
    previewMocks.trialsContext.selectedLoop = {
      id: "loop-1",
      name: "Practice Loop",
    };

    render(
      <ExperimentPreview
        autoStart
        uploadedFiles={[
          { name: "tone.mp3", url: "uploads/aud/tone.mp3", type: "aud" },
        ]}
      />,
    );

    await waitFor(() => {
      expect(previewMocks.generateSingleLoopCode).toHaveBeenCalledWith(
        previewMocks.trialsContext.selectedLoop,
        "test-exp-123",
        [{ name: "tone.mp3", url: "uploads/aud/tone.mp3", type: "aud" }],
        previewMocks.getTrial,
        previewMocks.getLoopTimeline,
        previewMocks.getLoop,
        { validateMedia: false },
      );
    });

    const body = requestBodyFromLastPreviewPost();
    expect(body.generatedCode).toContain('"Practice Loop_result_"');
    expect(body.generatedCode).toContain("const singleLoop = {};");
    expect(body.generatedCode).toContain("window.ExpBuilderBranching = {");
    expect(body.generatedCode).toContain(
      "window.ExpBuilderNavigation = Object.freeze",
    );
  });

  it("uses an empty experiment id for a trial without a route id", async () => {
    previewMocks.devMode = { isDevMode: false, isSaveMode: false, code: "" };
    previewMocks.experimentID = undefined;
    previewMocks.trialsContext.selectedTrial = {
      id: 7,
      name: "Route-less Trial",
      plugin: "plugin-html-keyboard-response",
    };

    render(<ExperimentPreview autoStart />);

    await waitFor(() => {
      expect(previewMocks.generateSingleTrialCode).toHaveBeenCalledWith(
        previewMocks.trialsContext.selectedTrial,
        [],
        "",
        previewMocks.getTrial,
        previewMocks.getLoopTimeline,
        previewMocks.getLoop,
        { validateMedia: false },
      );
    });
  });

  it("uses an empty experiment id for a loop without a route id", async () => {
    previewMocks.devMode = { isDevMode: false, isSaveMode: false, code: "" };
    previewMocks.experimentID = undefined;
    previewMocks.trialsContext.selectedLoop = {
      id: "loop-no-route",
      name: "Route-less Loop",
    };

    render(<ExperimentPreview autoStart />);

    await waitFor(() => {
      expect(previewMocks.generateSingleLoopCode).toHaveBeenCalledWith(
        previewMocks.trialsContext.selectedLoop,
        "",
        [],
        previewMocks.getTrial,
        previewMocks.getLoopTimeline,
        previewMocks.getLoop,
        { validateMedia: false },
      );
    });
  });
});
