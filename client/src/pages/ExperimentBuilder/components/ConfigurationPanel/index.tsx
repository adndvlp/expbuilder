import React from "react";
import useTrials from "../../hooks/useTrials";
import TrialLoops from "./TrialsConfiguration/LoopsConfiguration";
import PluginConfiguration from "./pluginSelection/components/PluginConfiguration";
import { usePluginSelection } from "./pluginSelection/hooks/usePluginSelection";
import type { UploadedFile } from "../Timeline/types";

const ConfigurationPanel: React.FC<{ uploadedFiles?: UploadedFile[] }> = ({
  uploadedFiles,
}) => {
  const trials = useTrials();
  const pluginSelection = usePluginSelection({
    selectedTrial: trials.selectedTrial,
    updateTrial: trials.updateTrial,
  });

  if (trials.selectedLoop) {
    return (
      <div className="config-panel">
        <TrialLoops key={trials.selectedLoop.id} loop={trials.selectedLoop} />
      </div>
    );
  }

  if (!trials.selectedTrial) {
    return (
      <div className="config-panel">
        <div className="input-section">
          <p style={{ textAlign: "center", margin: "0" }}>
            Select a trial from the timeline or add a new one
          </p>
        </div>
      </div>
    );
  }

  return <PluginConfiguration {...pluginSelection} uploadedFiles={uploadedFiles} />;
};

export default ConfigurationPanel;
