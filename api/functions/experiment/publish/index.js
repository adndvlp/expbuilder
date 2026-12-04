import { publishCurrentExperiment } from "./current.js";
import { onRequest } from "firebase-functions/v2/https";
import { uploadFileGithub } from "../hosting/services.js";
import { getGithubToken, getGithubOwner } from "../../oauth/providers/github/token.js";
import { requireAuth } from "../../utils/auth.js";
import { uploadMediaFiles } from "./media.js";
import { provisionRepository, enablePages } from "./repo.js";
import { prepareExperimentStorage } from "./ensure-storage.js";

function publishError(message, detail) {
  return Object.assign(new Error(message), { status: 400, detail });
}

async function prepareRepository(uid, repoName, isPrivate, description, linkedRepository) {
  const token = await getGithubToken(uid);
  if (!token.success) throw publishError("GitHub token not found or invalid", token.error);

  const accessToken = token.access_token;
  const owner = await getGithubOwner(accessToken);
  const provision = await provisionRepository(accessToken, owner, repoName, isPrivate, description, linkedRepository);
  if (!provision.success) throw publishError("Error creating repository", provision.errorText);
  return { accessToken, owner, repoExists: provision.repoExists, repository: provision.repository, createdRepository: provision.created };
}

async function publishLegacyExperiment({ uid, repoName, isPrivate, description, htmlContent, mediaFiles }) {
  const repository = await prepareRepository(uid, repoName, isPrivate, description);
  const { accessToken, owner, repoExists } = repository;
  const uploaded = await uploadFileGithub(accessToken, owner, repoName, "index.html", htmlContent,
    repoExists ? "Update experiment HTML" : "Add experiment HTML file");
  if (!uploaded.success) throw publishError("Error uploading HTML file", uploaded.errorText);
  return { ...repository, mediaUploadResults: await uploadMediaFiles(accessToken, owner, repoName, mediaFiles) };
}

/**
 * Endpoint unificado para publicar experimento en GitHub
 * Crea el repositorio si no existe, sube el contenido HTML y habilita GitHub Pages
 *
 * POST body:
 * - uid: ID del usuario
 * - repoName: Nombre del repositorio
 * - htmlContent: Contenido del archivo HTML
 * - isPrivate: Si el repositorio debe ser privado (default: false)
 * - description: Descripción del repositorio (opcional)
 * - mediaFiles: Array de archivos multimedia (opcional)
 */
export const publishExperiment = onRequest({ cors: true, timeoutSeconds: 300, maxInstances: 5 }, async (req, res) => {
  // T-10: CORS headers handled by onRequest({cors:true}).
  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return;
  }

  // T-2: investigator-only endpoint — require Firebase Auth.
  const authedUid = await requireAuth(req, res);
  if (!authedUid) return;

  try {
    const {
      repoName,
      htmlContent,
      isPrivate = false,
      description = "",
      mediaFiles,
      experimentID,
      storageProvider,
    } = req.body;
    const uid = authedUid;

    // Validar parámetros requeridos
    if (!repoName || !htmlContent) {
      return res.status(400).json({
        success: false,
        message: "Missing required parameters: repoName or htmlContent",
      });
    }

    // E-12: GitHub rejects names with non-[A-Za-z0-9._-] characters and names
    // starting with `.` or `-`. Reject early with a clear 400 instead of
    // letting GH return 422 mid-flow.
    if (typeof repoName !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repoName)) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid repoName: must be 1-100 chars, only letters/digits/._-, not starting with . or -",
      });
    }

    const publication = experimentID === undefined
      ? await publishLegacyExperiment({ uid, repoName, isPrivate, description, htmlContent, mediaFiles })
      : await publishCurrentExperiment({
          uid, repoName, experimentID, htmlContent, mediaFiles,
          prepare: async experiment => {
            const provider = storageProvider || experiment.publishedConfiguration?.storageProvider
              || experiment.storageProvider || "googledrive";
            const storageFields = await prepareExperimentStorage(experiment, provider, uid, repoName);
            const linkedRepository = experiment.publication?.repository ?? experiment.publication?.pendingRepository;
            const repository = await prepareRepository(uid, repoName, isPrivate, description, linkedRepository);
            return { ...repository, storageFields };
          },
        });
    const { accessToken, owner, repoExists, mediaUploadResults } = publication;

    const pagesUrl = await enablePages(accessToken, owner, repoName);

    // E-11: aggregate media upload outcome so the client knows which
    // resources are actually live.
    const mediaUploadStats = {
      attempted: mediaUploadResults.length,
      succeeded: mediaUploadResults.filter((r) => r.success).length,
      failed: mediaUploadResults.filter((r) => !r.success),
    };

    return res.status(repoExists ? 200 : 201).json({
      success: true,
      message: repoExists
        ? "Experiment updated and published successfully"
        : "Experiment created and published successfully",
      repoUrl: `https://github.com/${owner}/${repoName}`,
      pagesUrl: pagesUrl,
      owner: owner,
      repoName: repoName,
      mediaUploads: mediaUploadStats,
    });
  } catch (error) {
    console.error("Error in publishExperiment:", error);
    // T-11: don't leak internal error.message to clients.
    return res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : "Internal server error",
      ...(error.status && error.detail && { error: error.detail }),
    });
  }
});
