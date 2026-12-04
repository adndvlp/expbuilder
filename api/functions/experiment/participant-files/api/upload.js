import { onRequest } from "firebase-functions/v2/https";
import { db } from "../../../app.js";
import { getValidToken } from "../../../oauth/index.js";
import { validateExportIdentity } from "../../sessions/export/contract.js";
import { getParticipantFileDestination } from "../destination.js";
import { writeSessionMetadata } from "../../sessions/finalization/write-metadata.js";
import { uploadFileToBucket } from "../upload.js";

const providerLabels = { dropbox: "Dropbox", googledrive: "Google Drive", osf: "OSF" };

async function getUploadContext(experimentID, sessionId) {
  const experimentRef = db.collection("experiments").doc(experimentID);
  const snapshot = await experimentRef.get();
  if (!snapshot.exists) throw Object.assign(new Error("Experiment not found"), { status: 404, code: "EXPERIMENT_NOT_FOUND" });
  const experiment = snapshot.data();

  const destination = await getParticipantFileDestination(experimentRef, experiment, sessionId);
  const token = await getValidToken(destination.provider, destination.owner);
  const provider = providerLabels[destination.provider];
  if (!token.success) {
    if (token.retryable) {
      throw Object.assign(new Error(`${provider} is temporarily unavailable. Try uploading again shortly.`), {
        status: 503, code: "STORAGE_UNAVAILABLE", retryable: true,
      });
    }
    throw Object.assign(new Error(`Ask the study owner to reconnect the original ${provider} account.`), {
      status: 424, code: "STORAGE_RECONNECT_REQUIRED",
    });
  }
  return { experimentRef, destination, accessToken: token.access_token, provider };
}

/**
 * Uploads a participant-submitted file to the experiment's configured storage
 * provider (Google Drive, Dropbox, or OSF).
 *
 * The experiment owner's OAuth tokens are looked up from Firestore using the
 * experimentID — no authentication is required from the participant.
 *
 * Request body (application/json):
 * {
 *   experimentID: string,
 *   sessionId?: string,
 *   files: Array<{
 *     name: string,
 *     data: string,   // base64 data-URL (e.g. "data:image/png;base64,...")
 *     type: string,   // MIME type
 *     size: number,   // bytes
 *   }>
 * }
 *
 * Response:
 * { fileUrl: string, fileUrls: string[], count: number }
 */
