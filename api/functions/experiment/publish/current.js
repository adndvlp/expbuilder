import { randomUUID } from 'node:crypto';
import { db } from '../../app.js';
import { buildExperimentDocument } from '../create.js';
import { validateExperimentIdentity } from '../identity.js';
import { uploadFileGithub } from '../hosting/services.js';
import { repositoryIdentity } from '../hosting/repository-identity.js';
import { uploadMediaFiles } from './media.js';
import { resolveFolderIdentifier } from '../sessions/storage/destination.js';
import { getStorageProvider } from '../storage-provider-registry.js';
import writeLog from '../sessions/logging/write-log.js';

const releasedLease = { publicationLeaseId: null, publicationLeaseUntil: 0 };

export async function publishCurrentExperiment({
  accessToken, owner, repoName, experimentID, htmlContent, mediaFiles = [], uid, prepare,
}) {
  validateExperimentIdentity(experimentID);
  if (mediaFiles.some(file => !['img', 'vid', 'aud'].includes(file.type) || !file.filename || /[\\/]/.test(file.filename) || ['.', '..'].includes(file.filename))) {
    throw Object.assign(new Error('Invalid publication media path'), { status: 400 });
  }
  const ref = db.collection('experiments').doc(experimentID), leaseId = randomUUID();
  const { experiment, created } = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data();
    const deletion = await transaction.get(db.collection('experiment_deletions').doc(experimentID));
    if (deletion.exists || data?.deletionPending || data?.deleting || (!data && !uid)) {
      throw Object.assign(new Error('Experiment unavailable'), { status: 410 });
    }
    if (uid && data?.owner && data.owner !== uid) throw Object.assign(new Error('Authenticated user does not own this experiment'), { status: 403 });
    if (data?.publicationLeaseUntil > Date.now()) throw Object.assign(new Error('Another publication is in progress. Retry when it finishes.'), { status: 409 });
    // The HTTP function is bounded to 300 seconds. The lease outlives its last
    // bounded GitHub request, including a terminated publisher.
    const lease = { publicationLeaseId: leaseId, publicationLeaseUntil: Date.now() + 600000 };
    if (data) {
      transaction.set(ref, lease, { merge: true });
      return { experiment: data, created: false };
    }

    // Keep the record unavailable to participants until its first publication.
    const draft = { ...buildExperimentDocument(experimentID, repoName, uid, { active: null }), sessionExportProtocolVersion: 1 };
    transaction.set(ref, { ...draft, ...lease });
    return { experiment: draft, created: true };
  });
  try {
    if (created) await writeLog(experimentID, 'createExperiment');
    const { storageFields = {}, exportDestination, ...repository } = prepare ? await prepare(experiment) : { accessToken, owner };
    const identity = repositoryIdentity(repository.repository);
    if (prepare && (!identity || identity.owner.toLowerCase() !== repository.owner.toLowerCase()
        || identity.name.toLowerCase() !== repoName.toLowerCase())) {
      throw Object.assign(new Error('Could not verify the GitHub repository identity'), { status: 409 });
    }
    if (identity && !experiment.publication?.repository) {
      await db.runTransaction(async transaction => {
        const current = (await transaction.get(ref)).data();
        if (current?.publicationLeaseId !== leaseId || current.publicationLeaseUntil <= Date.now()) {
          throw Object.assign(new Error('Publication ownership changed'), { status: 409 });
        }
        transaction.update(ref, {
          publication: {
            pendingRepository: identity,
            pendingRepositoryCreated: repository.createdRepository === true
              || (current.publication?.pendingRepository?.id === identity.id && current.publication.pendingRepositoryCreated === true),
          },
        });
      });
    }
    const candidate = { ...experiment, ...storageFields };
    const fallbackProvider = candidate.storageProvider || 'googledrive';
    const provider = exportDestination?.provider ?? (getStorageProvider(fallbackProvider)?.id ?? fallbackProvider);
    const configuration = { storageProvider: provider, exportDestination: exportDestination ?? { provider, owner: candidate.owner ?? uid ?? null,
      folder: resolveFolderIdentifier(provider, candidate) }, validation: { useValidation: experiment.useValidation === true,
      allowJSON: experiment.allowJSON !== false, allowCSV: experiment.allowCSV !== false, requiredFields: experiment.requiredFields || [] } };
    const mediaUploadResults = await uploadMediaFiles(repository.accessToken, repository.owner, repoName, mediaFiles);
    if (mediaUploadResults.length !== mediaFiles.length || mediaUploadResults.some(file => !file.success)) throw new Error('Experiment media could not be uploaded');
    const uploaded = await uploadFileGithub(repository.accessToken, repository.owner, repoName, 'index.html', htmlContent, 'Publish experiment HTML');
    if (!uploaded.success) throw new Error('Experiment HTML could not be uploaded');
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(ref), current = snapshot.data();
      if (!current || current.deletionPending || current.deleting) throw Object.assign(new Error('Experiment unavailable'), { status: 410 });
      if (current.publicationLeaseId !== leaseId || current.publicationLeaseUntil <= Date.now()) {
        throw Object.assign(new Error('Publication ownership changed'), { status: 409 });
      }
      const activate = current.active == null && !current.publishedConfiguration && !current.storageProvider && storageFields.storageProvider;
      // update replaces this map, including settings removed in a republish.
      transaction.update(ref, {
        ...storageFields,
        ...(activate && { active: true }),
        ...(uid && !current.owner && { owner: uid }),
        publishedConfiguration: configuration,
        ...(identity && { publication: { repository: identity } }),
        sessionExportProtocolVersion: 1,
        ...releasedLease,
      });
    });
    return { mediaUploadResults, ...repository };
  } catch (error) {
    try {
      await db.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref);
        if (snapshot.data()?.publicationLeaseId === leaseId) transaction.update(ref, releasedLease);
      });
    } catch (releaseError) {
      console.warn('Could not release publication lease:', releaseError.message);
    }
    throw error;
  }
}
