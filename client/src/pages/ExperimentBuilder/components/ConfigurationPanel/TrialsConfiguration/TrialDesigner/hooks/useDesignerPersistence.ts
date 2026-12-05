import { useEffect, useRef, useState } from "react";
import type { ColumnMapping } from "../../../types";
import type { KonvaTrialDesignerProps } from "../types";

type Save = KonvaTrialDesignerProps["onSave"];

export function useDesignerPersistence(
  isOpen: boolean,
  onSave: Save,
  onAutoSave?: Save,
) {
  const pending = useRef<{ config: ColumnMapping; save: Save } | null>(null);
  const lastWrite = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const starting = useRef(false);
  const openCycle = useRef(0);
  const [isStartingDemo, setIsStartingDemo] = useState(false);
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    openCycle.current++;
    if (!isOpen) {
      setIsDemoRunning(false);
      setSaveError(null);
    }
  }, [isOpen]);

  const enqueue = (save: Save, config: ColumnMapping) => {
    const write = lastWrite.current
      .catch(() => {})
      .then(async () => {
        if ((await save(config)) === false)
          throw new Error("Trial save failed");
      });
    lastWrite.current = write;
    return write;
  };

  const flush = async () => {
    clearTimeout(timer.current);
    const edit = pending.current;
    if (!edit) return lastWrite.current;

    pending.current = null;
    const write = enqueue(edit.save, edit.config);
    try {
      await write;
    } catch (error) {
      if (lastWrite.current === write && !pending.current)
        pending.current = edit;
      throw error;
    }
  };

  const scheduleAutosave = onAutoSave
    ? (config: ColumnMapping) => {
        pending.current = { config, save: onAutoSave };
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          void flush().then(
            () => setSaveError(null),
            () => setSaveError("Could not save the trial. Try again."),
          );
        }, 100);
      }
    : undefined;

  const runDemo = async () => {
    if (starting.current) return;
    const cycle = openCycle.current;
    starting.current = true;
    setIsStartingDemo(true);
    setSaveError(null);
    try {
      let observedWrite;
      do {
        const flushed = flush();
        observedWrite = lastWrite.current;
        await flushed;
      } while (pending.current || observedWrite !== lastWrite.current);
      if (openCycle.current === cycle) {
        setSaveError(null);
        setIsDemoRunning(true);
      }
    } catch {
      if (openCycle.current === cycle) {
        setSaveError("Could not save the trial before Run Demo. Try again.");
      }
    } finally {
      starting.current = false;
      setIsStartingDemo(false);
    }
  };

  const saveTrial = async (config: ColumnMapping) => {
    clearTimeout(timer.current);
    pending.current = null;
    try {
      await enqueue(onSave, config);
      setSaveError(null);
      return true;
    } catch {
      if (onAutoSave && !pending.current)
        pending.current = { config, save: onAutoSave };
      setSaveError("Could not save the trial. Try again.");
      return false;
    }
  };

  return {
    scheduleAutosave,
    saveTrial,
    isStartingDemo,
    isDemoRunning: isOpen && isDemoRunning,
    saveError,
    runDemo,
    stopDemo: () => setIsDemoRunning(false),
  };
}
