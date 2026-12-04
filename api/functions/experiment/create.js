import { FieldValue } from "firebase-admin/firestore";
import { db } from "../app.js";
import { createDefaultPublicSettings, validatePublicSettings } from './settings.js';
import writeLog from "./sessions/logging/write-log.js";
import { getLegacyStorageFields, getStorageProvider } from "./storage-provider-registry.js";
import {
  buildProviderFields,
  ensureProviderFolder,
} from "./publish/provider-folder.js";

export function buildExperimentDocument(experimentID, experimentName, uid, overrides = {}) {
  const publicSettings = validatePublicSettings({ ...createDefaultPublicSettings(), ...overrides });
  const lockedFields = new Set([
    "id", "owner", "sessions", "currentCondition", "createdAt", "storageProvider",
    "title", ...getLegacyStorageFields(),
  ]);
  const safeOverrides = Object.fromEntries(
    Object.entries(overrides || {}).filter(([key]) => !lockedFields.has(key)),
  );

  return {
    active: true,
    limitSessions: false,
    maxSessions: 1,
    useValidation: true,
    allowJSON: true,
    allowCSV: true,
    requiredFields: ["trial_type"],
    activeConditionAssignment: true,
    nConditions: 1,
    ...safeOverrides,
    ...publicSettings,
    title: experimentName,
    sessions: 0,
    currentCondition: 0,
    id: experimentID,
    createdAt: FieldValue.serverTimestamp(),
    ...(uid && { owner: uid }),
  };
}

/**
 * Función reutilizable para crear experimento
 * @param {string} experimentID - ID del experimento
 * @param {string} experimentName - Nombre del experimento
 * @param {string} uid - ID del usuario (opcional)
 * @param {string} storageProvider - Proveedor de almacenamiento ('dropbox' o 'googledrive')
 * @returns {Promise<Object>} - Resultado de la operación
 */
export async function createExperiment(
  experimentID,
  experimentName,
  uid,
  storageProvider = "googledrive",
  overrides = {},
) {
  const experiment = buildExperimentDocument(experimentID, experimentName, uid, overrides);
  await writeLog(experimentID, "createExperiment");

  const folderPath = `/ExpBuilder/${experimentName}`;
  const provider = getStorageProvider(storageProvider);
  const providerId = provider?.id ?? storageProvider;

  let folderCreated = false;
  let folderId = null;
  let uploadLink = null; // Para OSF

  if (uid) {
    // All-or-nothing: the experiment document is only created after the
    // per-experiment storage folder exists. If the token is missing or the
    // folder cannot be created, creation fails (publish surfaces the error)
    // instead of leaving an experiment whose data has no folder to go to.
    try {
      const projectPath = await provider?.destination?.legacyCreationPath?.(uid, folderPath) ?? folderPath;

      const folderResult = await ensureProviderFolder({
        provider: providerId,
        uid,
        folderPath: projectPath,
        componentName: experimentName,
      });

      if (!folderResult.success) {
        return {
          success: false,
          storageError:
            folderResult.code === "TOKEN_ERROR"
              ? `Token error: ${folderResult.error}`
              : folderResult.error,
        };
      }

      folderCreated = true;
      folderId = folderResult.folderId; // Google Drive o OSF
      uploadLink = folderResult.uploadLink; // Solo para OSF
    } catch (error) {
      return {
        success: false,
        storageError: error.message,
      };
    }
  }

  const providerFields = buildProviderFields(providerId, folderPath, {
    folderId,
    uploadLink,
  });

  // E-2: use create() (not set) so a re-invocation can't reset counters like
  // `sessions` or `currentCondition` on an existing doc.
  const experimentRef = db.collection("experiments").doc(experimentID);
  try {
    await experimentRef.create({
      ...experiment,
      ...providerFields,
      storageProvider: providerId,
    });
  } catch (err) {
    if (err?.code === 6 || /ALREADY_EXISTS/i.test(err?.message || "")) {
      throw new Error("EXPERIMENT_ALREADY_EXISTS", { cause: err });
    }
    throw err;
  }

  return {
    success: true,
    message: "Experiment created successfully",
    experimentID: experimentID,
    folderPath: folderPath,
    ...(folderId && { folderId }),
    folderCreated: folderCreated,
  };
}
