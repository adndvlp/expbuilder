import { useEffect, useRef, useState } from "react";
import {
  getLikertMarkSpacing,
  getSliderWidthForTrack,
  isLikertRange,
  LIKERT_LABEL_FONT,
  MAX_LIKERT_MARKS,
} from "../../../../../../../../../shared/dynamic-layout/likert";
import type { CsvRow } from "../../Csv/useCsvData";
import {
  getLikertModeConfig,
  getLikertPreviewValues,
  isLikertEnabled,
} from "../sliderLikertConfig";
import type { TrialComponent } from "../types";

type Props = {
  component: TrialComponent;
  config: TrialComponent["config"];
  csvPreviewRow?: CsvRow;
  onChange: (
    update: (current: TrialComponent["config"]) => TrialComponent["config"],
  ) => void;
};

export default function SliderLikertFields({
  component,
  config,
  csvPreviewRow,
  onChange,
}: Props) {
  const enabled = isLikertEnabled(config);
  const {
    min,
    max,
    slider_start: start,
    slider_width,
  } = getLikertPreviewValues(config, csvPreviewRow);
  const rangeValid = isLikertRange(min, max);
  const startValid =
    Number.isSafeInteger(start) && start >= min && start <= max;
  const width = component.width > 0 ? component.width : slider_width;

  return (
    <div
      style={{
        margin: "12px 16px",
        padding: "8px 12px",
        border: "1px solid #516171",
        borderRadius: 6,
      }}
    >
      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            onChange((current) => getLikertModeConfig(current, checked));
          }}
        />
        Likert Mode
      </label>
      {enabled && !rangeValid && (
        <p role="alert" style={noticeStyle}>
          Enter whole-number bounds with Min below Max and at most{" "}
          {MAX_LIKERT_MARKS} marks.
        </p>
      )}
      {enabled && rangeValid && !startValid && (
        <p role="alert" style={noticeStyle}>
          Enter a whole-number Slider Start between {min} and {max}.
        </p>
      )}
      {enabled && rangeValid && (
        <MinimumWidthNotice
          key={`${min}:${max}`}
          min={min}
          max={max}
          width={width}
        />
      )}
    </div>
  );
}

function MinimumWidthNotice({
  min,
  max,
  width,
}: {
  min: number;
  max: number;
  width: number;
}) {
  const probe = useRef<HTMLSpanElement>(null);
  const [minimumWidth, setMinimumWidth] = useState(0);
  const spacing = getLikertMarkSpacing(min, max);
  useEffect(() => {
    const element = probe.current;
    if (!element) return;
    const update = () => {
      const trackWidth = element.getBoundingClientRect().width;
      setMinimumWidth(Math.ceil(getSliderWidthForTrack(trackWidth)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <span aria-hidden="true" style={probeStyle}>
        <span
          ref={probe}
          style={{
            display: "block",
            font: LIKERT_LABEL_FONT,
            width: spacing.minWidth,
          }}
        />
      </span>
      {width < minimumWidth && (
        <p role="status" style={noticeStyle}>
          Use a width of at least {minimumWidth} px to show all marks without
          scrolling.
        </p>
      )}
    </>
  );
}

const noticeStyle = { margin: "8px 0 0", color: "#fca5a5", fontSize: 13 };
const probeStyle = {
  position: "absolute" as const,
  width: 0,
  height: 0,
  visibility: "hidden" as const,
  overflow: "hidden" as const,
};
