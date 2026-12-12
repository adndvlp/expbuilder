import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import ParameterMapper, {
  type ColumnMappingEntry,
} from "../../src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/ParameterMapper";
import "../../src/index.css";
import "bootstrap/dist/css/bootstrap.min.css";

function Fixture() {
  const [mapping, setMapping] = useState<Record<string, ColumnMappingEntry>>({
    prompt: { source: "typed", value: "" },
    button_html: { source: "typed", value: "" },
    choices: { source: "typed", value: [] },
  });
  return (
    <MemoryRouter>
      <ParameterMapper
        pluginName="plugin-html-button-response"
        parameters={[
          { key: "prompt", type: "html_string", label: "Prompt" },
          { key: "button_html", type: "function", label: "Buttons" },
          { key: "choices", type: "string_array", label: "Choices" },
        ]}
        columnMapping={mapping}
        setColumnMapping={setMapping}
        csvColumns={[]}
        onSaveMapping={async (entries) => {
          await fetch("/grapes-response/save", {
            method: "POST",
            body: JSON.stringify(entries),
          });
        }}
      />
      <output data-testid="saved-mapping" hidden>{JSON.stringify(mapping)}</output>
    </MemoryRouter>
  );
}

createRoot(document.getElementById("root")!).render(<Fixture />);
