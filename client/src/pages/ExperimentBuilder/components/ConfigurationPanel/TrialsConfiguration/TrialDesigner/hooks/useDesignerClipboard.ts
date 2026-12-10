import {
  normalizeComponents,
  projectComponents,
} from "./useDesignerComponents";
import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";
import {
  buildPastedComponents,
  cloneTrialComponents,
  getSelectedTrialComponents,
} from "../designerComponentClipboard";
import type { TrialComponent } from "../types";

const MAX_HISTORY_ENTRIES = 80;

interface Args {
  autoSaveComponents: (components: TrialComponent[]) => void;
  canvasHeight: number;
  canvasWidth: number;
  componentsRef: React.MutableRefObject<TrialComponent[]>;
  isOpen: boolean;
  selectedIds: string[];
  setComponents: React.Dispatch<React.SetStateAction<TrialComponent[]>>;
  setEditingTextId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  toJsPsychCoords: (x: number, y: number) => { x: number; y: number };
}

export function useDesignerClipboard({
  autoSaveComponents,
  canvasHeight,
  canvasWidth,
  componentsRef,
  isOpen,
  selectedIds,
  setComponents,
  setEditingTextId,
  setSelectedIds,
  toJsPsychCoords,
}: Args) {
  const clipboardComponentsRef = useRef<TrialComponent[]>([]);
  const historyRef = useRef<TrialComponent[][]>([]);
  const redoRef = useRef<TrialComponent[][]>([]);
  const pasteCountRef = useRef(0);
  const [clipboardCount, setClipboardCount] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    clipboardComponentsRef.current = [];
    historyRef.current = [];
    redoRef.current = [];
    pasteCountRef.current = 0;
    setClipboardCount(0);
    setHistoryCount(0);
    setRedoCount(0);
  }, [isOpen]);

  const pushHistory = useCallback(
    // H-02: el registro de una entrada y la invalidación de la rama de Redo
    // son operaciones separadas. Una mutación nueva invalida Redo; una
    // operación de Redo registra historia SIN destruir su propia pila.
    (snapshot = componentsRef.current, invalidateRedo = true) => {
      historyRef.current = [
        ...historyRef.current,
        normalizeComponents(cloneTrialComponents(snapshot), {
          width: canvasWidth,
          height: canvasHeight,
        }),
      ].slice(-MAX_HISTORY_ENTRIES);
      if (invalidateRedo) {
        redoRef.current = [];
        setRedoCount(0);
      }
      setHistoryCount(historyRef.current.length);
    },
    [canvasWidth, canvasHeight],
  );

  const setWithHistory = useCallback(
    (value: React.SetStateAction<TrialComponent[]>, autoSave: boolean) => {
      const previous = componentsRef.current;
      const next = typeof value === "function" ? value(previous) : value;
      if (next === previous) return;
      pushHistory(previous);
      componentsRef.current = next;
      setComponents(next);
      if (autoSave) autoSaveComponents(next);
    },
    [autoSaveComponents, pushHistory, setComponents],
  );

  const setComponentsWithHistory = useCallback(
    (value: React.SetStateAction<TrialComponent[]>) =>
      setWithHistory(value, false),
    [setWithHistory],
  );
  const setComponentsWithHistoryAndAutoSave = useCallback(
    (value: React.SetStateAction<TrialComponent[]>) =>
      setWithHistory(value, true),
    [setWithHistory],
  );

  const copySelectedComponents = useCallback(() => {
    if (selectedIds.length === 0) return false;
    const selected = getSelectedTrialComponents(
      componentsRef.current,
      selectedIds,
    );
    if (selected.length === 0) return false;
    clipboardComponentsRef.current = normalizeComponents(
      cloneTrialComponents(selected),
      { width: canvasWidth, height: canvasHeight },
    );
    pasteCountRef.current = 0;
    setClipboardCount(selected.length);
    return true;
  }, [selectedIds, canvasWidth, canvasHeight]);

  const deleteSelectedComponents = useCallback(() => {
    if (selectedIds.length === 0) return false;
    const ids = new Set(selectedIds);
    const previous = componentsRef.current;
    const next = previous.filter((component) => !ids.has(component.id));
    if (next.length === previous.length) return false;
    pushHistory(previous);
    componentsRef.current = next;
    setComponents(next);
    setSelectedIds([]);
    setEditingTextId(null);
    autoSaveComponents(next);
    return true;
  }, [autoSaveComponents, pushHistory, selectedIds, setComponents]);

  const pasteClipboardComponents = useCallback(
    (pasteAt?: { x: number; y: number }) => {
      if (clipboardComponentsRef.current.length === 0) return false;
      pasteCountRef.current += 1;
      const previous = componentsRef.current;
      const pasted = buildPastedComponents({
        clipboardComponents: projectComponents(clipboardComponentsRef.current, {
          width: canvasWidth,
          height: canvasHeight,
        }),
        existingComponents: previous,
        canvasWidth,
        canvasHeight,
        toJsPsychCoords,
        pasteAt,
        pasteCount: pasteCountRef.current,
      });
      /* v8 ignore start -- empty clipboard is guarded above. */
      if (pasted.length === 0) return false;
      /* v8 ignore stop */
      const next = [...previous, ...pasted];
      pushHistory(previous);
      componentsRef.current = next;
      setComponents(next);
      setSelectedIds(pasted.map((component) => component.id));
      setEditingTextId(null);
      autoSaveComponents(next);
      return true;
    },
    [
      autoSaveComponents,
      canvasHeight,
      canvasWidth,
      pushHistory,
      toJsPsychCoords,
      setComponents,
    ],
  );

  const cutSelectedComponents = useCallback(() => {
    if (!copySelectedComponents()) return false;
    return deleteSelectedComponents();
  }, [copySelectedComponents, deleteSelectedComponents]);

  const selectAllComponents = useCallback(() => {
    const ids = componentsRef.current.map((component) => component.id);
    if (ids.length === 0) return false;
    setSelectedIds(ids);
    setEditingTextId(null);
    return true;
  }, []);

  const undoLastChange = useCallback(() => {
    const previous = historyRef.current.pop();
    if (!previous) return false;
    // La rama de redo guarda el estado deshecho para recuperarlo después.
    redoRef.current = [
      ...redoRef.current,
      normalizeComponents(cloneTrialComponents(componentsRef.current), {
        width: canvasWidth,
        height: canvasHeight,
      }),
    ].slice(-MAX_HISTORY_ENTRIES);
    setRedoCount(redoRef.current.length);
    const restored = projectComponents(cloneTrialComponents(previous), {
      width: canvasWidth,
      height: canvasHeight,
    });
    historyRef.current = [...historyRef.current];
    setHistoryCount(historyRef.current.length);
    componentsRef.current = restored;
    setComponents(restored);
    setSelectedIds((ids) => {
      const restoredIds = new Set(restored.map((component) => component.id));
      return ids.filter((id) => restoredIds.has(id));
    });
    setEditingTextId(null);
    autoSaveComponents(restored);
    return true;
  }, [autoSaveComponents, canvasWidth, canvasHeight, setComponents]);

  const redoLastChange = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return false;
    // Registrar la entrada sin invalidar las acciones de Redo pendientes.
    pushHistory(componentsRef.current, false);
    const restored = projectComponents(cloneTrialComponents(next), {
      width: canvasWidth,
      height: canvasHeight,
    });
    redoRef.current = [...redoRef.current];
    setRedoCount(redoRef.current.length);
    componentsRef.current = restored;
    setComponents(restored);
    setEditingTextId(null);
    autoSaveComponents(restored);
    return true;
  }, [autoSaveComponents, canvasWidth, canvasHeight, pushHistory, setComponents]);

  return {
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
  };
}
