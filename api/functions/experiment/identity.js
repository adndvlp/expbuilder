export function validateExperimentIdentity(experimentID) {
  if (typeof experimentID !== "string" || !/^[\w-]{1,128}$/.test(experimentID)) {
    throw Object.assign(new Error("Invalid experiment identity"), { status: 400, code: "INVALID_EXPERIMENT_ID" });
  }
}

export function assertExperimentOwner(experiment, uid) {
  if (!experiment) {
    throw Object.assign(new Error("Experiment not found"), { status: 404, code: "EXPERIMENT_NOT_FOUND" });
  }
  if (!uid || experiment.owner !== uid) {
    throw Object.assign(new Error("Only the experiment owner can delete it"), { status: 403, code: "EXPERIMENT_ACCESS_DENIED" });
  }
}
