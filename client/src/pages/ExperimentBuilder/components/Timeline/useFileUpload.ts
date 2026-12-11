import { useCallback, useEffect, useRef, useState } from "react";
import { useExperimentID } from "../../hooks/useExperimentID";
import { UploadedFile } from "./types";
import { getApiBaseUrl } from "../../../../lib/apiBaseUrl";
import { useUploadedFileCatalog } from "./useUploadedFileCatalog";
import {
  ExpectedCompressedFile,
  describeJobProgress,
  formatFileSize,
  getExpectedCompressedFiles,
  getUploadErrorMessage,
  isMediaFile,
  UploadJob,
  waitForExpectedCompressedFiles,
  waitForUploadJobs,
  fileUploadTestUtils,
} from "./services/uploadProcessing";

export {
  fileUploadTestUtils,
  waitForExpectedCompressedFiles,
  waitForUploadJobs,
};
export type { ExpectedCompressedFile, UploadJob };
export type { UploadedFile } from "./types";

const API_URL = getApiBaseUrl();
const GITHUB_FILE_LIMIT_BYTES = 100 * 1024 * 1024;

type UseFileUploadProps = { folder: string };

export function useFileUpload({ folder }: UseFileUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [uploadStatus, setUploadStatus] = useState("");

  const experimentID = useExperimentID();
  const {
    uploadedFiles,
    catalogStatus,
    catalogError,
    loadUploadedFiles,
    refreshUploadedFiles,
    invalidateCache,
    setUploadedFiles,
  } = useUploadedFileCatalog(experimentID, folder);

  // Configurar el input de carpetas con webkitdirectory
  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute("webkitdirectory", "");
      folderInputRef.current.setAttribute("directory", "");
    }
  }, []);

  const waitForUploadJobsInFolder = useCallback(
    async (jobs: UploadJob[]) => {
      return waitForUploadJobs(jobs, loadUploadedFiles, setUploadStatus);
    },
    [loadUploadedFiles],
  );

  const waitForExpectedCompressedFilesInFolder = useCallback(
    async (expectedFiles: ExpectedCompressedFile[]) => {
      return waitForExpectedCompressedFiles(expectedFiles, loadUploadedFiles);
    },
    [loadUploadedFiles],
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!experimentID || !files?.length) return;
    const selectedFiles = Array.from(files);
    const oversizedMediaFiles = selectedFiles.filter(
      (file) => isMediaFile(file) && file.size > GITHUB_FILE_LIMIT_BYTES,
    );
    let compressOversizedMedia = false;

    if (oversizedMediaFiles.length > 0) {
      const fileList = oversizedMediaFiles
        .slice(0, 5)
        .map((file) => `${file.name} (${formatFileSize(file.size)})`)
        .join("\n");
      const remaining =
        oversizedMediaFiles.length > 5
          ? `\n...and ${oversizedMediaFiles.length - 5} more`
          : "";

      compressOversizedMedia = window.confirm(
        `Some media files are larger than GitHub's 100 MiB limit:\n\n${fileList}${remaining}\n\nCompress them automatically before uploading? If you choose Cancel, files will be uploaded unchanged.`,
      );
    }
    const expectedCompressedFiles = compressOversizedMedia
      ? getExpectedCompressedFiles(oversizedMediaFiles)
      : [];

    const formData = new FormData();
    formData.append("compressOversizedMedia", String(compressOversizedMedia));
    selectedFiles.forEach((file) => {
      formData.append("files", file);
    });

    try {
      setUploadStatus(
        compressOversizedMedia
          ? "Uploading and preparing media conversion..."
          : "Uploading files...",
      );
      const response = await fetch(
        `${API_URL}/api/upload-files/${experimentID}`,
        {
          method: "POST",
          body: formData,
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(getUploadErrorMessage(data));

      invalidateCache();
      if (data.processingJobs?.length) {
        setUploadStatus(describeJobProgress(data.processingJobs));
        const jobWarnings = await waitForUploadJobsInFolder(
          data.processingJobs,
        );
        if (jobWarnings.length > 0) {
          alert(jobWarnings.join("\n"));
        }
      } else {
        await loadUploadedFiles(true);
      }
      if (data.warnings?.length) {
        alert(data.warnings.map((warning: any) => warning.message).join("\n"));
      }
      if (data.errors?.length) {
        alert(getUploadErrorMessage(data));
      }
    } catch (err) {
      const canPollForInterruptedConversion =
        !(err instanceof Error && err.name === "UploadJobFailedError") &&
        compressOversizedMedia &&
        expectedCompressedFiles.length > 0;

      if (canPollForInterruptedConversion) {
        setUploadStatus("Waiting for converted media to appear...");
        try {
          const foundConvertedFiles =
            await waitForExpectedCompressedFilesInFolder(
              expectedCompressedFiles,
            );
          if (foundConvertedFiles) {
            setUploadStatus("");
            return;
          }
        } catch (pollError) {
          console.error("Error polling converted files:", pollError);
        }
      }
      alert(err instanceof Error ? err.message : "Error uploading files");
      console.error(err);
    } finally {
      setUploadStatus("");
      e.target.value = "";
    }
  };

  const handleDeleteMultipleFiles = async (files: UploadedFile[]) => {
    if (!experimentID || !files.length) return;

    const results = await Promise.allSettled(files.map(async ({ type, name, url }) => {
      const response = await fetch(
        `${API_URL}/api/delete-file/${encodeURIComponent(type)}/${encodeURIComponent(name)}/${encodeURIComponent(experimentID)}`,
        { method: "DELETE" },
      );
      if (!response.ok && response.status !== 404) {
        throw new Error(`Could not delete ${name} (HTTP ${response.status})`);
      }
      return url;
    }));
    const removedUrls = new Set(results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    ));
    const needsRefresh = invalidateCache();
    setUploadedFiles((current) => current.filter((file) => !removedUrls.has(file.url)));
    if (needsRefresh) refreshUploadedFiles();

    const failure = results.find((result) => result.status === "rejected");
    if (failure) {
      console.error("Error deleting multiple files:", failure.reason);
      throw failure.reason;
    }
  };

  const handleDeleteFile = (file: UploadedFile) => handleDeleteMultipleFiles([file]);

  return {
    fileInputRef,
    folderInputRef,
    uploadedFiles,
    catalogStatus,
    catalogError,
    uploadStatus,
    loadUploadedFiles,
    setUploadedFiles,
    handleFileUpload,
    handleDeleteFile,
    handleDeleteMultipleFiles,
    refreshUploadedFiles,
  };
}
