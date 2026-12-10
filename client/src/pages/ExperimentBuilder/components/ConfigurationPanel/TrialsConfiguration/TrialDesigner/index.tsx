import React, { useState, useRef, useCallback } from "react";
import Konva from "konva";
import { useComponentMetadata } from "../hooks/useComponentMetadata";
import { TrialComponent, KonvaTrialDesignerProps } from "./types";
import useConfigComponents from "./useConfigFromComponents";
import type { CanvasContextMenuState } from "./CanvasContextMenu";
import { CanvasGuide } from "./editorGuides";
import { getDefaultConfig } from "./utils/getDefaultConfig";
import TrialDesignerLayout from "./components/TrialDesignerLayout";
import { useDesignerClipboard } from "./hooks/useDesignerClipboard";
import { useDesignerKeyboard } from "./hooks/useDesignerKeyboard";
import { useDesignerPanels } from "./hooks/useDesignerPanels";
import { useDesignerLifecycle } from "./hooks/useDesignerLifecycle";
import { useDesignerActions } from "./hooks/useDesignerActions";
import { useComponentSelection } from "./hooks/useComponentSelection";
import { useDesignerViewport } from "./hooks/useDesignerViewport";
import { useDesignerComponents } from "./hooks/useDesignerComponents";
import { useDesignerPersistence } from "./hooks/useDesignerPersistence";
import { relativeCoordinates } from "../../../../../../../../shared/dynamic-layout/geometry";
import { DESIGN_SIZE } from "../../../../../../../../shared/dynamic-layout/scene";
import useExperimentAppearance from "../../../../hooks/useExperimentAppearance";

