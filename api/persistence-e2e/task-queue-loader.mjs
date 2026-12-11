// Cloud Tasks is the only Firebase service replaced in this harness. HTTP
// handlers, Firestore transactions, RTDB rules and provider adapters stay real.
import { instrumentInputs } from '../../benchmarks/persistence/instrument-inputs.mjs';

const experiment = new URL('../functions/experiment/', import.meta.url).href;
const inputs = new URL('../../benchmarks/persistence/node-inputs.mjs', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === 'firebase-admin/functions') return { url: new URL('./task-queue.mjs', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}

export async function load(url, context, next) {
  const loaded = await next(url, context);
  if (loaded.format !== 'module' || !url.startsWith(experiment) || !url.endsWith('.js')) return loaded;

  // Advance the experiment clock without changing the SDK's real deadlines.
  const scope = 'api/functions/experiment/' + url.slice(experiment.length);
  const source = instrumentInputs(loaded.source.toString(), { scope });
  return { ...loaded, source: `import { nodeInputs as __costInputs } from ${JSON.stringify(inputs)};\n${source}` };
}
