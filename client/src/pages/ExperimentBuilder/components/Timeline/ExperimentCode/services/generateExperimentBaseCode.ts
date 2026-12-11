import type { ExperimentAppearance } from "../../../../appearance";
import { loadExperimentGraph } from "../../../../modules/experiment-graph/api";
import { generateExecutionAddressManifestCode } from "../../../../modules/experiment-runtime/executionAddressManifest";
import { generateImageCatalogCode } from "../../../../utils/codegen/imageCatalog";
import type {
  GetLoopFn,
  GetLoopTimelineFn,
  GetTrialFn,
  UploadedFile,
} from "../../../../utils/codegen/types";

export type ExperimentBaseCodeOptions = {
  experimentID: string;
  uploadedFiles?: UploadedFile[];
  validateMedia?: boolean;
  getTrial: GetTrialFn;
  getLoopTimeline: GetLoopTimelineFn;
  getLoop: GetLoopFn;
  appearance?: ExperimentAppearance;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
};

export async function generateExperimentBaseCode({
  experimentID,
  uploadedFiles = [],
  validateMedia,
  getTrial,
  getLoopTimeline,
  getLoop,
  appearance,
  apiBaseUrl,
  fetchImpl,
}: ExperimentBaseCodeOptions) {
  const graph = await loadExperimentGraph(experimentID, {
    apiBaseUrl,
    fetchImpl,
  });
  const { generateAllCodes } = await import(
    "../../../../utils/generateTrialLoopCodes"
  );
  const codes = await generateAllCodes(
    experimentID,
    uploadedFiles,
    getTrial,
    getLoopTimeline,
    getLoop,
    { apiBaseUrl, fetchImpl, graph, throwOnError: true, validateMedia },
  );
  return [
    generateExecutionAddressManifestCode(graph),
    renderExperimentBaseCode(codes, uploadedFiles, appearance),
  ].join("\n");
}

export function renderExperimentBaseCode(
  codes: string[],
  uploadedFiles: UploadedFile[] = [],
  appearance?: ExperimentAppearance,
) {
  const fullScreen = appearance?.fullScreen ?? true;
  const getMediaUrls = (type: "img" | "aud" | "vid") =>
    uploadedFiles.flatMap((file) =>
      file?.type === type && file.url ? [file.url] : [],
    );
  const images = getMediaUrls("img");
  const audio = getMediaUrls("aud");
  const video = getMediaUrls("vid");
  const hasMedia = images.length > 0 || audio.length > 0 || video.length > 0;

  return `const timeline = [];
${generateImageCatalogCode(uploadedFiles)}
${
  hasMedia
    ? `
    const globalPreload = {
      type: jsPsychPreload,
      images: ${JSON.stringify(images)},
      audio: ${JSON.stringify(audio)},
      video: ${JSON.stringify(video)}
    };
    timeline.push(globalPreload);`
    : ""
}
${
  fullScreen
    ? `
    timeline.push({
      type: jsPsychFullscreen,
      fullscreen_mode: true,
      conditional_function: function() { return !document.fullscreenElement; }
    });`
    : ""
}

${codes.join("\n\n")}

    window.ExpBuilderNavigation?.attach(jsPsych, timeline);
    jsPsych.run(timeline);
`;
}
