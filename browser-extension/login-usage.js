// One writer in the extension worker. Persist only opaque entry IDs and counts,
// scoped to the current Thingtime account and selected provider origin.
export function createLoginUsage(storage) {
  let writes = Promise.resolve();
  const scope = (origin, owner) => `passwordUsage:${JSON.stringify([origin, owner])}`;
  const read = async key => (await storage.get(key))[key] || {};
  const count = (counts, id) => Object.hasOwn(counts, id) && Number.isSafeInteger(counts[id]) ? counts[id] : 0;
  return {
    async decorate(origin, owner, entries) {
      await writes;
      const counts = await read(scope(origin, owner));
      return entries.map(entry => ({...entry, uses:count(counts, entry.id)}));
    },
    record(origin, owner, id) {
      const key = scope(origin, owner);
      writes = writes.then(async () => {
        const counts = await read(key);
        await storage.set({[key]:{...counts,[id]:count(counts,id)+1}});
      }).catch(() => {}); // A storage failure cannot replay an already delivered fill.
      return writes;
    }
  };
}

export function matchesLoginOrigin(entry, origin) {
  if (Array.isArray(entry.origins)) return entry.origins.includes(origin);
  const url = new URL(origin);
  return url.protocol === 'https:' && !url.port &&
    entry.domains?.some(domain => domain.toLowerCase() === url.hostname);
}
