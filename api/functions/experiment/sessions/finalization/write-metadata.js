import { db } from "../../../app.js";

export async function writeSessionMetadata(experimentRef, metadataRef, data, options) {
  await db.runTransaction(async transaction => {
    const experiment = (await transaction.get(experimentRef))?.data?.();
    if (!experiment || experiment.deleting) return;
    if (options) transaction.set(metadataRef, data, options);
    else transaction.set(metadataRef, data);
  });
}
