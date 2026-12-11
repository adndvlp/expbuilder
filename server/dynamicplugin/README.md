# jsPsych ExpBuilder DynamicPlugin

DynamicPlugin is the composable jsPsych plugin used by ExpBuilder to render
multiple visual/audio components and response components inside one trial.

## Timing system

The current timing implementation uses:

- `performance.now()` and event timestamps for response timing;
- `requestAnimationFrame()` with nearest-frame scheduling for visual onset,
  stimulus duration, trial duration, and frame interval measurement;
- cached preload for current-trial assets;
- `ImageBitmap` preparation and WebGL textures for timing-critical
  `ImageComponent` and plain `TextComponent` stimuli;
- rAF-only visual commits during active trials;
- explicit DOM interactive-layer auditing for inputs, surveys, uploads, and
  cloze text;
- background prefetch for upcoming DynamicPlugin trial assets;
- RT from the measured trial onset;
- native capture-phase `keydown`/`pointerdown` response timing with event-lag
  diagnostics;
- per-trial and per-stimulus timing diagnostics, including duration error,
  dropped-frame estimates, render commit metrics, GPU timer metrics when
  available, and quality flags.
- `diagnostics_level` controls whether trials save summary-only data or full
  debug arrays.

For response trials, read `rt`/`rt_raw` as:

```txt
response_time - trial_onset_time
```

`rt_corrected` is saved separately only when a compatible calibration profile
is supplied; `rt` always remains the raw value.

Read the full timing documentation here:

- [TIMING.md](./TIMING.md)

## Build

```bash
npm run build
```

The build outputs:

- `dist/index.es.js`
- `dist/index.iife.js`

## Survey sizing contract

`SurveyComponent` accepts `survey_width` and `survey_height` in design logical
pixels (clamped to 280–2560 × 160–1450), independent **Auto** per axis,
historical `min_width`, and `survey_json.contentScale` (80–120) for text and
spacing. The shared presentation stylesheet is installed once per document and
is scoped to hosts marked with the fixed-height attribute; each survey instance
is isolated and the standalone `@jspsych/plugin-survey` is unaffected. With
Auto, the survey grows naturally; with a fixed height, the visual surface
fills the box, the bottom navigation sits at the end when the content fits and
the participant scrolls inside when it overflows. Callbacks, responses and
timing follow the existing contracts (unchanged by the sizing work).

## Release 1.2.0 (published)

SurveyComponent supports explicit `survey_width` and `survey_height` in design
pixels and `survey_json.contentScale` for text and spacing. Existing surveys
keep automatic dimensions and the default content scale when these values are
absent. The release also includes the Survey fix for missing images.

## Release 1.3.0 (PREPARED — NOT published)

Composable survey sizing and content scale parity across the visual designer,
the local runtime and the public artifact: live resize transaction, per-axis
Auto, shared presentation, single-install stylesheet, manifest-based CDN
version resolution and the versioned public test fixture. The release is
built, packed dry-run and verified in hermetic tests; it has **not** been
published to npm.

Image buttons in generated experiments can use filenames from the experiment's
media library. The runtime loads each image from its catalog URL and records
the original option value.

Build the workspace from the repository root before packing the release:

```bash
npm run build --workspace=jspsych-expbuilder-plugin-dynamic
npm pack --workspace=jspsych-expbuilder-plugin-dynamic
```

After an authorized `npm publish`, confirm that the versioned browser bundle is
available on unpkg before distributing an ExpBuilder build that publishes with
1.3.0. Existing published experiments keep their historical reference; republish
them to apply the new version to their public HTML.
