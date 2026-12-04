import { getGithubOwner, getGithubToken } from '../../oauth/providers/github/token.js';
import fetch from '../../utils/fetch-with-timeout.js';
import { PROVIDER_ENDPOINTS as endpoints } from '../../utils/provider-endpoints.js';
import { deleteRepositoryGithub, getRepositoryInfo } from './services.js';
import { repositoryIdentity } from './repository-identity.js';

function repositoryError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function needsVerification() {
  return repositoryError(409, 'PUBLICATION_REPOSITORY_UNVERIFIED', 'The original GitHub repository could not be verified.');
}

async function githubConnection(uid) {
  const token = await getGithubToken(uid);
  if (!token.success) {
    throw repositoryError(424, 'GITHUB_RECONNECT_REQUIRED', 'Reconnect the original GitHub account before deleting this experiment.');
  }
  const owner = await getGithubOwner(token.access_token).catch(() => null);
  if (!owner) {
    throw repositoryError(424, 'GITHUB_RECONNECT_REQUIRED', 'Reconnect the original GitHub account before deleting this experiment.');
  }
  return { accessToken: token.access_token, owner };
}

async function verifyRepository(accessToken, owner, name, recorded) {
  const result = await getRepositoryInfo(accessToken, owner, name);
  if (result.errorCode === 401 || result.errorCode === 403) {
    throw repositoryError(424, 'GITHUB_RECONNECT_REQUIRED', 'Check access to the original GitHub repository.');
  }
  if (!result.success && (!result.errorCode || result.errorCode === 429 || result.errorCode >= 500)) {
    throw repositoryError(503, 'GITHUB_UNAVAILABLE', 'The GitHub repository could not be checked. Try again shortly.');
  }
  const repository = result.success && repositoryIdentity(result.repo);
  if (!repository || repository.owner.toLowerCase() !== owner.toLowerCase() || (recorded && recorded.id !== repository.id)) {
    throw needsVerification();
  }
  return repository;
}

async function containsExperiment(accessToken, repository, experimentID) {
  const response = await fetch(
    `${endpoints.github.apiBase}/repos/${repository.owner}/${repository.name}/contents/index.html?ref=main`,
    { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github.v3+json' } },
  );
  if (response.status >= 500) {
    throw repositoryError(503, 'GITHUB_UNAVAILABLE', 'The GitHub publication could not be checked. Try again shortly.');
  }
  if (!response.ok) return false;
  const file = await response.json();
  if (file.type !== 'file' || file.encoding !== 'base64' || typeof file.content !== 'string') return false;
  const html = Buffer.from(file.content, 'base64').toString('utf8');
  const markers = [...html.matchAll(/^\s*window\.JSPSYCH_EXPERIMENT_ID\s*=\s*(['"])([\w-]{1,128})\1;\s*$/gm)];
  return markers.length === 1 && markers[0][2] === experimentID;
}

export async function resolvePublishedRepository(experiment, experimentID, uid) {
  const { accessToken, owner } = await githubConnection(uid);
  const publication = experiment.publication;
  const savedIdentity = publication?.repository ?? publication?.pendingRepository;
  const recorded = repositoryIdentity(savedIdentity);
  if (savedIdentity && !recorded) throw needsVerification();
  const title = typeof experiment.title === 'string' && experiment.title ? experiment.title : experimentID;
  const fromTitle = title.replace(/\s+/g, '-').toLowerCase();
  const candidates = recorded ? [recorded.name] : [...new Set([fromTitle.replace(/[^\w.-]/g, ''), fromTitle.replace(/[^\w-]/g, '')])];
  if (recorded && recorded.owner.toLowerCase() !== owner.toLowerCase()) throw needsVerification();
  for (const candidate of candidates) {
    if (!repositoryIdentity({ id: 1, owner, name: candidate })) continue;
    let repository;
    try {
      repository = await verifyRepository(accessToken, owner, candidate, recorded);
    } catch (error) {
      if (!recorded && error.code === 'PUBLICATION_REPOSITORY_UNVERIFIED') continue;
      throw error;
    }
    if (publication?.repository || (recorded && publication?.pendingRepositoryCreated)
        || await containsExperiment(accessToken, repository, experimentID)) return repository;
  }
  throw needsVerification();
}

export async function removePublishedRepository(uid, recorded) {
  const { accessToken, owner } = await githubConnection(uid);
  if (recorded.owner.toLowerCase() !== owner.toLowerCase()) throw needsVerification();
  const verified = await verifyRepository(accessToken, owner, recorded.name, recorded);
  const result = await deleteRepositoryGithub(accessToken, verified.owner, verified.name);
  if (result.success) return;
  if (result.errorCode === 401 || result.errorCode === 403) {
    throw repositoryError(424, 'GITHUB_RECONNECT_REQUIRED', 'Check permission to delete the original GitHub repository.');
  }
  if (result.errorCode === 404 || result.errorCode === 307) throw needsVerification();
  throw repositoryError(503, 'GITHUB_DELETION_UNCONFIRMED', 'GitHub did not confirm the repository deletion. Try again shortly.');
}
