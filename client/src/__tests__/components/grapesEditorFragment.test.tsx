import { act, fireEvent, render, screen } from "@testing-library/react";
import grapesjs from "grapesjs";
import { expect, it, vi } from "vitest";
import GrapesHtmlEditor from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/GrapesEditors/GrapesHtmlEditor";
import {
  readHtmlBuilderFragment,
  writeHtmlBuilderFragment,
} from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import { createEditorMock, mockNextEditor } from "./grapesEditors/testHarness";

it("reopens a marked document without saving it and retains the stylesheet after edits", () => {
  vi.useFakeTimers();
  try {
    const source = {
      html: '<p class="card">Original</p>',
      css: ".card:hover { color: red }",
    };
    const saved = writeHtmlBuilderFragment(source);
    const editor = createEditorMock();
    editor.getHtml.mockReturnValue(`<body>${source.html}</body>`);
    editor.getCss.mockReturnValue(source.css);
    mockNextEditor(editor);
    const onAutoSave = vi.fn();
    const onChange = vi.fn();
    render(
      <GrapesHtmlEditor
        isOpen
        value={saved}
        onAutoSave={onAutoSave}
        onChange={onChange}
        onClose={vi.fn()}
      />,
    );
    expect(grapesjs.init).toHaveBeenCalledWith(
      expect.objectContaining({ components: source.html }),
    );
    expect(editor.addStyle).toHaveBeenCalledWith(source.css);
    act(() => {
      editor.handlers.update();
      vi.advanceTimersByTime(1000);
    });
    expect(onAutoSave).not.toHaveBeenCalled();
    editor.getHtml.mockReturnValue('<body><p class="card">Edited</p></body>');
    fireEvent.click(screen.getByRole("button", { name: "Save HTML" }));
    expect(readHtmlBuilderFragment(onChange.mock.calls[0][0])).toEqual({
      ...source,
      html: '<p class="card">Edited</p>',
    });
  } finally {
    vi.useRealTimers();
  }
});
