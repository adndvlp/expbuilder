import { useState, useEffect } from "react";
import useTrials from "../../../hooks/useTrials";
import { usePluginParameters } from "../hooks/usePluginParameters";
import TrialMetaConfig from "./TrialMetaConfig";
import ParameterMapper from "./ParameterMapper";
import TrialActions from "./TrialActions";
import type { UploadedFile } from "../../Timeline/types";
import { useColumnMapping } from "./hooks/useColumnMapping";
import { useExtensions } from "./Extensions/useExtensions";
import ExtensionsConfig from "./Extensions";
import TabContent from "./TabContent";
import LoopCsvIndicator from "./components/LoopCsvIndicator";
import SaveIndicator from "./components/SaveIndicator";
import TrialLifecycleCode from "./components/TrialLifecycleCode";
import { getLoopCsvData } from "./services/getLoopCsvData";
import { useSaveIndicator } from "./hooks/useSaveIndicator";

type Props = { pluginName: string; uploadedFiles?: UploadedFile[] };
const EMPTY_FILES: UploadedFile[] = [];

function TrialsConfig({ pluginName, uploadedFiles = EMPTY_FILES }: Props) {
  // Basic trial configuration
  const {
    selectedTrial,
    setSelectedTrial,
    updateTrial,
    updateTrialField,
    getLoop,
  } = useTrials();
  const [trialName, setTrialName] = useState<string>("");

  // Autosave
  const [isLoadingTrial, setIsLoadingTrial] = useState(false);
  const { saveIndicator, savingField, showSaveIndicator } = useSaveIndicator();

  const [trialCsv, setTrialCsv] = useState<Awaited<ReturnType<typeof getLoopCsvData>>>();
  const { csvColumns = [], csvPreviewRow, parentLoop = null } =
    (trialCsv?.trialId === selectedTrial?.id ? trialCsv : undefined) ?? {};

  const { columnMapping, setColumnMapping } = useColumnMapping({});
  const { parameters } = usePluginParameters(pluginName);

  const {
    includesExtensions,
    setIncludeExtensions,
    extensionType,
    setExtensionType,
  } = useExtensions(pluginName, parameters);

  // Simplified delete trial handler
  const { deleteTrial } = useTrials();

  const handleDeleteTrial = async () => {
    if (!selectedTrial) return;
    const confirmed = window.confirm(
      `Are you sure you want to delete "${selectedTrial.name}"?`,
    );
    if (!confirmed) return;

    const success = await deleteTrial(selectedTrial.id);
    if (success) {
      setSelectedTrial(null);
    }
  };

  // Persistir/traer datos del trial
  useEffect(() => {
    let cancelled = false;
    let loadingTimer: ReturnType<typeof setTimeout> | undefined;
    const loadTrialData = async () => {
      if (selectedTrial) {
        setIsLoadingTrial(true);
        setTrialName(selectedTrial.name || "");
        setIncludeExtensions(
          selectedTrial.parameters?.includesExtensions !== undefined
            ? !!selectedTrial.parameters.includesExtensions
            : includesExtensions,
        );
        setExtensionType(selectedTrial.parameters?.extensionType || "");

        // Restaura CSV y columnas si existen
        console.log(
          "🔍 [INDEX LOAD] columnMapping from DB:",
          selectedTrial.columnMapping,
        );
        console.log(
          "🔍 [INDEX LOAD] stimuli_duration:",
          selectedTrial.columnMapping?.stimuli_duration,
        );
        console.log(
          "🔍 [INDEX LOAD] trial_duration:",
          selectedTrial.columnMapping?.trial_duration,
        );
        console.log(
          "🔍 [INDEX LOAD] response_ends_trial:",
          selectedTrial.columnMapping?.response_ends_trial,
        );
        setColumnMapping(selectedTrial.columnMapping || {});

        const effectiveCsv = await getLoopCsvData(selectedTrial, getLoop);

        if (cancelled) return;
        setTrialCsv(effectiveCsv);

        loadingTimer = setTimeout(() => {
          setIsLoadingTrial(false);
        }, 100);
      }
    };
    loadTrialData();
    return () => {
      cancelled = true;
      clearTimeout(loadingTimer);
    };

    // eslint-disable-next-line
  }, [selectedTrial]);

  // Detect if this is the dynamic plugin
  const isDynamicPlugin = pluginName === "plugin-dynamic";

  // Note: trialCode is NO LONGER generated here - it's generated dynamically when needed
  // (Run Experiment, Run Demo, Publish) to avoid storing duplicate data

  const canSave = !!trialName && !isLoadingTrial;

  // Guardar campo individual (para autoguardado granular)
  const saveField = async (fieldName: string, value: any) => {
    if (!selectedTrial) return false;
    const success = await updateTrialField(selectedTrial.id, fieldName, value);
    if (success) {
      showSaveIndicator(fieldName);
    }
    return success;
  };

  // Guardar nombre del trial
  const saveName = async () => {
    await saveField("name", trialName);
  };

  // Guardar columnMapping (con parámetros para evitar closures)
  const saveColumnMapping = async (key: string, value: any) => {
    if (!selectedTrial) return;
    // Actualizar solo el campo específico del columnMapping
    const updatedMapping =
      value !== undefined
        ? { ...selectedTrial.columnMapping, [key]: value }
        : (() => {
            const rest = { ...(selectedTrial.columnMapping || {}) };
            delete rest[key];
            return rest;
          })();
    return saveField("columnMapping", updatedMapping);
  };

  // Guardar extensions (recibe valores como parámetros para evitar closures)
  const saveExtensions = async (includeExt: boolean, extType: string) => {
    if (!selectedTrial) return;
    await saveField("parameters", {
      includesExtensions: includeExt,
      extensionType: extType,
    });
  };

  // Guardar TODO (botón manual - 1 solo request con todos los campos)
  const handleSave = async () => {
    if (!canSave || !selectedTrial) return;

    console.log("🔍 [INDEX SAVE] columnMapping before save:", columnMapping);
    console.log(
      "🔍 [INDEX SAVE] stimuli_duration:",
      columnMapping.stimuli_duration,
    );
    console.log(
      "🔍 [INDEX SAVE] trial_duration:",
      columnMapping.trial_duration,
    );
    console.log(
      "🔍 [INDEX SAVE] response_ends_trial:",
      columnMapping.response_ends_trial,
    );

    const updatedTrialData = {
      name: trialName,
      plugin: pluginName,
      parameters: {
        includesExtensions,
        extensionType,
      },
      // trialCode is NO LONGER saved - it's generated dynamically when needed
      columnMapping: { ...columnMapping },
      parentLoopId: parentLoop?.id || null,
    };

    try {
      const updatedTrial = await updateTrial(
        selectedTrial.id,
        updatedTrialData,
      );
      if (updatedTrial) {
        setSelectedTrial(updatedTrial);
      }
      showSaveIndicator();
    } catch (error) {
      console.error("Error saving trial:", error);
    }
  };

  return (
    <div id="plugin-config">
      <div className="mb-1 input-section p-4 border rounded">
        {!isDynamicPlugin && (
          <h4 className="text-lg font-bold mb-3"> {pluginName} </h4>
        )}
        {/* Indicador de guardado */}
        <SaveIndicator field={savingField} visible={saveIndicator} />
        {/* Trial name */}
        <TrialMetaConfig
          trialName={trialName}
          setTrialName={setTrialName}
          selectedTrial={selectedTrial}
          setSelectedTrial={setSelectedTrial}
          onSave={trialName ? saveName : undefined}
        />
        {/* CSV info - CSV is managed at loop level only */}
        <LoopCsvIndicator parentLoop={selectedTrial?.csvFromLoop ? parentLoop : null} />
        {/* Branched Trial moved to Canvas modal */}
        {/* Parameter section */}
        {isDynamicPlugin ? (
          <div className="mb-4">
            <TabContent
              key={selectedTrial?.id}
              pluginName={pluginName}
              parameters={parameters}
              columnMapping={columnMapping}
              csvColumns={csvColumns}
              csvPreviewRow={csvPreviewRow}
              uploadedFiles={uploadedFiles}
              saveIndicator={saveIndicator}
              saveField={saveField}
              savingField={savingField}
              saveColumnMapping={saveColumnMapping}
              setColumnMapping={setColumnMapping}
            />
          </div>
        ) : (
          <ParameterMapper
            key={selectedTrial?.id}
            pluginName={pluginName}
            parameters={parameters}
            columnMapping={columnMapping}
            setColumnMapping={setColumnMapping}
            csvColumns={csvColumns}
            csvPreviewRow={csvPreviewRow}
            uploadedFiles={uploadedFiles}
            onSave={saveColumnMapping}
            onSaveMapping={(entries) =>
              saveField("columnMapping", { ...selectedTrial?.columnMapping, ...entries })
            }
          />
        )}{" "}
        {/* Custom Code Injection */}
        <TrialLifecycleCode
          trial={selectedTrial}
          onSave={(field, value) => saveField(field, value)}
        />
        {/* Extensions */}
        <ExtensionsConfig
          parameters={parameters}
          includesExtensions={includesExtensions}
          setIncludeExtensions={setIncludeExtensions}
          extensionType={extensionType}
          setExtensionType={setExtensionType}
          pluginName={pluginName}
          columnMapping={columnMapping}
          onSave={saveExtensions}
        ></ExtensionsConfig>
      </div>

      <TrialActions
        onSave={handleSave}
        canSave={canSave}
        onDelete={handleDeleteTrial}
      />
    </div>
  );
}

export default TrialsConfig;
