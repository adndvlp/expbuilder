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
import { surveyOverflowFixture } from "../fixtures/surveySizingOverflow";
import { htmlImageComponent, htmlImageSurvey } from "../fixtures/htmlImageDesigner";
import "../../src/index.css";
import "bootstrap/dist/css/bootstrap.min.css";

const query = new URLSearchParams(window.location.search);
const experimentId = query.get("experimentId") ?? "survey-designer";
const usesImageCsv = query.has("csv");
const scenario = query.get("scenario");
const usesHtmlImages = scenario === "html-images";
const csvRows = [
  { photo: "face-a.png", left_photo: "face-b.png", right_photo: "" },
  { photo: "face-b.png", left_photo: "face-a.png", right_photo: "face-b.png" },
];
const csvColumns = usesImageCsv ? Object.keys(csvRows[0]) : [];
const uploadedFiles = usesImageCsv || usesHtmlImages
  ? ["fixed.png", "face-a.png", usesHtmlImages ? "face #2.png" : "face-b.png"].map((name) => ({
      name,
      type: "img",
      url: `img/${encodeURIComponent(name)}`,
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

const textQuestions = (count: number, required = false) =>
  Array.from({ length: count }, (_value, index) => ({
    type: "text",
    name: `q${index + 1}`,
    title: `Question ${index + 1}`,
    ...(required && index === 0 ? { isRequired: true } : {}),
  }));

const scenarioSurveys: Record<string, Record<string, unknown>> = {
  "html-images": htmlImageSurvey,
  "html-fields": {
    elements: [{ type: "html", name: "html", title: "Response fields", html: "<p>Fields</p>" }],
  },
  overflow: surveyOverflowFixture(true),
  "overflow-no-fit": surveyOverflowFixture(false),
  v3: {
    elements: textQuestions(6),
  },
  v4: {
    pages: [
      { name: "page1", elements: textQuestions(3, true) },
      { name: "page2", elements: [{ type: "text", name: "short", title: "Last question" }] },
    ],
  },
  v5: {
    elements: [
      {
        type: "rating",
        name: "rating",
        title: "Rate it",
        rateValues: ["1", "2", "3", "4", "5"],
      },
      {
        type: "radiogroup",
        name: "radio",
        title: "Pick one",
        choices: ["Alpha", "Beta", "Gamma"],
      },
      {
        type: "checkbox",
        name: "check",
        title: "Pick many",
        choices: ["One", "Two", "Three"],
      },
      { type: "dropdown", name: "drop", title: "Drop it", choices: ["A", "B", "C"] },
      { type: "comment", name: "comment", title: "Comment" },
      {
        type: "matrix",
        name: "matrix",
        title: "Wide matrix",
        columns: Array.from({ length: 8 }, (_value, index) => ({
          value: `col${index + 1}`,
          text: `Column ${index + 1}`,
          cellType: "text",
          width: "180px",
        })),
        rows: ["Row one", "Row two"],
      },
    ],
    questionsOrder: "default",
  },
  v9: {
    themeVariables: {
      "--sjs-general-backcolor-dim": "#e8edf5",
      "--sjs-primary-backcolor": "#334155",
    },
    showNavigationButtons: "top",
    showProgressBar: "top",
    elements: [{ type: "text", name: "themed", title: "Themed question" }],
  },
  v9f: {
    themeVariables: {
      "--sjs-general-backcolor-dim": "#e8edf5",
      "--sjs-primary-backcolor": "#334155",
    },
    fitToContainer: false,
    elements: [{ type: "text", name: "noFit", title: "No fitToContainer" }],
  },
  v9h: {
    showNavigationButtons: "none",
    elements: [{ type: "text", name: "noNav", title: "No navigation" }],
  },
  v9fl: {
    fitToContainer: false,
    elements: textQuestions(8),
  },
  v5row: {
    elements: [
      { type: "text", name: "rowLeft", title: "Left" },
      {
        type: "text",
        name: "rowRight",
        title: "Right",
        startWithNewLine: false,
      },
    ],
  },
  parity: {
    elements: [
      { type: "text", name: "only", title: "Only question", placeholder: "Answer" },
    ],
  },
};

const surveyJsonForScenario = () => {
  const base = {
    elements: [
      { type: "text", name: "answer", title: "Your answer" },
      ...(usesImageCsv ? imageQuestions : []),
    ],
  };
  return scenario && scenarioSurveys[scenario] ? scenarioSurveys[scenario] : base;
};

const scenarioComponents: Record<string, () => unknown[]> = {
  two: () => [
    {
      type: "SurveyComponent",
      component_id: "survey-a",
      coordinates: { x: -33, y: 0 },
      min_width: typed("620px"),
      survey_width: typed(760),
      survey_height: typed(520),
      survey_json: typed({
        elements: [{ type: "text", name: "answerA", title: "A: Your answer" }],
      }),
    },
    {
      type: "SurveyComponent",
      component_id: "survey-b",
      coordinates: { x: 33, y: 0 },
      min_width: typed("620px"),
      survey_json: typed({
        themeVariables: {
          "--sjs-primary-backcolor": "#7c3aed",
        },
        elements: [{ type: "text", name: "answerB", title: "B: Your answer" }],
      }),
    },
  ],
};

const responseComponents = () =>
  scenario && scenarioComponents[scenario]
    ? scenarioComponents[scenario]()
    : [
        {
          type: "SurveyComponent",
          component_id: "survey-1",
          coordinates: { x: usesHtmlImages ? 23 : 0, y: 0 },
          min_width: typed(usesHtmlImages ? "320px" : "620px"),
          survey_json: typed(surveyJsonForScenario()),
        },
      ];

const initialTrial: Trial = {
  id: Number(query.get("trialId") ?? 1),
  name: "Survey trial",
  type: "trial",
  plugin: "plugin-dynamic",
  parameters: {},
  trialCode: "",
  defaultNextTrialId: null,
  csvColumns,
  csvJson: usesImageCsv ? csvRows : [],
  columnMapping: {
    ...(usesHtmlImages ? { components: typed([htmlImageComponent]) } : {}),
    response_components: typed(responseComponents()),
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
    (window as unknown as { __harnessPersisted?: unknown }).__harnessPersisted =
      persisted.current;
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
  <MemoryRouter initialEntries={[`/${experimentId}`]}>
    <UrlContext.Provider
      value={{
        experimentUrl: "",
        trialUrl: `/${experimentId}/preview`,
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
