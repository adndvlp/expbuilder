import { useContext, useEffect, useState, useRef } from "react";
import type { PreviewViewport } from "./ConfigurationPanel/TrialsConfiguration/TrialDesigner/types";
import useExperimentAppearance from "../hooks/useExperimentAppearance";
import useUrl from "../hooks/useUrl";
import useTrials from "../hooks/useTrials";
import { useExperimentID } from "../hooks/useExperimentID";
import {
  generateSingleTrialCode,
  generateSingleLoopCode,
} from "../utils/generateTrialLoopCodes";
import useDevMode from "../hooks/useDevMode";
import { useExperimentCode } from "./Timeline/ExperimentCode/useExperimentCode";
import { buildSelectedPreviewCode } from "./experiment-preview/selectedPreviewPersistence";
import { getApiBaseUrl } from "../../../lib/apiBaseUrl";
import { ExperimentMediaCatalogContext } from "../contexts/ExperimentMediaCatalogContext";
import { MediaReferenceError } from "../utils/codegen/mediaFields";
import { ResponseFieldError } from "../utils/htmlBuilderFragment/responseFields";
const API_URL = getApiBaseUrl();

type UploadedFile = { name: string; url: string; type: string };

type Props = {
  uploadedFiles?: UploadedFile[];
  previewViewport?: PreviewViewport;
  autoStart?: boolean;
};

const EMPTY_UPLOADED_FILES: UploadedFile[] = [];

function ExperimentPreview({
  uploadedFiles = EMPTY_UPLOADED_FILES,
  previewViewport,
  autoStart = false,
}: Props) {
  const { appearance } = useExperimentAppearance();
  const { generateLocalExperiment } = useExperimentCode(uploadedFiles);
  const { trialUrl } = useUrl();
  const [started, setStarted] = useState(autoStart);
  const [key, setKey] = useState(autoStart ? 1 : 0);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const loadUploadedFiles = useContext(ExperimentMediaCatalogContext);

  const { isDevMode, isSaveMode, code } = useDevMode();

  const experimentID = useExperimentID();
  const { selectedTrial, selectedLoop, getTrial, getLoopTimeline, getLoop } =
    useTrials();

  const previewGeneratorsRef = useRef({
    generateLocalExperiment,
    getTrial,
    getLoopTimeline,
    getLoop,
  });

  useEffect(() => {
    previewGeneratorsRef.current = {
      generateLocalExperiment,
      getTrial,
      getLoopTimeline,
      getLoop,
    };
  }, [generateLocalExperiment, getLoop, getLoopTimeline, getTrial]);

  // Scale iframe to fit container while keeping internal vw/vh correct
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    if (!previewViewport) {
      setScale(1);
      return;
    }
    const el = wrapperRef.current;
    if (!el) return;
    const update = () => {
      const scaleX = el.clientWidth / previewViewport.width;
      const scaleY = el.clientHeight / previewViewport.height;
      setScale(Math.min(scaleX, scaleY, 1));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [previewViewport?.width, previewViewport?.height, started]);

  const handleStart = () => {
    setMediaError(null);
    setStarted(true);
    setKey((prev) => prev + 1);
  };

  const handleStop = () => {
    setStarted(false);
  };

  // trials preview - generate code dynamically
  useEffect(() => {
    if (!started) return;

    const abortController = new AbortController();
    let active = true;
    let generatedPreviewCode: string;

    const generateAndSendCode = async () => {
      const generators = previewGeneratorsRef.current;

      if (isDevMode || (!selectedTrial && !selectedLoop)) {
        generatedPreviewCode = await generators.generateLocalExperiment();
      } else {
        /* v8 ignore start -- the outer branch already routes empty selection to full local preview. */
        if (!selectedTrial && !selectedLoop) return;
        /* v8 ignore stop */

        const files = loadUploadedFiles
          ? await loadUploadedFiles()
          : uploadedFiles;
        const codegenOptions = { validateMedia: Boolean(loadUploadedFiles) };
        const generatedCode = selectedTrial
          ? await generateSingleTrialCode(
              selectedTrial,
              files,
              experimentID || "",
              generators.getTrial,
              generators.getLoopTimeline,
              generators.getLoop,
              codegenOptions,
            )
          : await generateSingleLoopCode(
              selectedLoop!,
              experimentID || "",
              files,
              generators.getTrial,
              generators.getLoopTimeline,
              generators.getLoop,
              codegenOptions,
            );

        if (!generatedCode) {
          if (autoStart) setPreviewFailed(true);
          return;
        }

        const selectionName =
          selectedTrial?.name || selectedLoop?.name || "preview";
        generatedPreviewCode = buildSelectedPreviewCode({
          experimentID: experimentID || "",
          isSaveMode,
          selectionName,
          generatedCode,
          uploadedFiles: files,
        });
      }

      if (!active) return;

      const response = await fetch(
        `${API_URL}/api/trials-preview/${experimentID}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            generatedCode: generatedPreviewCode,
          }),
          credentials: "include",
          mode: "cors",
          signal: abortController.signal,
        },
      );
      if (response?.ok === false)
        throw new Error("Could not build the preview");

      if (active) {
        setPreviewFailed(false);
        setMediaError(null);
        setKey((prev) => prev + 1);
      }
    };

    void generateAndSendCode().catch((error: unknown) => {
      if (!active || (error instanceof Error && error.name === "AbortError")) {
        return;
      }
      console.error("Error generating experiment preview:", error);
      setPreviewFailed(true);
      setMediaError(
        error instanceof MediaReferenceError || error instanceof ResponseFieldError
          ? error.message : null,
      );
    });

    return () => {
      active = false;
      abortController.abort();
    };
  }, [
    started,
    autoStart,
    code,
    isDevMode,
    isSaveMode,
    selectedTrial,
    selectedLoop,
    experimentID,
    appearance,
    uploadedFiles,
    loadUploadedFiles,
  ]);

  // Crear URL con parámetros únicos para evitar caché

  return (
    <div
      style={
        autoStart
          ? { display: "flex", flexDirection: "column", height: "100%" }
          : undefined
      }
    >
      {!started && (
        <div>
          <button
            style={{ width: "100%", borderRadius: "5px" }}
            onClick={handleStart}
          >
            Run Demo
          </button>
        </div>
      )}

      {started && (
        <div
          style={{ display: "flex", flexDirection: "column", height: "100%" }}
        >
          {!autoStart && (
            <button
              style={{ width: "100%", borderRadius: "5px" }}
              onClick={handleStop}
            >
              Stop Demo
            </button>
          )}
          <div
            ref={wrapperRef}
            style={{
              display: "flex",
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              background: "var(--neutral-light, #e5e7eb)",
            }}
          >
            {mediaError ? (
              <div role="alert">{mediaError}</div>
            ) : autoStart && key === 1 ? (
              previewFailed ? (
                <div role="alert">
                  Could not build the preview. Stop Demo and try again.
                </div>
              ) : (
                <div role="status">Preparing preview…</div>
              )
            ) : (
              <iframe
                key={key}
                src={trialUrl}
                title="Experiment Preview"
                style={{
                  border: "none",
                  width: previewViewport
                    ? `${previewViewport.width}px`
                    : "100%",
                  height: previewViewport
                    ? `${previewViewport.height}px`
                    : "60vh",
                  flexShrink: 0,
                  transform: `scale(${scale})`,
                  transformOrigin: "center center",
                  boxShadow: "0 4px 24px rgba(0,0,0,0.18)",
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default ExperimentPreview;
