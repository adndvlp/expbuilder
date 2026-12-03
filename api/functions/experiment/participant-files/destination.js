import { resolveRecordedStorageDestination } from "../sessions/storage/destination.js";

function destinationError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export async function getParticipantFileDestination(experimentRef, experiment, sessionId) {
  const { owner, publishedConfiguration } = experiment;
  if (!owner) {
    throw destinationError(500, "STORAGE_DESTINATION_UNAVAILABLE", "Experiment has no owner. Ask the study owner to check the storage settings.");
  }
  if (experiment.deleting) {
    throw destinationError(410, "SESSION_UNAVAILABLE", "This experiment no longer accepts files.");
  }

  let origin;
  if (sessionId) {
    const snapshot = await experimentRef.collection("sessions").doc(sessionId).get();
    const session = snapshot?.data?.();
    if (!session || (session.experimentID && session.experimentID !== experimentRef.id)
        || (session.sessionId && session.sessionId !== sessionId)) {
      throw destinationError(404, "SESSION_NOT_FOUND", "Session not found for this experiment.");
    }
    if (session.deleting) {
      throw destinationError(410, "SESSION_UNAVAILABLE", "This session no longer accepts files.");
    }

    // A linked session in the current protocol must use its own destination.
    // Only older experiments without a published configuration used experiment fields.
    const recorded = session.exportDestination || session.configuration?.exportDestination || session.storageProvider;
    const requiresSessionDestination = publishedConfiguration || session.sessionProtocolVersion >= 3 || session.exportProtocolVersion === 1;
    origin = recorded || requiresSessionDestination ? session : experiment;
  } else {
    origin = publishedConfiguration ? { exportDestination: publishedConfiguration.exportDestination } : experiment;
  }

  const destination = resolveRecordedStorageDestination(
    origin === experiment ? {
      ...experiment,
      storageProvider: experiment.storageProvider || "googledrive",
      dropboxFolder: experiment.dropboxFolder || "/",
    } : origin,
    owner,
  );
  if (!destination) {
    throw destinationError(409, "STORAGE_DESTINATION_UNAVAILABLE", "The original storage location could not be determined. Ask the study owner to check the storage settings.");
  }
  return destination;
}
