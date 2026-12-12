import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import grapesjs from "grapesjs";
import "grapesjs/dist/css/grapes.min.css";
import "./grapesjs-theme.css";
import "./GrapesHtmlEditor/htmlEditor.css";
import Modal from "../../ParameterMapper/Modal";
import { HTML_EDITOR_STYLE_MANAGER } from "./GrapesHtmlEditor/editorConfig";
import { registerHtmlBlocks } from "./GrapesHtmlEditor/registerBlocks";
import { applyRuntimeCanvasContext } from "./GrapesHtmlEditor/runtimeCanvas";
import { createCanvasImageProjection } from "./GrapesHtmlEditor/canvasImages";
import { useExperimentID } from "../../../../../hooks/useExperimentID";
import { createHtmlImageResolver } from "../../../../../utils/htmlImageReferences";
import { resolveMediaPreviewUrl } from "../../../../../utils/resolveMediaPreviewUrl";
import type { UploadedFile } from "../../../../../utils/codegen/types";
import {
  readHtmlBuilderFragment,
  type HtmlBuilderSource,
} from "../../../../../utils/htmlBuilderFragment/format";
import {
  applyCode,
  canvasSource,
  getAcceptedCode,
  htmlParserOptions,
  readCode,
  trackCode,
  type CodeMode,
} from "./GrapesHtmlEditor/codeTransaction";
import { saveCanvas, type HtmlSaveSession, type SaveHtml } from "./GrapesHtmlEditor/saveCanvas";
import { BUTTON_EDITOR_STYLE_MANAGER, DEFAULT_BUTTON_TEMPLATE } from "./GrapesButtonEditor/editorConfig";
import { registerButtonBlocks } from "./GrapesButtonEditor/registerBlocks";
import { registerResponseBlocks, registerResponseComponents } from "./responseBlocks";

const CodePanel = lazy(() => import("./GrapesHtmlEditor/CodePanel"));
const EMPTY_FILES: UploadedFile[] = [];
const emptySource: HtmlBuilderSource = { html: "", css: "" };
interface GrapesHtmlEditorProps {
  isOpen: boolean;
  onClose: () => void;
  value?: string;
  onChange: SaveHtml;
  autoSave?: boolean;
  onAutoSave?: SaveHtml;
  buttonMode?: boolean;
  title?: string;
  uploadedFiles?: readonly UploadedFile[];
}

