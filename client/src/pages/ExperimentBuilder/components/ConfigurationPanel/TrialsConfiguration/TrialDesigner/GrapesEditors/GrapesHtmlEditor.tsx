import React, { useEffect, useRef, useState } from "react";
import juice from "juice";
import grapesjs from "grapesjs";
import "grapesjs/dist/css/grapes.min.css";
import "./grapesjs-theme.css";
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
import { readHtmlBuilderFragment, writeHtmlBuilderFragment } from "../../../../../utils/htmlBuilderFragment/format";

const EMPTY_FILES: UploadedFile[] = [];

function canvasSource(editor: ReturnType<typeof grapesjs.init>, marked: boolean) {
  return {
    html: editor.getHtml().replace(/^<body(?:\s[^>]*)?>|<\/body>$/gi, ""),
    css: editor.getCss(marked ? { avoidProtected: true, keepUnusedStyles: true } : {}) ?? "",
  };
}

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
  const grapesInstance = useRef<ReturnType<typeof grapesjs.init> | null>(null);
  const opened = useRef<{
    value: string;
    source: ReturnType<typeof canvasSource>;
    authored: ReturnType<typeof readHtmlBuilderFragment>;
    lastSaved: string;
  } | null>(null);
  const autoSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const saveIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [saveIndicator, setSaveIndicator] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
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
      if (saveIndicatorTimeoutRef.current) clearTimeout(saveIndicatorTimeoutRef.current);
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
    const source = canvasSource(editor, !!session.authored);
    if (source.html === session.source.html && source.css === session.source.css) return session.value;
    return session.authored
      ? writeHtmlBuilderFragment({
          html: source.html === session.source.html ? session.authored.html : source.html,
          css: source.css === session.source.css ? session.authored.css : source.css,
        })
      : makeGrapesHtmlPortable(juice.inlineContent(source.html, source.css));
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
        if (saveIndicatorTimeoutRef.current) clearTimeout(saveIndicatorTimeoutRef.current);
        saveIndicatorTimeoutRef.current = setTimeout(() => setSaveIndicator(false), 1500);
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : String(error));
      }
    }, 1000); // Debounce 1s to avoid heavy processing too often
  };

  const initGrapes = () => {
    const source = readHtmlBuilderFragment(value);
    // Usar grapesjs importado por npm
    grapesInstance.current = grapesjs.init({
      container: editorRef.current!,
      fromElement: false,
      height: "100%",
      width: "100%",
      storageManager: false,
      plugins: [], // Si tienes plugins npm, impórtalos arriba y agrégalos aquí
      components: source?.html ?? (value || "<div>Type or design here</div>"),
      styleManager: HTML_EDITOR_STYLE_MANAGER,
    });

    const editor = grapesInstance.current;
    if (source?.css) editor.addStyle(source.css);
    opened.current = { value, source: canvasSource(editor, !!source), authored: source, lastSaved: value };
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

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      suppressDesignerShortcuts
    >
      <div
        style={{
          width: "100vw",
          height: "100vh",
          position: "relative",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Save Indicator */}
        <div
          style={{
            opacity: saveIndicator ? 1 : 0,
            transition: "opacity 0.3s",
            color: "white",
            fontWeight: "600",
            position: "absolute",
            top: "10px",
            right: "10px",
            zIndex: 10000,
            backgroundColor: "rgba(34, 197, 94, 0.95)",
            padding: "6px 12px",
            borderRadius: "6px",
            fontSize: "12px",
            boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
            border: "1px solid white",
            pointerEvents: "none",
          }}
        >
          ✓ Saved
        </div>
        <div
          ref={editorRef}
          style={{
            flex: 1,
            minHeight: 0,
            border: "1px solid #ccc",
            borderRadius: 8,
            overflow: "hidden",
          }}
        />
        {saveError && <p role="alert" style={{ margin: "8px 16px" }}>{saveError}</p>}
        <div
          style={{
            flexShrink: 0,
            padding: "12px 16px",
            textAlign: "right",
          }}
        >
          <button
            onClick={handleSave}
            style={{
              background: "var(--gold)",
              color: "var(--text-light)",
              padding: "8px 20px",
              borderRadius: 6,
              border: "none",
              fontWeight: 600,
              cursor: "pointer",
              fontSize: 16,
              transition: "background 0.2s, color 0.2s",
            }}
            onMouseOver={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background =
                "var(--dark-gold)";
              (e.currentTarget as HTMLButtonElement).style.color =
                "var(--text-light)";
            }}
            onMouseOut={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background =
                "var(--gold)";
              (e.currentTarget as HTMLButtonElement).style.color =
                "var(--text-light)";
            }}
          >
            Save HTML
          </button>
        </div>
      </div>
      {/* GrapesJS CSS already imported locally */}
    </Modal>
  );
};

export default GrapesHtmlEditor;
