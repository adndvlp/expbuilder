import type { Loop, Trial } from "../../types";
import type { CsvRow } from "../Csv/useCsvData";

type GetLoop = (id: string | number) => Promise<Loop | null>;
type CsvData = { csvJson?: CsvRow[]; csvColumns?: string[] };

export function getEffectiveTrialCsv(
  trial: CsvData & { csvFromLoop?: boolean },
  parentLoop?: CsvData | null,
): CsvData {
  return trial.csvFromLoop && parentLoop?.csvJson?.length ? parentLoop : trial;
}

export async function getLoopCsvData(trial: Trial, getLoop: GetLoop) {
  const parentLoop = trial.parentLoopId
    ? await getLoop(trial.parentLoopId)
    : null;
  const csv = getEffectiveTrialCsv(trial, parentLoop);
  const csvPreviewRow = csv.csvJson?.[0];
  return {
    trialId: trial.id,
    parentLoop,
    csvColumns: csv.csvColumns?.length
      ? csv.csvColumns
      : Object.keys(csvPreviewRow ?? {}),
    csvPreviewRow,
  };
}
