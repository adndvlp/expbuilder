import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import TrialDesigner from "../../src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner";
import { image, typed } from "../../runtime-e2e/support/responsiveScene";
import "../../src/index.css";
import "bootstrap/dist/css/bootstrap.min.css";

type Config = Record<string, { source: string; value: unknown }>;
const recorded: { saves: Config[]; autosaves: Config[]; reopen?: () => void } =
  { saves: [], autosaves: [] };
Object.defineProperty(window, "designerRecorded", { value: recorded });
const initial: Config = {
  components: typed([
    {
      type: "TextComponent",
      text: typed("Welcome"),
      coordinates: { x: 0, y: 60 },
      width: 60,
      _font_size_runtime_vw: typed(2.5),
    },
    {
      type: "ImageComponent",
      stimulus: typed(image),
      coordinates: { x: 0, y: 0 },
      width: 20,
      height: 20,
    },
  ]),
  response_components: typed([
    {
      type: "ButtonResponseComponent",
      choices: typed(["Continue"]),
      coordinates: { x: 0, y: -60 },
      width: 20,
      height: 5,
      _button_font_size_runtime_vw: typed(2),
    },
  ]),
};
const usesSliderFixture = new URLSearchParams(window.location.search).has(
  "slider",
);
const sliders: Config = {
  response_components: typed([
    {
      type: "SliderResponseComponent",
      component_id: "default-slider",
      coordinates: { x: 0, y: 40 },
      width: 45,
      min: typed(0),
      max: typed(100),
      slider_start: typed(50),
      step: typed(5),
      labels: typed(["Low", "High"]),
    },
    {
      type: "SliderResponseComponent",
      component_id: "csv-slider",
      coordinates: { x: 0, y: -30 },
      width: 5,
      min: typed(1),
      max: { source: "csv", value: "ceiling" },
      slider_start: typed(4),
    },
  ]),
};
const sliderCsvColumns = ["ceiling"];
const sliderCsvRow = { ceiling: "7" };

export default function Harness() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    recorded.reopen = () => setRevision((value) => value + 1);
    return () => {
      delete recorded.reopen;
    };
  }, []);
  return (
    <TrialDesigner
      key={revision}
      isOpen
      onClose={() => {}}
      columnMapping={
        recorded.saves.at(-1) ?? (usesSliderFixture ? sliders : initial)
      }
      csvColumns={usesSliderFixture ? sliderCsvColumns : []}
      csvPreviewRow={usesSliderFixture ? sliderCsvRow : undefined}
      uploadedFiles={[]}
      onSave={(config) => recorded.saves.push(config)}
      onAutoSave={(config) => recorded.autosaves.push(config)}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <MemoryRouter>
    <Harness />
  </MemoryRouter>,
);
