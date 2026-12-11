import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import ParameterMapper, { type ColumnMappingEntry } from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/ParameterMapper";
import { writeHtmlBuilderFragment } from "../../pages/ExperimentBuilder/utils/htmlBuilderFragment/format";
import { createEditorMock, mockNextEditor } from "./grapesEditors/testHarness";

const fragment = (label: string) =>
  writeHtmlBuilderFragment({ html: `<p>${label}</p>`, css: "p { opacity: .5 }" });

function Harness({ onSave }: {
  onSave: (key: string, value: unknown) => void | Promise<boolean>;
}) {
  const [mapping, setMapping] = useState<Record<string, ColumnMappingEntry>>({
    stimulus: { source: "typed", value: fragment("Stimulus") },
    pages: { source: "typed", value: [fragment("First"), "<p>Second</p>"] },
  });
  return (
    <ParameterMapper
      parameters={[
        { key: "stimulus", label: "Stimulus", type: "html_string" },
        { key: "pages", label: "Pages", type: "html_string_array" },
      ]}
      columnMapping={mapping}
      setColumnMapping={setMapping}
      csvColumns={[]}
      pluginName="plugin-instructions"
      onSave={onSave}
    />
  );
}

it("cancels closed HTML edits and saves only the first item of a different HTML field", async () => {
  vi.useFakeTimers();
  try {
    const onSave = vi.fn();
    const stimulus = createEditorMock();
    stimulus.getHtml.mockReturnValue("<p>Stimulus</p>");
    stimulus.getCss.mockReturnValue("p { opacity: .5 }");
    mockNextEditor(stimulus);
    render(<Harness onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit", exact: true }));
    stimulus.getHtml.mockReturnValue("<p>Discard this</p>");
    act(() => stimulus.handlers.update());
    fireEvent.keyDown(document, { key: "Escape" });

    const pages = createEditorMock();
    pages.getHtml.mockReturnValue("<p>First</p>");
    pages.getCss.mockReturnValue("p { opacity: .5 }");
    mockNextEditor(pages);
    fireEvent.click(screen.getByRole("button", { name: "Edit HTML Array" }));
    act(() => vi.advanceTimersByTime(1200));
    expect(onSave).not.toHaveBeenCalled();

    pages.getHtml.mockReturnValue("<p>Updated</p>");
    await act(async () => {
      pages.handlers.update();
      vi.advanceTimersByTime(1000);
    });
    expect(onSave).toHaveBeenCalledExactlyOnceWith("pages", {
      source: "typed",
      value: [fragment("Updated"), "<p>Second</p>"],
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save HTML" })));
    act(() => vi.advanceTimersByTime(1200));
    expect(onSave).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("retries an unsuccessful autosave when Save HTML is clicked while it is pending", async () => {
  vi.useFakeTimers();
  try {
    let finishAutosave!: (success: boolean) => void;
    const firstSave = new Promise<boolean>((resolve) => { finishAutosave = resolve; });
    const onSave = vi.fn().mockReturnValueOnce(firstSave).mockResolvedValue(true);
    const editor = createEditorMock();
    editor.getHtml.mockReturnValue("<p>Stimulus</p>");
    editor.getCss.mockReturnValue("p { opacity: .5 }");
    mockNextEditor(editor);
    render(<Harness onSave={onSave} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit", exact: true }));
    editor.getHtml.mockReturnValue("<p>Edited stimulus</p>");
    await act(async () => {
      editor.handlers.update();
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Save HTML" }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith("stimulus", {
      source: "typed",
      value: fragment("Edited stimulus"),
    });

    await act(async () => finishAutosave(false));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1]).toEqual(onSave.mock.calls[0]);
    expect(screen.queryByRole("button", { name: "Save HTML" })).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
