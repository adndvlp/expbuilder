import type { DocSection } from "./types";

export const SurveyComponentSection: DocSection = {
  id: "survey-component",
  title: "Survey Component (SurveyJS)",
  content: `# Survey Component (SurveyJS)

The \`SurveyComponent\` integrates the **SurveyJS** survey engine within the DynamicPlugin. It allows creating complex surveys with multiple question types.

## Supported Question Types

| Type | Description |
|---|---|
| \`text\` | Free text (single line) |
| \`comment\` | Multiline text |
| \`radiogroup\` | Single selection (radio buttons) |
| \`checkbox\` | Multiple selection (checkboxes) |
| \`dropdown\` | Dropdown menu |
| \`rating\` | Rating scale (stars, numbers, etc.) |
| \`boolean\` | Yes/No |
| \`image\` | Image or video shown inside the Survey |
| \`imagepicker\` | Image selection |
| \`ranking\` | Sort items by preference |
| \`matrix\` | Question matrix (single/multiple/dropdown) |

## Survey Configuration

Edited visually in the **SurveyEditor** of the Trial Designer. The config is serialized as SurveyJS JSON:

\`\`\`json
{
"title": "Customer Satisfaction",
"description": "Please answer the following questions",
"elements": [
  {
    "type": "radiogroup",
    "name": "question1",
    "title": "How satisfied are you?",
    "choices": ["Very satisfied", "Satisfied", "Neutral", "Dissatisfied"]
  },
  {
    "type": "rating",
    "name": "question2",
    "title": "Rate our service",
    "rateType": "stars",
    "rateMax": 5
  }
]
}
\`\`\`

## Images from CSV

1. Upload the images to the experiment. Add a CSV to the loop that contains the Survey trial, with one row for each image or set of images.
2. In **Design Survey**, open an **Image/Video Display** element. Set **Image/Video Source** to **CSV Column** and choose a column. In **Image Picker**, choose a source for each option.
3. Click **Save Survey**. The canvas and **Live Preview** use the first CSV row. Use **Run Demo** to see the images change as the trial runs through the rows.

\`\`\`csv
photo,left_photo,right_photo
face-one.png,face-two.png,face-one.png
face-two.png,face-one.png,face-two.png
\`\`\`

Assign \`photo\` to the display image and \`left_photo\` and \`right_photo\` to the two picker options. The CSV can contain uploaded filenames, experiment-relative paths such as \`img/face-one.png\`, or public HTTP(S) image URLs. Each option keeps the same response value when its image changes.

The selector uses the trial's effective CSV, including its own CSV when the trial uses one. An empty cell or a missing uploaded file leaves the image unavailable for that row. A required **Image Picker** still requires a choice when it has an available option. Return to **File** to recover the previous fixed image.

## Size on the Canvas

1. Place a **Survey** in the Visual Designer. Open **Design Survey**, add your questions, and click **Save Survey**.
2. Select the Survey on the canvas. Drag a side handle to change the width, a top or bottom handle to change the height, or a corner handle to change both. Press **Escape** to cancel an active resize or use **Undo** to revert a finished drag.
3. For an exact size, enter **Width** or **Height** in the Survey's **Parameters** panel and press **Enter**. The values use design pixels. Width accepts 280–2560 px and height accepts 160–1450 px. Click **Auto** next to a field to reset that dimension independently.

With **Auto**, the Survey uses its configured minimum width and grows with the questions up to the scene's height limit. A fixed height keeps the box at that size and lets participants scroll inside it when the questions overflow. **Screen Preview** changes how the canvas fits on screen and preserves the configured size.

## Theme Customization

Open **Design Survey → Theme Customization** and adjust **Content Scale** from 80% to 120%. It changes the default text size and spacing. The Survey box and explicit image dimensions use their own settings. **Live Preview** shows the change immediately. **Reset** returns the scale to 100% and keeps your theme colors.

Click **Save Survey** to apply the theme to the canvas. Use **Run Demo** to try answering the Survey at the selected screen size. The demo starts after the latest trial changes have been saved.

You can also customize these Survey theme colors:

| CSS Variable | Description |
|---|---|
| \`--sjs-primary-backcolor\` | Primary color |
| \`--sjs-primary-forecolor\` | Text color on primary |
| \`--sjs-font-surveytitle-color\` | Title color |
| \`--sjs-font-pagetitle-color\` | Page title color |
| \`--sjs-font-questiontitle-color\` | Question title color |

## Data Format

Each question generates a property in the response object:

\`\`\`js
// SurveyComponent with name: "rating" and question "question1"
{
SurveyComponent_1_response: {
  question1: "Satisfied",
  question2: 4
}
}
\`\`\`

To access a specific response in branching conditions:

\`\`\`js
// In evaluateCondition, the nested property is extracted:
let propValue = data["SurveyComponent_1_response"];
if (typeof propValue === "object" && propValue !== null) {
propValue = propValue["question1"]; // access specific question
}
\`\`\`

## Validation

SurveyJS handles its own validation (required, regular expressions, numeric ranges). If the survey is included in the trial-level \`require_response_components\` list, the component prevents advancing until the survey is valid.
`,
};
