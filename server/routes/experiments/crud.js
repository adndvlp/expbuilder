import fs from "fs";
import path from "path";
import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { withDbLock } from "../../modules/session-persistence/dbQueue.js";
import { db, ensureDbData, userDataRoot } from "../../utils/db.js";

const router = Router();

router.get("/api/load-experiments", async (req, res) => {
  try {
    await db.read();
    ensureDbData();
    const experiments = db.data.experiments.sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    );
    res.json({ experiments });
  } catch (error) {
    res.status(500).json({ experiments: [], error: error.message });
  }
});

router.get("/api/experiment/:experimentID", async (req, res) => {
  try {
    await db.read();
    const experiment = db.data.experiments.find(
      (e) => e.experimentID === req.params.experimentID,
    );
    if (!experiment) {
      return res.status(404).json({ experiment: null });
    }
    res.json({ experiment });
  } catch (error) {
    res.status(500).json({ experiment: null, error: error.message });
  }
});

router.post("/api/create-experiment", async (req, res) => {
  try {
    const { name, description, author, storage } = req.body;
    if (!name) {
      return res.status(400).json({ success: false, error: "Name required" });
    }

    const experimentID = uuidv4();
    const experiment = {
      experimentID,
      name,
      description,
      author,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      storage,
      publicationStatus: "local",
    };

    await db.read();
    ensureDbData();
    db.data.experiments.push(experiment);
    await db.write();

    res.json({
      success: true,
      experiment,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export async function serveUploadedMedia(req, res, next) {
  const match = req.path.match(/^\/([^/]+)\/(img|aud|vid|others)\/(.+)$/);
  if (!match) return next();
  try {
    const [, experimentID, type, encodedFilename] = match;
    const filename = path.basename(decodeURIComponent(encodedFilename));
    const experimentName = await withDbLock(async () => {
      await db.read();
      ensureDbData();
      return db.data.experiments.find(
        (candidate) => candidate.experimentID === experimentID,
      )?.name;
    });
    if (!experimentName) return next();
    const filePath = path.join(userDataRoot, experimentName, type, filename);
    if (!fs.existsSync(filePath)) return next();
    return res.sendFile(filePath);
  } catch (error) {
    return next(error);
  }
}

export default router;
