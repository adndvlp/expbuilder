import { onRequest } from "firebase-functions/v2/https";
import { requireAuth } from "../../utils/auth.js";
import { deleteExperiment } from "../delete.js";

/**
 * Endpoint HTTP para eliminar un experimento
 */
export const apiDeleteExperiment = onRequest(
  { cors: true, timeoutSeconds: 300 },
  async (req, res) => {
    if (req.method === "OPTIONS") {
      res.status(204).send("");
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      res.status(405).json({ success: false, message: "Method not allowed" });
      return;
    }

    const authedUid = await requireAuth(req, res);
    if (!authedUid) return;

    const { experimentID, publishedExperiment, intent } = req.body ?? {};
    if (intent !== "deletePublishedExperiment") {
      res.status(400).json({
        success: false,
        code: "DELETION_INTENT_REQUIRED",
        message: "Confirm deletion of the published experiment",
      });
      return;
    }

    try {
      const id = publishedExperiment === undefined ? experimentID : publishedExperiment?.experimentID;
      const result = await deleteExperiment(id, authedUid);
      res.status(result.pending ? 202 : 200).json(result);
    } catch (error) {
      if ([400, 403, 404, 409, 424, 503].includes(error.status)) {
        res.status(error.status).json({
          success: false,
          ...(error.code && { code: error.code }),
          message: error.message,
        });
      } else {
        // T-11: log internal detail; respond generic.
        console.error("Error deleting experiment:", error);
        res.status(500).json({
          success: false,
          message: "Internal server error",
        });
      }
    }
  },
);
