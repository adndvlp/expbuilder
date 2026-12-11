import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import { getApiBaseUrl } from "../../../../lib/apiBaseUrl";
import type { UploadedFile } from "./types";

const EMPTY_FILES: UploadedFile[] = [];
const CACHE_DURATION = 5 * 60 * 1000;

type CachedFiles = { experimentID: string; files: UploadedFile[]; loadedAt: number };
type Catalog = {
  key: string;
  status: "loading" | "ready" | "error";
  files: UploadedFile[];
  error?: string;
};
type ActiveScope = { key: string; request?: symbol };

export function useUploadedFileCatalog(experimentID: string | undefined, folder: string) {
  const key = JSON.stringify([experimentID, folder]);
  const cache = useRef(new Map<string, CachedFiles>());
  const activeScope = useRef<ActiveScope | null>(null);
  const [catalog, setCatalog] = useState<Catalog>();

  const loadUploadedFiles = useCallback(async (force = false) => {
    if (!experimentID) return EMPTY_FILES;

    const scope = activeScope.current?.key === key ? activeScope.current : null;
    const cached = cache.current.get(key);
    if (!force && cached && Date.now() - cached.loadedAt < CACHE_DURATION && !scope?.request) {
      if (scope) setCatalog({ key, status: "ready", files: cached.files });
      return cached.files;
    }

    const request = Symbol();
    if (scope) {
      scope.request = request;
      setCatalog((current) => ({
        key,
        status: "loading",
        files: current?.key === key ? current.files : EMPTY_FILES,
      }));
    }
    const isCurrentRequest = () => scope && activeScope.current === scope && scope.request === request;

    try {
      const endpoint = `${getApiBaseUrl()}/api/list-files/${encodeURIComponent(folder)}/${encodeURIComponent(experimentID)}`;
      const response = await fetch(endpoint);
      if (!response.ok) throw new Error(`Could not load experiment files (HTTP ${response.status})`);
      const { files } = await response.json();
      if (!Array.isArray(files)) throw new Error("The experiment file catalog is invalid");

      if (isCurrentRequest()) {
        cache.current.set(key, { experimentID, files, loadedAt: Date.now() });
        setCatalog({ key, status: "ready", files });
      }
      return files as UploadedFile[];
    } catch (error) {
      if (isCurrentRequest()) {
        setCatalog((current) => ({
          key,
          status: "error",
          files: current?.key === key ? current.files : EMPTY_FILES,
          error: error instanceof Error ? error.message : "Could not load experiment files",
        }));
      }
      throw error;
    } finally {
      if (scope && isCurrentRequest()) scope.request = undefined;
    }
  }, [experimentID, folder, key]);

  const refreshUploadedFiles = useCallback(() => {
    void loadUploadedFiles().catch(() => {});
  }, [loadUploadedFiles]);

  useEffect(() => {
    if (!experimentID) return;
    const scope = { key };
    activeScope.current = scope;
    refreshUploadedFiles();
    return () => {
      activeScope.current = null;
    };
  }, [experimentID, key, refreshUploadedFiles]);

  const invalidateCache = useCallback(() => {
    for (const [cachedKey, entry] of cache.current) {
      if (entry.experimentID === experimentID) cache.current.delete(cachedKey);
    }
    const scope = activeScope.current;
    if (scope?.key !== key || !scope.request) return false;
    scope.request = undefined;
    return true;
  }, [experimentID, key]);

  const setUploadedFiles = useCallback((update: SetStateAction<UploadedFile[]>) => {
    setCatalog((current) => {
      if (current?.key !== key) return current;
      const files = typeof update === "function" ? update(current.files) : update;
      return { ...current, files };
    });
  }, [key]);

  const current = catalog?.key === key ? catalog : undefined;
  return {
    uploadedFiles: current?.files ?? EMPTY_FILES,
    catalogStatus: current?.status ?? (experimentID ? "loading" : "idle"),
    catalogError: current?.error,
    loadUploadedFiles,
    refreshUploadedFiles,
    invalidateCache,
    setUploadedFiles,
  };
}
