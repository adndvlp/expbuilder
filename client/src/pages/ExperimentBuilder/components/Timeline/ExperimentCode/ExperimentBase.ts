import { UploadedFile } from "./useExperimentCode";
import { ExperimentAppearance } from "../../../appearance";
import type {
  GetLoopFn,
  GetLoopTimelineFn,
  GetTrialFn,
} from "../../../utils/codegen/types";
import { getApiBaseUrl } from "../../../../../lib/apiBaseUrl";
import {
  generateExperimentBaseCode,
  renderExperimentBaseCode,
} from "./services/generateExperimentBaseCode";
import { MediaReferenceError } from "../../../utils/codegen/mediaFields";
import { ResponseFieldError } from "../../../utils/htmlBuilderFragment/responseFields";

const API_URL = getApiBaseUrl();

type Props = {
  experimentID: string | undefined;
  uploadedFiles: UploadedFile[];
  loadUploadedFiles?: () => Promise<UploadedFile[]>;
  getTrial: GetTrialFn;
  getLoopTimeline: GetLoopTimelineFn;
  getLoop: GetLoopFn;
  appearance?: ExperimentAppearance;
};

export default function ExperimentBase({
  experimentID,
  uploadedFiles,
  loadUploadedFiles,
  getTrial,
  getLoopTimeline,
  getLoop,
  appearance,
}: Props) {
  const generatedBaseCode = async () => {
    const files = loadUploadedFiles ? await loadUploadedFiles() : uploadedFiles;
    try {
      return await generateExperimentBaseCode({
        experimentID: experimentID || "",
        uploadedFiles: files,
        validateMedia: Boolean(loadUploadedFiles),
        getTrial,
        getLoopTimeline,
        getLoop,
        appearance,
        apiBaseUrl: API_URL,
      });
    } catch (error) {
      if (error instanceof MediaReferenceError || error instanceof ResponseFieldError) throw error;
      console.error("Error generating codes:", error);
      return renderExperimentBaseCode([], files, appearance);
    }
  };
  return { generatedBaseCode };
}