const KonvaTrialDesigner: React.FC<KonvaTrialDesignerProps> = ({
  isOpen,
  onClose,
  isAutoSaving,
  onSave,
  onAutoSave,
  columnMapping,
  csvColumns,
  csvPreviewRow,
  uploadedFiles = [],
}) => {
  const { selectedId, selectedIds, setSelectedId, setSelectedIds } =
    useComponentSelection();
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [activeGuides, setActiveGuides] = useState<CanvasGuide[]>([]);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(
    null,
  );
  const { appearance } = useExperimentAppearance();
  const { previewViewport, setPreviewViewport } = useDesignerViewport();
  const { components, setComponents } = useDesignerComponents();
  const { isDemoRunning, scheduleAutosave, ...persistence } = useDesignerPersistence(isOpen, onSave, onAutoSave);
  const [gridEnabled, setGridEnabled] = useState(true);

  const stageRef = useRef<Konva.Stage>(null);
  const componentsRef = useRef<TrialComponent[]>([]);

  const selectedComponent = components.find((c) => c.id === selectedId);
  const { metadata: componentMetadata, loading: metadataLoading } =
    useComponentMetadata(selectedComponent?.type || null);

  const CANVAS_WIDTH = DESIGN_SIZE.width;
  const CANVAS_HEIGHT = DESIGN_SIZE.height;
  const {
    canvasContainerRef,
    fromJsPsychCoords,
    isResizingLeft,
    isResizingRight,
    leftPanelWidth,
    rightPanelWidth,
    setLeftPanelWidth,
    setRightPanelWidth,
    setShowLeftPanel,
    setShowRightPanel,
    showLeftPanel,
    showRightPanel,
    stageScale,
    viewportWidth,
    viewportHeight,
  } = useDesignerPanels(previewViewport, isOpen);

  const toJsPsychCoords = useCallback(
    (x: number, y: number) => relativeCoordinates(x, y, DESIGN_SIZE),
    [],
  );

  const generateConfigFromComponents = useConfigComponents({
    toJsPsychCoords,
    columnMapping,
  });

  const autoSaveComponents = useCallback(
    (nextComponents: TrialComponent[]) => {
      scheduleAutosave?.(generateConfigFromComponents(nextComponents));
    },
    [generateConfigFromComponents, scheduleAutosave],
  );

  const {
    clipboardCount,
    copySelectedComponents,
    cutSelectedComponents,
    deleteSelectedComponents,
    historyCount,
    pasteClipboardComponents,
    pushHistory,
    redoCount,
    redoLastChange,
    selectAllComponents,
    setComponentsWithHistory,
    setComponentsWithHistoryAndAutoSave,
    undoLastChange,
  } = useDesignerClipboard({
    autoSaveComponents,
    canvasHeight: CANVAS_HEIGHT,
    canvasWidth: CANVAS_WIDTH,
    componentsRef,
    isOpen,
    selectedIds,
    setComponents,
    setEditingTextId,
    setSelectedIds,
    toJsPsychCoords,
  });

  useDesignerLifecycle({
    canvasHeight: CANVAS_HEIGHT,
    canvasWidth: CANVAS_WIDTH,
    columnMapping,
    components,
    componentsRef,
    editingTextId,
    fromJsPsychCoords,
    isOpen,
    selectedId,
    setActiveGuides,
    setComponents,
    setContextMenu,
    setEditingTextId,
    setSelectedId,
    setSelectedIds,
  });

  const actions = useDesignerActions({
    isOpen: isOpen && !isDemoRunning,
    gridEnabled,
    stageScale,
    previewViewport: DESIGN_SIZE,
    components,
    editingTextId,
    generateConfig: generateConfigFromComponents,
    onAutoSave: scheduleAutosave,
    pushHistory,
    selectedId,
    selectedIds,
    setActiveGuides,
    setComponents,
    setComponentsWithHistory,
    setContextMenu,
    setEditingTextId,
    setSelectedId,
    setSelectedIds,
    stageRef,
    toJsPsychCoords,
    uploadedFiles,
  });

  useDesignerKeyboard({
    contextMenu,
    copy: copySelectedComponents,
    cut: cutSelectedComponents,
    del: deleteSelectedComponents,
    editingTextId,
    isDemoRunning,
    isOpen,
    onClose,
    paste: pasteClipboardComponents,
    redo: redoLastChange,
    selectAll: selectAllComponents,
    setContextMenu,
    setEditingTextId,
    undo: undoLastChange,
  });

  return (
    <TrialDesignerLayout
      modalProps={{ isOpen, onClose }}
      toolbarProps={{
        gridEnabled,
        onToggleGrid: () => setGridEnabled((enabled) => !enabled),
        previewViewport,
        setPreviewViewport,
        stageScale,
        isDemoRunning,
        onRunDemo: persistence.runDemo,
        onStopDemo: persistence.stopDemo,
        isStartingDemo: persistence.isStartingDemo,
      }}
      isDemoRunning={isDemoRunning}
      saveError={persistence.saveError}
      previewProps={{
        uploadedFiles,
        previewViewport,
        autoStart: true,
      }}
      sidebarProps={{
        setLeftPanelWidth,
        leftPanelWidth,
        showLeftPanel,
        setShowLeftPanel,
        isResizingLeft,
        isOpen,
        CANVAS_WIDTH,
        CANVAS_HEIGHT,
        toJsPsychCoords,
        setComponents: setComponentsWithHistoryAndAutoSave,
        getDefaultConfig,
        selectedId,
        selectedIds,
        setSelectedId,
        setSelectedIds,
        components,
      }}
      canvasProps={{
        onCanvasPointerDown: actions.onCanvasPointerDown,
        gridEnabled,
        onCanvasDragStart: actions.onCanvasDragStart,
        onCanvasDragEnd: actions.onCanvasDragEnd,
        onCanvasDragCancel: actions.onCanvasDragCancel,
        canvasContainerRef,
        CANVAS_HEIGHT,
        CANVAS_WIDTH,
        stageScale,
        viewportWidth,
        viewportHeight,
        stageRef,
        selectedId,
        onDrop: actions.onDrop,
        setSelectedId,
        components,
        uploadedFiles,
        activeGuides,
        csvPreviewRow,
        onGuidesChange: setActiveGuides,
        editingTextId,
        onCommitTextEdit: actions.commitTextEdit,
        onCancelTextEdit: () => setEditingTextId(null),
        onCanvasContextMenu: actions.handleCanvasContextMenu,
        onRenderComponent: actions.onRenderComponent,
        previewViewport,
        appearance,
      }}
      showRightPanel={showRightPanel}
      setShowRightPanel={setShowRightPanel}
      mapperProps={{
        rightPanelWidth,
        selectedId,
        selectedComponent,
        metadataLoading,
        componentMetadata,
        components,
        setComponents,
        fromJsPsychCoords,
        canvasWidth: CANVAS_WIDTH,
        onAutoSave: scheduleAutosave,
        generateConfigFromComponents,
        onRecordHistory: pushHistory,
        isResizingRight,
        setShowRightPanel,
        setRightPanelWidth,
        csvColumns,
        csvPreviewRow,
        uploadedFiles,
      }}
      contextMenuProps={{
        state: contextMenu,
        canCopy: selectedIds.length > 0,
        canPaste: clipboardCount > 0,
        canRedo: redoCount > 0,
        canUndo: historyCount > 0,
        hasComponents: components.length > 0,
        onCopy: copySelectedComponents,
        onCut: cutSelectedComponents,
        onPaste: () =>
          pasteClipboardComponents(
            contextMenu
              ? { x: contextMenu.canvasX, y: contextMenu.canvasY }
              : undefined,
          ),
        onDelete: deleteSelectedComponents,
        onSelectAll: selectAllComponents,
        onRedo: redoLastChange,
        onUndo: undoLastChange,
        onClose: () => setContextMenu(null),
      }}
      actionProps={{
        onAutoSave,
        onClose,
        isAutoSaving,
        generateConfigFromComponents,
        onSave: persistence.saveTrial,
        components,
      }}
    />
  );
};

export default KonvaTrialDesigner;
