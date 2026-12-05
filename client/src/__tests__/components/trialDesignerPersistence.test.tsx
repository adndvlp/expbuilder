import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useDesignerPersistence } from "../../pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/hooks/useDesignerPersistence";

afterEach(() => vi.useRealTimers());

it("waits for a newer autosave queued while Run Demo is starting", async () => {
  vi.useFakeTimers();
  let finishFirst!: () => void;
  let finishSecond!: () => void;
  const firstSave = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });
  const secondSave = new Promise<void>((resolve) => {
    finishSecond = resolve;
  });
  const onAutoSave = vi
    .fn()
    .mockReturnValueOnce(firstSave)
    .mockReturnValueOnce(secondSave);
  const first = {
    response_ends_trial: { source: "typed" as const, value: true },
  };
  const second = {
    response_ends_trial: { source: "typed" as const, value: false },
  };
  const { result } = renderHook(() =>
    useDesignerPersistence(true, vi.fn(), onAutoSave),
  );

  await act(async () => {
    result.current.scheduleAutosave!(first);
    void result.current.runDemo();
  });
  expect(onAutoSave).toHaveBeenCalledWith(first);
  act(() => result.current.scheduleAutosave!(second));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(onAutoSave).toHaveBeenCalledTimes(1);

  await act(async () => finishFirst());
  expect(onAutoSave).toHaveBeenLastCalledWith(second);
  expect(result.current.isDemoRunning).toBe(false);

  await act(async () => finishSecond());
  expect(result.current.isDemoRunning).toBe(true);
});
