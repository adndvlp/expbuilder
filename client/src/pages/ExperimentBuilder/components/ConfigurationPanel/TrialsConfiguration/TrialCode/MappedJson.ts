import type { ColumnMapping, ColumnMappingEntry } from "../../types";
import { resolveMediaReference } from "../../../../utils/mapFileToUrl";
import {
  getPluginMediaField,
  mediaLocation,
  resolveBoundMedia,
} from "../../../../utils/codegen/mediaFields";
import type { UploadedFile } from "../../../../utils/codegen/types";
import { isHtmlParameterType } from "../../../../utils/htmlImageReferences";
import { prepareHtmlForRender } from "../../../../utils/htmlBuilderFragment/prepare";
import { processDynamicComponents } from "./services/processDynamicComponents";
import { resolveSurveyImageColumns } from "../utils/surveyImageLinks";
import { buttonFieldsKey } from "./services/htmlResponseRuntime";

type Props = {
  isInLoop: boolean | undefined;
  uploadedFiles: UploadedFile[];
  pluginName: string;
  columnMapping: ColumnMapping;
  getColumnValue: (
    mapping: ColumnMappingEntry | undefined,
    row?: Record<string, any>,
    defaultValue?: any,
    key?: string,
  ) => any;
  trialNameSanitized: string;
  activeParameters: any[];
  csvJson: Record<string, any>[];
  trialName?: string;
  validateMedia?: boolean;
};

export default function MappedJson({
  isInLoop,
  uploadedFiles,
  pluginName,
  columnMapping,
  trialNameSanitized,
  activeParameters,
  csvJson,
  getColumnValue,
  trialName,
  validateMedia,
}: Props) {
  const outputKey = (key: string) =>
    isInLoop ? `${key}_${trialNameSanitized}` : key;
  const mapRow = (
    row?: Record<string, any>,
    csvRow?: number,
    typedValues?: Record<string, string>,
  ) => {
    const result: Record<string, any> = {};
    const location = validateMedia
      ? { trial: trialName ?? trialNameSanitized, row: csvRow }
      : undefined;
    const htmlScope = [trialName ?? trialNameSanitized, csvRow ?? 0];

    if (pluginName === "plugin-dynamic") {
      const getDynamicValue = (key: string) => {
        const mapping = columnMapping[key];
        return row && mapping?.source === "typed"
          ? mapping.value
          : getColumnValue(mapping, row, undefined, key);
      };
      for (const key of ["components", "response_components"]) {
        const value = getDynamicValue(key);
        result[outputKey(key)] = processDynamicComponents(
          key === "components" || !columnMapping[key] ? value || [] : value,
          row,
          uploadedFiles,
          location,
          [...htmlScope, key],
        );
      }

      for (const key of [
        "trial_duration",
        "response_ends_trial",
        "require_response_components",
        "dynamic_csv_diagnostics",
      ]) {
        const mapping = columnMapping[key];
        if (mapping && mapping.source !== "none") {
          result[outputKey(key)] = getDynamicValue(key);
        }
      }

      return result;
    }

    for (const parameter of activeParameters) {
      const { key } = parameter;
      const mapping = columnMapping[key];
      if (!mapping || mapping.source === "none") continue;
      const field = getPluginMediaField(pluginName, parameter);
      const value =
        typedValues?.[key] ?? getColumnValue(mapping, row, undefined, key);
      const fieldLocation = mediaLocation(location, key, mapping);
      if (field) {
        result[outputKey(key)] = resolveBoundMedia(
          value,
          uploadedFiles,
          field,
          fieldLocation,
        );
      } else if (key === "survey_json" && value) {
        result[outputKey(key)] = resolveSurveyImageColumns(
          value,
          row,
          uploadedFiles,
          undefined,
          fieldLocation,
          csvRow,
          [...htmlScope, key],
        );
      } else if (isHtmlParameterType(parameter.type)) {
        result[outputKey(key)] = prepareHtmlForRender(
          value,
          uploadedFiles,
          fieldLocation,
          undefined,
          [...htmlScope, key],
        );
      } else {
        result[outputKey(key)] = value;
      }
    }
    const buttonMapping = columnMapping.button_html;
    if (buttonMapping?.source === "typed" && buttonMapping.buttonDesign?.version === 1) {
      result[outputKey(buttonFieldsKey)] = prepareHtmlForRender(
        buttonMapping.buttonDesign.fields,
        uploadedFiles,
        mediaLocation(location, "button_html", buttonMapping),
        undefined,
        [...htmlScope, "button_html", "fields"],
      );
    }
    return result;
  };

  if (csvJson?.length) {
    return { mappedJson: csvJson.map((row, index) => mapRow(row, index + 1)) };
  }

  // A list of typed scalar media still creates one trial per entry.
  const multipleInputs: [string, string[]][] = [];
  for (const parameter of activeParameters) {
    const { key } = parameter;
    const mapping = columnMapping[key];
    const field = getPluginMediaField(pluginName, parameter);
    if (mapping?.source !== "typed" || !field || field.multiple) continue;
    const value = getColumnValue(mapping, undefined, undefined, key);
    if (typeof value !== "string" || !value.includes(",")) continue;
    if (resolveMediaReference(value, uploadedFiles, field).status !== "missing")
      continue;
    const entries = value
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (entries.length) multipleInputs.push([key, entries]);
  }

  const rowCount = Math.max(
    1,
    ...multipleInputs.map(([, entries]) => entries.length),
  );
  const mappedJson = Array.from({ length: rowCount }, (_, index) =>
    mapRow(
      undefined,
      undefined,
      Object.fromEntries(
        multipleInputs.map(([key, entries]) => [
          key,
          entries[index] ?? entries[entries.length - 1],
        ]),
      ),
    ),
  );
  return { mappedJson };
}