const GrapesHtmlEditor: React.FC<GrapesHtmlEditorProps> = ({
  isOpen,
  onClose,
  value = "",
  onChange,
  autoSave = false,
  onAutoSave,
  buttonMode = false,
  title = "Visual HTML Editor (GrapesJS)",
  uploadedFiles = EMPTY_FILES,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const codeButton = useRef<HTMLButtonElement>(null);
  const grapesInstance = useRef<ReturnType<typeof grapesjs.init> | null>(null);
  const opened = useRef<HtmlSaveSession | null>(null);
  const autoSaveTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const saveOptions = useRef({ autoSave, onChange, onAutoSave });
  const [saveIndicator, setSaveIndicator] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [codeSource, setCodeSource] = useState<HtmlBuilderSource>();
  const experimentID = useExperimentID();
  const resolveImage = useRef(createHtmlImageResolver([]));
  const canvasImages = useRef<ReturnType<
    typeof createCanvasImageProjection
  > | null>(null);

  useLayoutEffect(() => {
    saveOptions.current = { autoSave, onChange, onAutoSave };
  }, [autoSave, onChange, onAutoSave]);

  useLayoutEffect(
    () => () => {
      opened.current = null;
      cancelAutoSave();
    },
    [isOpen],
  );

  useEffect(() => {
    resolveImage.current = createHtmlImageResolver(
      uploadedFiles,
      undefined,
      (url) => resolveMediaPreviewUrl(url, { experimentID }),
    );
    canvasImages.current?.refresh();
  }, [experimentID, uploadedFiles]);

  useEffect(() => {
    if (!isOpen) return;
    setSaveError(null);
    setSaveIndicator(false);
    setSaving(false);
    setCodeSource(undefined);
    try {
      initGrapes();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
    return () => {
      if (saveIndicatorTimeoutRef.current)
        clearTimeout(saveIndicatorTimeoutRef.current);
      canvasImages.current?.dispose();
      canvasImages.current = null;
      const editor = grapesInstance.current;
      grapesInstance.current = null;
      editor?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  function cancelAutoSave() {
    clearTimeout(autoSaveTimeoutRef.current);
    autoSaveTimeoutRef.current = undefined;
  }

  const save = async (session: HtmlSaveSession, automatic = false) => {
    while (session.pending && opened.current === session) {
      await session.pending.catch(() => {});
    }
    const editor = grapesInstance.current;
    if (!editor || opened.current !== session) return false;
    const { onChange, onAutoSave } = saveOptions.current;
    return saveCanvas(editor, session, (automatic && onAutoSave) || onChange);
  };
  const triggerAutoSave = () => {
    if (!opened.current || !saveOptions.current.autoSave) return;
    cancelAutoSave();
    autoSaveTimeoutRef.current = setTimeout(async () => {
      autoSaveTimeoutRef.current = undefined;
      const session = opened.current;
      if (!session) return;
      try {
        const changed = await save(session, true);
        if (opened.current !== session || !changed) return;
        setSaveError(null);
        setSaveIndicator(true);
        if (saveIndicatorTimeoutRef.current)
          clearTimeout(saveIndicatorTimeoutRef.current);
        saveIndicatorTimeoutRef.current = setTimeout(
          () => setSaveIndicator(false),
          1500,
        );
      } catch (error) {
        if (opened.current === session)
          setSaveError(error instanceof Error ? error.message : String(error));
      }
    }, 1000); // Debounce 1s to avoid heavy processing too often
  };
  const initGrapes = () => {
    const source = readHtmlBuilderFragment(value);
    grapesInstance.current = grapesjs.init({
      container: editorRef.current!,
      fromElement: false,
      height: "100%",
      width: "100%",
      storageManager: false,
      undoManager: { trackSelection: false },
      components: source?.html ?? (value || (buttonMode ? DEFAULT_BUTTON_TEMPLATE : "<div>Type or design here</div>")),
      styleManager: buttonMode ? BUTTON_EDITOR_STYLE_MANAGER : HTML_EDITOR_STYLE_MANAGER,
      parser: { optionsHtml: htmlParserOptions },
      plugins: [registerResponseComponents],
      ...(source ? { avoidInlineStyle: false, forceClass: false } : {}),
    });

    const editor = grapesInstance.current;
    if (source?.css) editor.addStyle(source.css);
    trackCode(editor, source);
    opened.current = {
      value,
      source: canvasSource(editor, !!source),
      lastSaved: value,
      buttonMode,
    };
    const projection = createCanvasImageProjection((value, field) =>
      resolveImage.current(value, field),
    );
    canvasImages.current = projection;
    const projectCanvas = () =>
      projection.setDocument(editor.Canvas.getDocument?.() ?? undefined);
    const applyCanvasContext = () => {
      applyRuntimeCanvasContext(editor);
      projectCanvas();
    };
    grapesInstance.current.on("load", applyCanvasContext);
    grapesInstance.current.on("canvas:frame:load:body", projectCanvas);
    applyCanvasContext();
    if (buttonMode) registerButtonBlocks(editor.BlockManager);
    else registerHtmlBlocks(editor.BlockManager);
    registerResponseBlocks(editor);

    editor.on("update", () => {
      if (grapesInstance.current === editor) triggerAutoSave();
    });
  };
  const handleSave = async () => {
    const session = opened.current;
    if (!session || saving) return;
    cancelAutoSave();
    setSaving(true);
    try {
      await save(session);
      if (opened.current === session) closeEditor();
    } catch (error) {
      if (opened.current === session)
        setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      if (opened.current === session) setSaving(false);
    }
  };
  const closeEditor = () => {
    cancelAutoSave();
    onClose();
  };
  const emptyCanvas = (editor: ReturnType<typeof grapesjs.init>) => {
    const session = opened.current;
    if (!session || session.buttonMode || session.value || getAcceptedCode(editor)) return false;
    const current = canvasSource(editor, false);
    return (
      current.html === session.source.html && current.css === session.source.css
    );
  };
  const openCode = () => {
    const editor = grapesInstance.current;
    if (editor)
      setCodeSource(emptyCanvas(editor) ? emptySource : readCode(editor));
  };
  const closeCode = () => {
    setCodeSource(undefined);
    requestAnimationFrame(() => codeButton.current?.focus());
  };

  const applyDraft = (source: HtmlBuilderSource, mode: CodeMode) => {
    const editor = grapesInstance.current;
    if (!editor) return;
    applyCode(editor, source, mode, emptyCanvas(editor));
    closeCode();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={codeSource ? closeCode : closeEditor}
      title={title}
      suppressDesignerShortcuts
    >
      <div className="expbuilder-html-editor">
        <div className="expbuilder-html-editor__visual" inert={!!codeSource || saving}>
          {saveIndicator && (
            <div className="expbuilder-html-editor__saved" role="status">
              Saved
            </div>
          )}
          <div ref={editorRef} className="expbuilder-html-editor__canvas" />
          {saveError && (
            <p role="alert" className="expbuilder-html-editor__error">
              {saveError}
            </p>
          )}
          <div className="expbuilder-html-editor__actions">
            <button type="button" ref={codeButton} onClick={openCode}>
              HTML/CSS
            </button>
            <button
              type="button"
              className="expbuilder-html-editor__primary"
              onClick={handleSave}
            >
              {buttonMode ? "Save Button" : "Save HTML"}
            </button>
          </div>
        </div>
        {codeSource && (
          <Suspense
            fallback={
              <div className="expbuilder-html-code" role="status">
                Loading code editor…
              </div>
            }
          >
            <CodePanel
              source={codeSource}
              onApply={applyDraft}
              onCancel={closeCode}
            />
          </Suspense>
        )}
      </div>
    </Modal>
  );
};
export default GrapesHtmlEditor;
