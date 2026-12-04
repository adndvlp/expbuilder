import { simulatedIntegration } from './simulated-storage.mjs';

const registryUrl = new URL('../functions/experiment/storage-provider-registry.js', import.meta.url).href;
const manifestUrl = new URL('../functions/oauth/integrations.json', import.meta.url).href;
const fixtureUrl = new URL('./simulated-storage.mjs', import.meta.url).href;

export async function load(url, context, next) {
  const loaded = await next(url, context);
  if (url === manifestUrl) {
    return { ...loaded, source: JSON.stringify([...JSON.parse(String(loaded.source)), simulatedIntegration]) };
  }
  if (url === registryUrl) {
    const source = String(loaded.source);
    const declaration = 'const providers = [';
    if (!source.includes(declaration)) throw new Error('Could not register the simulated storage adapter');
    return { ...loaded, source: `import { simulatedStorageProvider } from ${JSON.stringify(fixtureUrl)};\n`
      + source.replace(declaration, declaration + '\n  simulatedStorageProvider,') };
  }
  return loaded;
}
