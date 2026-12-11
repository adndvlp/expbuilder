import { createContext } from "react";
import type { UploadedFile } from "../utils/mapFileToUrl";

export const ExperimentMediaCatalogContext = createContext<
  (() => Promise<UploadedFile[]>) | null
>(null);
