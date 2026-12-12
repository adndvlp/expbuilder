import { Loop, Trial } from "../components/ConfigurationPanel/types";
import type { TimelineItem } from "../contexts/TrialsContext";
import type { ExperimentGraphSnapshot } from "../modules/experiment-graph/types";
import { getMergePointIds, isMergePoint } from "./branchGraphUtils";
import { generateLoopCode } from "./codegen/generateLoopCode";
import { generateTrialCode } from "./codegen/generateTrialCode";
import { MediaReferenceError } from "./codegen/mediaFields";
import { ResponseFieldError } from "./htmlBuilderFragment/responseFields";
import { getApiBaseUrl } from "../../../lib/apiBaseUrl";
import {
  GetLoopFn,
  GetLoopTimelineFn,
  GetTrialFn,
  TrialCodegenOptions,
  UploadedFile,
} from "./codegen/types";

export {
  getPluginDefaultValue,
  resolveColumnValue,
} from "./codegen/columnValues";
export type { UploadedFile } from "./codegen/types";

export type TimelineCodegenOptions = TrialCodegenOptions & {
  throwOnError?: boolean;
  graph?: ExperimentGraphSnapshot;
};

export async function generateAllCodes(
  experimentID: string,
  uploadedFiles: UploadedFile[] = [],
  getTrial: GetTrialFn,
  getLoopTimeline: GetLoopTimelineFn,
  getLoop: GetLoopFn,
  options: TimelineCodegenOptions = {},
): Promise<string[]> {
  try {
    const fetchImpl = options.fetchImpl ?? fetch;
    const apiBaseUrl =
      options.apiBaseUrl ?? getApiBaseUrl() ?? "";
    let timeline: TimelineItem[] = options.graph?.root.items || [];
    if (!options.graph) {
      const response = await fetchImpl(
        `${apiBaseUrl}/api/trials-metadata/${experimentID}`,
      );
      if (!response.ok) {
        throw new Error("Failed to fetch timeline metadata");
      }
      const data = await response.json();
      timeline = data.timeline || [];
    }
    const topLevelMergePointIds = getMergePointIds(timeline);

    const codes: string[] = [];

    for (const item of timeline) {
      if (item.type === "trial") {
        // It's a trial
        const result = await generateTrialCode(
          item as unknown as Trial,
          uploadedFiles,
          experimentID,
          getTrial,
          false,
          undefined,
          isMergePoint(topLevelMergePointIds, item.id),
          options,
        );
        if (result.code) codes.push(result.code);
      } else if (item.type === "loop") {
        // It's a loop
        const code = await generateLoopCode(
          item as unknown as Loop,
          experimentID,
          uploadedFiles,
          getTrial,
          getLoopTimeline,
          getLoop,
          options,
        );
        if (code) codes.push(code);
      }
    }

    return codes;
  } catch (error) {
    if (options.throwOnError || error instanceof MediaReferenceError || error instanceof ResponseFieldError) throw error;
    console.error("Error generating codes:", error);
    return [];
  }
}

export async function generateSingleTrialCode(
  trial: Trial,
  uploadedFiles: UploadedFile[],
  experimentID: string,
  getTrial: GetTrialFn,
  getLoopTimeline?: GetLoopTimelineFn,
  getLoop?: GetLoopFn,
  options?: TrialCodegenOptions,
): Promise<string> {
  const fullTrial = await getTrial(trial.id);

  if (!fullTrial) {
    console.error(`Failed to fetch trial ${trial.id}`);
    return "";
  }

  if (fullTrial.parentLoopId && getLoopTimeline && getLoop) {
    const parentLoop = await getLoop(fullTrial.parentLoopId);

    if (parentLoop) {
      return generateLoopCode(
        parentLoop,
        experimentID,
        uploadedFiles,
        getTrial,
        getLoopTimeline,
        getLoop,
        options,
      );
    }
  }

  const result = await generateTrialCode(
    fullTrial,
    uploadedFiles,
    experimentID,
    getTrial,
    false,
    undefined,
    false,
    options,
  );
  return result.code;
}

export async function generateSingleLoopCode(
  loop: Loop,
  experimentID: string,
  uploadedFiles: UploadedFile[],
  getTrial: GetTrialFn,
  getLoopTimeline: GetLoopTimelineFn,
  getLoop: GetLoopFn,
  options?: TrialCodegenOptions,
): Promise<string> {
  return generateLoopCode(
    loop,
    experimentID,
    uploadedFiles,
    getTrial,
    getLoopTimeline,
    getLoop,
    options,
  );
}