export const uploadParticipantFile = onRequest(
  { cors: true, memory: "512MiB" },
  async (req, res) => {
    if (req.method === "OPTIONS") {
      res.status(204).send("");
      return;
    }

    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const { experimentID, sessionId: requestedSessionId, files } = req.body ?? {};
    const sessionId = requestedSessionId === "" || requestedSessionId == null ? null : requestedSessionId;

    if (!experimentID) {
      res.status(400).json({ error: "experimentID is required" });
      return;
    }
    try {
      validateExportIdentity({ experimentID, sessionId: sessionId ?? "_unlinked" });
    } catch {
      res.status(400).json({ code: "INVALID_SESSION_ID", error: "Invalid experiment or session ID" });
      return;
    }

    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: "files array is required" });
      return;
    }

    // P-2: cap upload size to protect the 512MiB function from OOM and to
    // bound abuse via the unauthenticated participant endpoint. Counts
    // base64-decoded byte length, not the (~33% larger) data-URL string.
    const MAX_FILES_PER_REQUEST = 20;
    const MAX_BYTES_PER_FILE = 25 * 1024 * 1024; // 25 MB
    const MAX_BYTES_PER_REQUEST = 100 * 1024 * 1024; // 100 MB total

    if (files.length > MAX_FILES_PER_REQUEST) {
      res.status(413).json({
        error: `Too many files: max ${MAX_FILES_PER_REQUEST} per request`,
      });
      return;
    }

    // Validate each file entry + enforce size limits
    let totalBytes = 0;
    for (const file of files) {
      if (!file || ![file.name, file.data, file.type].every(value => typeof value === "string" && value.length > 0)) {
        res
          .status(400)
          .json({ error: "Each file must have name, data, and type fields" });
        return;
      }
      // Estimate decoded bytes from the base64 portion of the data-URL.
      const base64Portion = file.data.includes(",")
        ? file.data.split(",")[1] ?? ""
        : file.data;
      const padding = (base64Portion.match(/=+$/) || [""])[0].length;
      const decodedBytes = Math.floor((base64Portion.length * 3) / 4) - padding;
      if (decodedBytes > MAX_BYTES_PER_FILE) {
        res.status(413).json({
          error: `File "${file.name}" exceeds per-file limit (${MAX_BYTES_PER_FILE} bytes)`,
        });
        return;
      }
      totalBytes += decodedBytes;
      if (totalBytes > MAX_BYTES_PER_REQUEST) {
        res.status(413).json({
          error: `Total upload size exceeds limit (${MAX_BYTES_PER_REQUEST} bytes)`,
        });
        return;
      }
    }

    let context;
    try {
      context = await getUploadContext(experimentID, sessionId);
    } catch (error) {
      if (!error.status) console.error("Could not resolve participant file storage:", error.code || error.name);
      res.status(error.status || 503).json({
        error: error.status ? error.message : "Could not load the original storage location. Try uploading again shortly.",
        code: error.status ? error.code : "STORAGE_UNAVAILABLE",
        retryable: !error.status || error.retryable === true,
      });
      return;
    }
    const { destination, experimentRef, accessToken, provider } = context;

    // ── Upload each file ─────────────────────────────────────────────────────
    const fileUrls = [];

    for (const file of files) {
      try {
        // Decode base64 data-URL
        const base64Data = file.data.includes(",")
          ? file.data.split(",")[1]
          : file.data;
        const binaryBuffer = Buffer.from(base64Data, "base64");

        const ts = Date.now();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const prefix = sessionId ? `${sessionId.replace(/[^a-zA-Z0-9._-]/g, "_")}_` : "";
        const savedFilename = `${prefix}${ts}_${safeName}`;

        const url = await uploadFileToBucket(
          destination.provider,
          accessToken,
          destination.folder,
          savedFilename,
          binaryBuffer,
          file.type,
        );

        fileUrls.push(url);

        // Write file metadata to Firestore so the builder UI can list it
        try {
          const fileDocRef = experimentRef
            .collection("session_metadata")
            .doc(sessionId || "_unlinked")
            .collection("participant_files")
            .doc(); // auto-generated ID
          await writeSessionMetadata(experimentRef, fileDocRef, {
            fileId: fileDocRef.id,
            sessionId: sessionId || null,
            originalName: file.name,
            filename: savedFilename,
            url,
            mimeType: file.type,
            sizeBytes: file.size || 0,
            uploadedAt: new Date().toISOString(),
          });
        } catch (metaErr) {
          console.error("Error writing participant file metadata:", metaErr);
          // Don't fail the upload — the file is already saved in storage
        }
      } catch (uploadErr) {
        const status = uploadErr.status;
        const retryable = !status || status === 408 || status === 429 || status >= 500;
        console.warn("Participant file upload failed:", destination.provider, status || uploadErr.code || uploadErr.name);
        res.status(retryable ? 503 : 424).json({
          error: retryable
            ? `Could not upload "${file.name}" to ${provider}. Try again shortly.`
            : `${provider} rejected "${file.name}". Ask the study owner to check the original storage destination.`,
          code: retryable ? "STORAGE_UNAVAILABLE" : "STORAGE_WRITE_REJECTED",
          retryable,
          ...(fileUrls.length > 0 && { fileUrls, count: fileUrls.length }),
        });
        return;
      }
    }

    res.json({
      fileUrl: fileUrls[0] ?? "",
      fileUrls,
      count: fileUrls.length,
    });
  },
);
