import type { ParamsOverrideCondition } from "../../../types";
import {
  getComponentMediaField,
  getPluginMediaField,
  mediaLocation,
  readMediaBinding,
  resolveBoundMedia,
  validateButtonImages,
} from "../../../../../utils/codegen/mediaFields";
import type {
  PluginParameterDefinition,
  UploadedFile,
} from "../../../../../utils/codegen/types";
import { isHtmlParameterType } from "../../../../../utils/htmlImageReferences";
import { prepareHtmlForRender } from "../../../../../utils/htmlBuilderFragment/prepare";
import { resolveSurveyImageColumns } from "../../utils/surveyImageLinks";

type Options = {
  conditions?: ParamsOverrideCondition[];
  variableName: string;
  suffix: string;
  plugin: string;
  parameters: PluginParameterDefinition[];
  rows: Record<string, any>[];
  csv: Record<string, unknown>[];
  files: UploadedFile[];
  trial?: string;
};

export function prepareMediaOverrides({
  conditions,
  variableName,
  suffix,
  plugin,
  parameters,
  rows,
  csv,
  files,
  trial,
}: Options): string | undefined {
  if (!conditions?.length) return undefined;
  let hasMediaOverrides = false;
  rows.forEach((row, index) => {
    const csvRow = csv?.[index];
    const location =
      trial === undefined
        ? undefined
        : { trial, row: csvRow ? index + 1 : undefined };
    const overrides: Record<number, Record<string, unknown>> = {};
    conditions.forEach(({ paramsToOverride }, conditionIndex) => {
      const values: [string, unknown][] = [];
      for (const [key, binding] of Object.entries(paramsToOverride ?? {})) {
        if (!binding || binding.source === "none") continue;
        const parts = key.split("::");
        let field;
        let buttonChoices = false;
        let html = false;
        let survey = false;
        if (parts.length === 1) {
          const parameter = parameters.find((entry) => entry.key === key);
          field = getPluginMediaField(plugin, parameter);
          html = isHtmlParameterType(parameter?.type);
          survey = key === "survey_json";
        } else if (parts.length === 3 && plugin === "plugin-dynamic") {
          const [group, name, property] = parts;
          const components = row[`${group}${suffix}`];
          const component =
            Array.isArray(components) &&
            components.find((item) => item?.name === name);
          if (component) {
            buttonChoices =
              component.type === "ButtonResponseComponent" &&
              property === "choices";
            html =
              component.type === "HtmlComponent" && property === "stimulus";
            survey =
              component.type === "SurveyComponent" &&
              property === "survey_json";
            field = getComponentMediaField(component.type, property);
          }
        }
        if (!field && !buttonChoices && !html && !survey) continue;
        const value = readMediaBinding(binding, csvRow);
        const fieldLocation = mediaLocation(
          location,
          `override ${key}`,
          binding,
        );
        if (html || survey) {
          const htmlScope = [trial ?? variableName, index, conditionIndex, key];
          const resolved = html
            ? prepareHtmlForRender(value, files, fieldLocation, undefined, htmlScope)
            : resolveSurveyImageColumns(
                value,
                csvRow,
                files,
                undefined,
                fieldLocation,
                location?.row,
                htmlScope,
              );
          values.push([key, resolved ?? null]);
          continue;
        }
        if (buttonChoices) validateButtonImages(value, files, fieldLocation);
        const resolved = field
          ? resolveBoundMedia(value, files, field, fieldLocation)
          : value == null || Array.isArray(value)
            ? value
            : [value];
        values.push([key, resolved ?? null]);
      }
      if (values.length) overrides[conditionIndex] = Object.fromEntries(values);
    });
    if (Object.keys(overrides).length) {
      hasMediaOverrides = true;
      row[variableName] = overrides;
    }
  });

  return hasMediaOverrides ? variableName : undefined;
}
