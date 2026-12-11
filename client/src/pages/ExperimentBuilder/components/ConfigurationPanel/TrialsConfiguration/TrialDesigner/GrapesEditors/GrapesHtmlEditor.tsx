import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import juice from "juice";
import grapesjs from "grapesjs";
import "grapesjs/dist/css/grapes.min.css";
import "./grapesjs-theme.css";
import "./GrapesHtmlEditor/htmlEditor.css";
import Modal from "../../ParameterMapper/Modal";
import { makeGrapesHtmlPortable } from "./portableHtml";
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
  writeHtmlBuilderFragment,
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

const EMPTY_FILES: UploadedFile[] = [];
const CodePanel = lazy(() => import("./GrapesHtmlEditor/CodePanel"));
const emptySource: HtmlBuilderSource = { html: "", css: "" };

interface GrapesHtmlEditorProps {
  isOpen: boolean;
  onClose: () => void;
  value?: string;
  onChange: (html: string) => void;
  onAutoSave?: (html: string) => void;
  title?: string;
  uploadedFiles?: readonly UploadedFile[];
}

const GrapesHtmlEditor: React.FC<GrapesHtmlEditorProps> = ({
  isOpen,
  onClose,
  value = "",
  onChange,
  onAutoSave,
  title = "Visual HTML Editor (GrapesJS)",
  uploadedFiles = EMPTY_FILES,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const codeButton = useRef<HTMLButtonElement>(null);
  const grapesInstance = useRef<ReturnType<typeof grapesjs.init> | null>(null);
  const opened = useRef<{
    value: string;
    source: ReturnType<typeof canvasSource>;
    lastSaved: string;
  } | null>(null);
  const autoSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const saveIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [saveIndicator, setSaveIndicator] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [codeSource, setCodeSource] = useState<HtmlBuilderSource>();
  const experimentID = useExperimentID();
  const resolveImage = useRef(createHtmlImageResolver([]));
  const canvasImages = useRef<ReturnType<
    typeof createCanvasImageProjection
  > | null>(null);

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
    setCodeSource(undefined);
    try {
      initGrapes();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
    // Cleanup on close
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
      if (saveIndicatorTimeoutRef.current)
        clearTimeout(saveIndicatorTimeoutRef.current);
      canvasImages.current?.dispose();
      canvasImages.current = null;
      grapesInstance.current?.destroy();
      grapesInstance.current = null;
      opened.current = null;
    };
    // eslint-disable-next-line
  }, [isOpen]);

  const getProcessedHtml = () => {
    const editor = grapesInstance.current;
    const session = opened.current;
    if (!editor || !session) return undefined;
    const accepted = getAcceptedCode(editor);
    if (accepted) return writeHtmlBuilderFragment(readCode(editor, accepted));
    const source = canvasSource(editor, false);
    if (
      source.html === session.source.html &&
      source.css === session.source.css
    )
      return session.value;
    return makeGrapesHtmlPortable(juice.inlineContent(source.html, source.css));
  };

  const triggerAutoSave = () => {
    if (!onAutoSave) return;
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }

    autoSaveTimeoutRef.current = setTimeout(() => {
      const session = opened.current;
      if (!session) return;
      try {
        const html = getProcessedHtml();
        setSaveError(null);
        if (html === undefined || html === session.lastSaved) return;
        onAutoSave(html);
        session.lastSaved = html;
        setSaveIndicator(true);
        if (saveIndicatorTimeoutRef.current)
          clearTimeout(saveIndicatorTimeoutRef.current);
        saveIndicatorTimeoutRef.current = setTimeout(
          () => setSaveIndicator(false),
          1500,
        );
      } catch (error) {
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
      components: source?.html ?? (value || "<div>Type or design here</div>"),
      styleManager: HTML_EDITOR_STYLE_MANAGER,
      parser: { optionsHtml: htmlParserOptions },
      ...(source ? { avoidInlineStyle: false, forceClass: false } : {}),
    });

    const editor = grapesInstance.current;
    if (source?.css) editor.addStyle(source.css);
    trackCode(editor, source);
    opened.current = {
      value,
      source: canvasSource(editor, !!source),
      lastSaved: value,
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
    registerHtmlBlocks(grapesInstance.current.BlockManager);

    // Hook events for autosave
    grapesInstance.current.on("update", triggerAutoSave);
  };

  const handleSave = () => {
    try {
      const html = getProcessedHtml();
      if (html === undefined) return;
      const session = opened.current;
      if (html !== session?.value || html !== session.lastSaved) onChange(html);
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
  };

  const emptyCanvas = (editor: ReturnType<typeof grapesjs.init>) => {
    const session = opened.current;
    if (!session || session.value || getAcceptedCode(editor)) return false;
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
      onClose={codeSource ? closeCode : onClose}
      title={title}
      suppressDesignerShortcuts
    >
      <div className="expbuilder-html-editor">
        <div className="expbuilder-html-editor__visual" inert={!!codeSource}>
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
              Save HTML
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
