import useLoopCode from "../../components/ConfigurationPanel/TrialsConfiguration/LoopsConfiguration/useLoopCode";
import type { TimelineItem } from "../../components/ConfigurationPanel/TrialsConfiguration/LoopsConfiguration/useLoopCode/types";
import { Loop } from "../../components/ConfigurationPanel/types";
import { getMergePointIds, isMergePoint } from "../branchGraphUtils";
import { generateTrialCode } from "./generateTrialCode";
import { MediaReferenceError } from "./mediaFields";
import { ResponseFieldError } from "../htmlBuilderFragment/responseFields";
import {
  GetLoopFn,
  GetLoopTimelineFn,
  GetTrialFn,
  TrialWithCode,
  TrialCodegenOptions,
  UploadedFile,
} from "./types";

export async function generateLoopCode(
  loop: Loop,
  experimentID: string,
  uploadedFiles: UploadedFile[] = [],
  getTrial: GetTrialFn,
  getLoopTimeline: GetLoopTimelineFn,
  getLoop: GetLoopFn,
  codegenOptions: TrialCodegenOptions = {},
): Promise<string> {
  try {
    // Fetch full loop data (including loopConditions and isConditionalLoop)
    const fullLoop = await getLoop(loop.id);

    if (!fullLoop) {
      console.error(`Failed to fetch loop ${loop.id}`);
      return "";
    }

    // Fetch trials metadata within the loop using getLoopTimeline.
    // Query mode intentionally avoids mutating or activating the Canvas loop cache while
    // ExperimentPreview recursively generates code for selected and nested loops.
    const trialsMetadata = await getLoopTimeline(loop.id, { mode: "query" });
    const loopMergePointIds = getMergePointIds(trialsMetadata);

    // Generate code for each trial/loop in the loop
    const trialsWithCode = (await Promise.all(
      trialsMetadata.map(async (item) => {
        if (item.type === "trial") {
          // Fetch full trial data using getTrial
          const fullTrial = await getTrial(item.id);

          if (!fullTrial) {
            console.error(`Failed to fetch trial ${item.id}`);
            return {
              trialName: item.name,
              pluginName: "",
              timelineProps: "",
              mappedJson: [],
            } as TrialWithCode;
          }

          // Generate trial code with isInLoop = true
          const trialResult = await generateTrialCode(
            fullTrial,
            uploadedFiles,
            experimentID,
            getTrial,
            true, // isInLoop = true
            fullLoop?.csvJson,
            isMergePoint(loopMergePointIds, item.id),
            codegenOptions,
          );

          return {
            id: fullTrial.id,
            trialName: fullTrial.name,
            pluginName: fullTrial.plugin,
            timelineProps: trialResult.code,
            mappedJson: trialResult.mappedJson,
            branches: fullTrial.branches || [],
            branchConditions: fullTrial.branchConditions || [],
            customOnFinish: fullTrial.customOnFinish || "",
          };
        } else if (item.type === "loop") {
          // Fetch full loop data using getLoop
          const fullNestedLoop = await getLoop(item.id);

          if (!fullNestedLoop) {
            console.error(
              `🔁 [GENERATE LOOP] Failed to fetch nested loop ${item.id}`,
            );
            return {
              ...item,
              timelineProps: "",
              isLoop: true,
            };
          }

          const nestedLoopCode = await generateLoopCode(
            fullNestedLoop,
            experimentID,
            uploadedFiles,
            getTrial,
            getLoopTimeline,
            getLoop,
            codegenOptions,
          );

          return {
            ...item,
            timelineProps: nestedLoopCode,
            isLoop: true,
          };
        }
        return item;
      }),
    )) as TrialWithCode[];

    // Combine all mappedJson from trials to create unifiedStimuli
    // Each row in unifiedStimuli should contain ALL properties from ALL trials
    const maxRows = Math.max(
      ...trialsWithCode
        .filter((t) => t.mappedJson && Array.isArray(t.mappedJson))
        .map((t) => t.mappedJson?.length || 0),
      fullLoop.csvJson?.length ?? 0,
    );

    const unifiedStimuli = [];
    for (let i = 0; i < maxRows; i++) {
      const row: Record<string, unknown> = {};

      trialsWithCode.forEach((trial) => {
        if (trial.mappedJson && Array.isArray(trial.mappedJson)) {
          // A trial with fixed data participates in every row of the loop.
          const trialRow =
            trial.mappedJson.length === 1
              ? trial.mappedJson[0]
              : trial.mappedJson[i];
          if (trialRow) Object.assign(row, trialRow);
        }
      });

      unifiedStimuli.push(row);
    }

    // Validar que trialsWithCode no esté vacío
    if (!trialsWithCode || trialsWithCode.length === 0) {
      console.error("ERROR: trialsWithCode is empty or undefined!");
      return "";
    }

    // Generate code using useLoopCode (which is actually just a function, not a React hook)
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const genLoopCode = useLoopCode({
      id: fullLoop.id,
      entryItemId: fullLoop.entryItemId,
      nextItemId: fullLoop.nextItemId,
      customOnTimelineStart: fullLoop.customOnTimelineStart,
      customOnTimelineFinish: fullLoop.customOnTimelineFinish,
      repetitions: fullLoop.repetitions,
      randomize: fullLoop.randomize,
      orders: fullLoop.orders || false,
      stimuliOrders: fullLoop.stimuliOrders || [],
      categories: fullLoop.categories || false,
      categoryData: fullLoop.categoryData || [],
      trials: trialsWithCode as unknown as TimelineItem[],
      unifiedStimuli,
      loopConditions: fullLoop.loopConditions,
      isConditionalLoop: fullLoop.isConditionalLoop,
      parentLoopId: fullLoop.parentLoopId
        ? String(fullLoop.parentLoopId)
        : null,
      mergePointIds: Array.from(loopMergePointIds),
    });

    return genLoopCode();
  } catch (error) {
    if (error instanceof MediaReferenceError || error instanceof ResponseFieldError) throw error;
    console.error(`Error generating code for loop ${loop.id}:`, error);
    return "";
  }
}
