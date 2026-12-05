export function repositoryIdentity(repository) {
  if (repository == null) return null;
  const { id, owner, name } = repository;
  if (!(Number.isSafeInteger(id) && id > 0) && !(typeof id === 'string' && /^[\w-]{1,100}$/.test(id))) return null;
  if (typeof owner !== 'string' || !/^[\w-]{1,100}$/.test(owner)
      || typeof name !== 'string' || !/^[\w.-]{1,100}$/.test(name) || ['.', '..'].includes(name)) return null;
  return { id, owner, name };
}
