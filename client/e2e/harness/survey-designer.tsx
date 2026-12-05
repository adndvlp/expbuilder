import { useContext, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import TrialDesigner from "../../src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner";
import type {
  ColumnMapping,
  Trial,
} from "../../src/pages/ExperimentBuilder/components/ConfigurationPanel/types";
import TrialsContext from "../../src/pages/ExperimentBuilder/contexts/TrialsContext";
import UrlContext from "../../src/pages/ExperimentBuilder/contexts/UrlContext";
import DevModeProvider from "../../src/pages/ExperimentBuilder/providers/DevModeProvider";
import { typed } from "../../runtime-e2e/support/responsiveScene";
import "../../src/index.css";
import "bootstrap/dist/css/bootstrap.min.css";

const usesImageCsv = new URLSearchParams(window.location.search).has("csv");
const csvRows = [
  { photo: "face-a.png", left_photo: "face-b.png", right_photo: "" },
  { photo: "face-b.png", left_photo: "face-a.png", right_photo: "face-b.png" },
];
const csvColumns = usesImageCsv ? Object.keys(csvRows[0]) : [];
const uploadedFiles = usesImageCsv
  ? ["fixed.png", "face-a.png", "face-b.png"].map((name) => ({
      name,
      type: "img",
      url: `img/${name}`,
    }))
  : [];
const imageQuestions = [
  {
    type: "image",
    name: "stimulus",
    title: "Stimulus",
    altText: "Stimulus image",
    imageLink: "img/fixed.png",
    imageWidth: "100",
    imageHeight: "100",
  },
  {
    type: "imagepicker",
    name: "choice",
    title: "Choose an image",
    choices: [
      { value: "left-id", text: "Left" },
      {
        value: "right-id",
        text: "Right",
        imageLink: "img/fixed.png",
        imageLinkColumn: "old_photo",
      },
    ],
  },
];

const initialTrial: Trial = {
  id: 1,
  name: "Survey trial",
  type: "trial",
  plugin: "plugin-dynamic",
  parameters: {},
  trialCode: "",
  defaultNextTrialId: null,
  csvColumns,
  csvJson: usesImageCsv ? csvRows : [],
  columnMapping: {
    response_components: typed([
      {
        type: "SurveyComponent",
        component_id: "survey-1",
        coordinates: { x: 0, y: 0 },
        min_width: typed("620px"),
        survey_json: typed({
          elements: [
            { type: "text", name: "answer", title: "Your answer" },
            ...(usesImageCsv ? imageQuestions : []),
          ],
        }),
      },
    ]),
  },
};

function Harness() {
  const context = useContext(TrialsContext);
  const persisted = useRef(initialTrial);
  const [isOpen, setIsOpen] = useState(true);
  const save = async (columnMapping: ColumnMapping) => {
    const response = await fetch("/survey-designer/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(columnMapping),
    });
    if (!response.ok) return false;
    persisted.current = { ...initialTrial, columnMapping };
    return true;
  };
  return (
    <TrialsContext.Provider
      value={{
        ...context,
        selectedTrial: initialTrial,
        getTrial: async () => persisted.current,
      }}
    >
      <button type="button" onClick={() => setIsOpen(true)}>
        Open Visual Designer
      </button>
      <TrialDesigner
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSave={save}
        onAutoSave={save}
        parameters={[]}
        pluginName="plugin-dynamic"
        columnMapping={persisted.current.columnMapping ?? {}}
        csvColumns={csvColumns}
        csvPreviewRow={initialTrial.csvJson?.[0]}
        uploadedFiles={uploadedFiles}
      />
    </TrialsContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <MemoryRouter initialEntries={["/survey-designer"]}>
    <UrlContext.Provider
      value={{
        experimentUrl: "",
        trialUrl: "/survey-designer/preview",
        setExperimentUrl() {},
        setTrialUrl() {},
      }}
    >
      <Routes>
        <Route
          path="/:id"
          element={
            <DevModeProvider>
              <Harness />
            </DevModeProvider>
          }
        />
      </Routes>
    </UrlContext.Provider>
  </MemoryRouter>,
);
