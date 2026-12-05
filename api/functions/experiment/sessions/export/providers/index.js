import { getStorageProvider } from '../../../storage-provider-registry.js';
import { exportError } from '../contract.js';

export async function createExportAdapter(destination, tokenOverride) {
  const provider = getStorageProvider(destination.provider);
  if (!provider?.createCsvAdapter) {
    throw exportError('Unknown storage provider', { attention: true });
  }

  let token = tokenOverride;
  if (!token) {
    const { getValidToken } = await import('../../../../oauth/index.js');
    const result = await getValidToken(provider.id, destination.owner);
    if (!result.success) {
      if (result.retryable) {
        throw exportError('Storage credentials temporarily unavailable', {
          status: 503,
          retryable: true,
          code: result.code || 'OAUTH_UNKNOWN',
        });
      }
      throw exportError('Storage credentials require attention', {
        status: 401,
        code: result.code || 'OAUTH_UNKNOWN',
      });
    }
    token = result.access_token;
  }
  return provider.createCsvAdapter({ ...destination, provider: provider.id }, token);
}
