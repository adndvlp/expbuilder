import {
  BranchCondition,
  ColumnMapping,
  ColumnMappingEntry,
  ParamsOverrideCondition,
} from "../../types";
import MappedJson from "./MappedJson";
import {
  generateInitializeCode,
  generateOnStartCode,
  generateOnLoadCode,
  generateOnFinishCode,
} from "./TrialCodeGenerators";
import { generateStimuliSetupCode } from "./services/generateStimuliSetupCode";
import { generateTrialProps } from "./services/generateTrialProps";
import { prepareMediaOverrides } from "./services/prepareMediaOverrides";
import { buttonFieldsKey, htmlResponseRuntime } from "./services/htmlResponseRuntime";
import {
  stringifyWithFunctions,
  toCamelCase,
} from "./utils/trialCodeFormatting";
import { toCodeIdentifier } from "../../../../utils/codegen/codeIdentifier";

type Props = {
  id: number | undefined;
  branches: (string | number)[] | undefined;
  branchConditions: BranchCondition[] | undefined;
  defaultNextTrialId?: string | number | null;
  paramsOverride?: ParamsOverrideCondition[];
  pluginName: string;
  parameters: any[];
  data: any[];
  getColumnValue: (
    mapping: ColumnMappingEntry | undefined,
    row?: Record<string, any>,
    defaultValue?: any,
    key?: string,
  ) => any;
  columnMapping: ColumnMapping;
  uploadedFiles: any[]; // Archivos del Timeline para mapear nombres a URLs
  csvJson: any[];
  validateMedia?: boolean;
  trialName: string;
  includesExtensions: boolean;
  extensions: string;
  orders: boolean;
  stimuliOrders: any[];
  categories: boolean;
  categoryData: any[];
  isInLoop?: boolean;
  isMergePoint?: boolean;
  parentLoopId?: string | null; // ID del loop padre para generar nombres de variables dinámicos
  customInitialize?: string;
  customOnStart?: string;
  customOnLoad?: string;
  customOnFinish?: string;
};

export function useTrialCode({
  id,
  branches,
  branchConditions,
  defaultNextTrialId,
  paramsOverride,
  pluginName,
  parameters,
  getColumnValue,
  columnMapping,
  uploadedFiles,
  csvJson,
  validateMedia,
  trialName,
  data,
  includesExtensions,
  extensions,
  orders,
  stimuliOrders,
  categories,
  categoryData,
  isInLoop,
  isMergePoint,
  parentLoopId,
  customInitialize,
  customOnStart,
  customOnLoad,
  customOnFinish,
}: Props) {
  // Defensive checks for undefined values

  const safeStimuliOrders = stimuliOrders || [];
  const safeCategoryData = categoryData || [];

  const activeParameters = parameters.filter(
    (p) => columnMapping[p.key] && columnMapping[p.key].source !== "none",
  );
  const trialNameSanitized = toCodeIdentifier(trialName);

  // Helper para generar nombres de variables dinámicos basados en el parentLoopId
  const getVarName = (baseName: string): string => {
    if (!isInLoop || !parentLoopId) {
      // Trial fuera de loop - no debería llegar aquí si isInLoop es true
      return baseName;
    }
    // Trial dentro de un loop - usar prefijo del loop padre
    const sanitizedParentId = toCodeIdentifier(parentLoopId);
    return `loop_${sanitizedParentId}_${baseName}`;
  };

  const { mappedJson } = MappedJson({
    isInLoop,
    uploadedFiles,
    pluginName,
    columnMapping,
    trialNameSanitized,
    trialName,
    validateMedia,
    activeParameters,
    csvJson,
    getColumnValue,
  });
  const mediaOverridesVariable = prepareMediaOverrides({
    conditions: paramsOverride,
    variableName: `__expbuilderMediaOverrides_${trialNameSanitized}_${id ?? ""}`,
    suffix: isInLoop ? `_${trialNameSanitized}` : "",
    plugin: pluginName,
    parameters,
    rows: mappedJson,
    csv: csvJson,
    files: uploadedFiles,
    trial: validateMedia ? trialName : undefined,
  });

  const pluginNameImport = toCamelCase(pluginName);
  const buttonFieldsVariable = isInLoop ? `${buttonFieldsKey}_${trialNameSanitized}` : buttonFieldsKey;
  const htmlResponses = htmlResponseRuntime(
    pluginName,
    parameters,
    mappedJson.some((row) => row[buttonFieldsVariable]) ? buttonFieldsVariable : undefined,
  );

  const genTrialCode = () => {
    let code = "";

    // Preload is now handled globally from Timeline, not per trial
    // Individual trial preloads have been removed

    const testStimuliCode = mappedJson.map((row) =>
      stringifyWithFunctions(activeParameters, row),
    );

    // Check if all mapped rows are empty objects
    const hasAnyData = mappedJson.some((row) => Object.keys(row).length > 0);

    const timelineProps = generateTrialProps({
      branchConditions,
      defaultNextTrialId,
      branches,
      columnMapping,
      data,
      hasData: hasAnyData,
      id,
      isInLoop,
      params: activeParameters,
      pluginName,
      trialName,
      trialNameSanitized,
    });
    code += generateStimuliSetupCode({
      categories,
      categoryData: safeCategoryData,
      hasAnyData,
      id,
      isInLoop,
      orders,
      stimuliOrders: safeStimuliOrders,
      testStimuliCode,
      trialNameSanitized,
    });

    // Para DynamicPlugin, usar directamente "DynamicPlugin" sin convertir
    const pluginTypeForCode =
      pluginName === "plugin-dynamic" ? "DynamicPlugin" : pluginNameImport;

    const initializeCode = generateInitializeCode(customInitialize);
    const onStartCode = generateOnStartCode({
      paramsOverride,
      mediaOverridesVariable,
      isInLoop,
      getVarName,
      customOnStart,
      htmlResponses,
    });
    const onLoadCode = generateOnLoadCode(customOnLoad, !!htmlResponses);

    code += `
    const ${trialNameSanitized}_timeline = {
    type: ${pluginTypeForCode}, ${timelineProps}
    ${initializeCode}
    ${onStartCode}
    ${onLoadCode}
    `;

    // Generate on_finish code using the modular generator
    const onFinishCode = generateOnFinishCode({
      branches,
      branchConditions,
      defaultNextTrialId,
      isInLoop,
      isMergePoint,
      getVarName,
      customOnFinish,
      htmlResponses: !!htmlResponses,
    });

    code += onFinishCode;

    if (includesExtensions && extensions !== "") {
      code += `
    extensions: ${extensions}
    };
    `;
    } else {
      code += `};`;
    }

    if (isInLoop) {
      code += `\nwindow.ExpBuilderNavigation?.registerTrial(${JSON.stringify(id)}, ${trialNameSanitized}_timeline);`;
      return code;
    } else {
      code += `
    const ${trialNameSanitized}_procedure = {
    timeline: 
    [${trialNameSanitized}_timeline],`;

      // Only add timeline_variables if there's data
      if (hasAnyData || orders || categories) {
        code += `
    timeline_variables: test_stimuli_${trialNameSanitized},`;
      }

      if (includesExtensions && extensions !== "") {
        code += `
    extensions: ${extensions}
    };
    timeline.push(${trialNameSanitized}_procedure);
    `;
      } else {
        code += `
    };
    timeline.push(${trialNameSanitized}_procedure);
  `;
      }

      code += `\nwindow.ExpBuilderNavigation?.registerTrial(${JSON.stringify(id)}, ${trialNameSanitized}_procedure);`;
      return code;
    }
  };

  return { genTrialCode, mappedJson };
}
