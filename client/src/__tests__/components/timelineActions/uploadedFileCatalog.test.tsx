import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useUploadedFileCatalog } from "../../../pages/ExperimentBuilder/components/Timeline/useUploadedFileCatalog";
import type { UploadedFile } from "../../../pages/ExperimentBuilder/components/Timeline/types";

const a: UploadedFile = { name: "a.png", url: "img/a.png", type: "img" };
const b: UploadedFile = { name: "b.png", url: "img/b.png", type: "img" };

function fileList(files: UploadedFile[]) {
  return new Response(JSON.stringify({ files }));
}

function deferredResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("uploaded file catalog", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("indexes cached files by both experiment and folder", async () => {
    const fetchFiles = vi.fn()
      .mockResolvedValueOnce(fileList([a]))
      .mockResolvedValueOnce(fileList([b]))
      .mockResolvedValueOnce(fileList([]));
    vi.stubGlobal("fetch", fetchFiles);
    const { result, rerender } = renderHook(
      ({ id, folder }) => useUploadedFileCatalog(id, folder),
      { initialProps: { id: "experiment-a", folder: "all" } },
    );

    await waitFor(() => expect(result.current.uploadedFiles).toEqual([a]));
    rerender({ id: "experiment-b", folder: "all" });
    expect(result.current.uploadedFiles).toEqual([]);
    expect(result.current.catalogStatus).toBe("loading");
    await waitFor(() => expect(result.current.uploadedFiles).toEqual([b]));

    rerender({ id: "experiment-a", folder: "all" });
    expect(result.current.uploadedFiles).toEqual([a]);
    expect(fetchFiles).toHaveBeenCalledTimes(2);

    rerender({ id: "experiment-a", folder: "aud" });
    await waitFor(() => expect(result.current.catalogStatus).toBe("ready"));
    expect(result.current.uploadedFiles).toEqual([]);
    expect(fetchFiles).toHaveBeenLastCalledWith("http://localhost:3000/api/list-files/aud/experiment-a");
  });

  it("discards responses from an experiment the Builder has left", async () => {
    const slow = deferredResponse();
    const fetchFiles = vi.fn()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(fileList([b]))
      .mockResolvedValueOnce(fileList([]));
    vi.stubGlobal("fetch", fetchFiles);
    const { result, rerender } = renderHook(({ id }) => useUploadedFileCatalog(id, "all"), {
      initialProps: { id: "experiment-a" },
    });

    rerender({ id: "experiment-b" });
    await waitFor(() => expect(result.current.uploadedFiles).toEqual([b]));
    await act(async () => { slow.resolve(fileList([a])); });
    expect(result.current.uploadedFiles).toEqual([b]);

    rerender({ id: "experiment-a" });
    await waitFor(() => expect(result.current.catalogStatus).toBe("ready"));
    expect(fetchFiles).toHaveBeenCalledTimes(3);
    expect(result.current.uploadedFiles).toEqual([]);
  });

  it("keeps the latest listing after a mutation invalidates an in-flight request", async () => {
    const slow = deferredResponse();
    const fetchFiles = vi.fn()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(fileList([b]));
    vi.stubGlobal("fetch", fetchFiles);
    const { result } = renderHook(() => useUploadedFileCatalog("experiment-a", "all"));

    await act(async () => {
      expect(result.current.invalidateCache()).toBe(true);
      await result.current.loadUploadedFiles(true);
    });
    await act(async () => { slow.resolve(fileList([a])); });
    expect(result.current.uploadedFiles).toEqual([b]);
    expect(result.current.catalogStatus).toBe("ready");
  });

  it("distinguishes an empty catalog from a failed fetch and supports retry", async () => {
    const slow = deferredResponse();
    const fetchFiles = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce(fileList([]));
    vi.stubGlobal("fetch", fetchFiles);
    const { result } = renderHook(() => useUploadedFileCatalog("experiment-a", "all"));

    expect(result.current.catalogStatus).toBe("loading");
    await act(async () => { slow.resolve(new Response(null, { status: 503 })); });
    expect(result.current.catalogStatus).toBe("error");
    expect(result.current.catalogError).toContain("503");

    act(() => result.current.refreshUploadedFiles());
    await waitFor(() => expect(result.current.catalogStatus).toBe("ready"));
    expect(result.current.catalogError).toBeUndefined();
    expect(result.current.uploadedFiles).toEqual([]);
  });
});
