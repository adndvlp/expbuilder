const thumbSize = 16;
const controlHeight = 28;
const gapBelowThumb = 6;
const minTrackPadding = 10;
const maxTrackPadding = 40;
const trackPaddingRatio = 0.14;
export const MAX_LIKERT_MARKS = 1_000;
export const LIKERT_LABEL_FONT = "400 12px/16px monospace";

export function isLikertRange(min: number, max: number): boolean {
  // Guard against an out-of-range value from a trial parameter or CSV creating
  // an unbounded number of DOM elements during stimulus presentation.
  return (
    Number.isSafeInteger(min) &&
    Number.isSafeInteger(max) &&
    min < max &&
    max - min < MAX_LIKERT_MARKS
  );
}

export function getSliderTrackLayout(width: number, height: number) {
  const trackX = Math.max(
    minTrackPadding,
    Math.min(maxTrackPadding, width * trackPaddingRatio),
  );
  return {
    trackX,
    trackY: height * 0.4,
    trackWidth: Math.max(1, width - trackX * 2),
    thumbRadius: Math.max(5, Math.min(10, height * 0.07)),
  };
}

export function getSliderWidthForTrack(trackWidth: number) {
  return Math.max(
    trackWidth + 2 * minTrackPadding,
    Math.min(
      trackWidth + 2 * maxTrackPadding,
      trackWidth / (1 - 2 * trackPaddingRatio),
    ),
  );
}

export function getLikertMarkSpacing(min: number, max: number) {
  const steps = max - min;
  const labelLength = Math.max(String(min).length, String(max).length);
  const inset = `max(${thumbSize / 2 + 4}px, ${labelLength / 2}ch)`;
  return {
    inset,
    minWidth: `calc(${labelLength * steps}ch + ${8 * steps}px + 2 * ${inset})`,
  };
}

export function getLikertDefaultStart(min: number, max: number) {
  return min + Math.round((max - min) / 2);
}

const styles = `
  [data-likert-input] {
    appearance: none;
    border: 0;
    top: 0;
    left: calc(var(--likert-inset) - ${thumbSize / 2}px);
    width: calc(100% - 2 * var(--likert-inset) + ${thumbSize}px);
    height: ${controlHeight}px;
    opacity: 0;
    z-index: 1;
  }
  [data-likert-input]::-webkit-slider-thumb {
    appearance: none;
    width: ${thumbSize}px;
    height: ${thumbSize}px;
  }
  [data-likert-input]::-moz-range-thumb {
    border: 0;
    width: ${thumbSize}px;
    height: ${thumbSize}px;
  }
  [data-likert-rail] {
    position: absolute;
    inset-inline: var(--likert-inset);
    top: ${controlHeight / 2 - 2}px;
    height: 4px;
    border-radius: 2px;
    background: #d8b4fe;
    pointer-events: none;
  }
  [data-likert-thumb] {
    position: absolute;
    top: 50%;
    width: ${thumbSize}px;
    height: ${thumbSize}px;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: #9333ea;
  }
  [data-likert-input]:focus-visible + [data-likert-rail] [data-likert-thumb] {
    outline: 2px solid #6b21a8;
    outline-offset: 2px;
  }
  [data-likert-mark] {
    position: absolute;
    top: ${2 + thumbSize / 2 + gapBelowThumb}px;
    transform: translateX(-50%);
    color: #6b21a8;
  }
  [data-likert-mark][data-selected] {
    font-weight: 700;
    text-decoration: underline;
  }
`;

/** Draw the numbers and indicator against the same travel as the range input. */
export function renderLikertSlider(
  container: HTMLElement,
  slider: HTMLInputElement,
) {
  const document = container.ownerDocument;
  const min = Number(slider.min);
  const max = Number(slider.max);
  const steps = max - min;
  const position = (value: number) => `${((value - min) / steps) * 100}%`;
  const spacing = getLikertMarkSpacing(min, max);

  const viewport = document.createElement("div");
  viewport.dataset.likertSlider = "";
  Object.assign(viewport.style, {
    position: "absolute",
    overflowX: "auto",
    overflowY: "hidden",
    direction: "ltr",
    font: LIKERT_LABEL_FONT,
  });

  const content = document.createElement("div");
  content.style.position = "relative";
  content.style.height = `${controlHeight / 2 + thumbSize / 2 + gapBelowThumb + 16}px`;
  content.style.setProperty("--likert-inset", spacing.inset);
  content.style.minWidth = spacing.minWidth;

  const stylesheet = document.createElement("style");
  stylesheet.textContent = styles;
  slider.dataset.likertInput = "";

  const rail = document.createElement("div");
  rail.dataset.likertRail = "";
  rail.setAttribute("aria-hidden", "true");
  const thumb = document.createElement("span");
  thumb.dataset.likertThumb = "";
  rail.appendChild(thumb);

  const marks = new Map<number, HTMLElement>();
  for (let value = min; value <= max; value++) {
    const mark = document.createElement("span");
    mark.dataset.likertMark = String(value);
    mark.textContent = String(value);
    mark.style.left = position(value);
    marks.set(value, mark);
    rail.appendChild(mark);
  }

  content.append(stylesheet, slider, rail);
  viewport.appendChild(content);
  container.appendChild(viewport);

  let selected: HTMLElement | undefined;
  function revealSelection() {
    if (viewport.scrollWidth <= viewport.clientWidth) return;
    const center = rail.offsetLeft + thumb.offsetLeft;
    const halfWidth = Math.max(thumbSize, selected?.offsetWidth ?? 0) / 2;
    const left = center - halfWidth;
    const right = center + halfWidth;
    if (left < viewport.scrollLeft) viewport.scrollLeft = left;
    else if (right > viewport.scrollLeft + viewport.clientWidth) {
      viewport.scrollLeft = right - viewport.clientWidth;
    }
  }

  function updateSelection() {
    const value = slider.valueAsNumber;
    selected?.removeAttribute("data-selected");
    selected = marks.get(value);
    selected?.setAttribute("data-selected", "");
    thumb.style.left = position(value);
    revealSelection();
  }
  slider.addEventListener("input", updateSelection);
  slider.addEventListener("change", updateSelection);
  updateSelection();

  return {
    layout(left: number, centerY: number, width: number) {
      viewport.style.left = `${left}px`;
      viewport.style.top = `${centerY - controlHeight / 2}px`;
      viewport.style.width = `${width}px`;
      revealSelection();
    },
  };
}
