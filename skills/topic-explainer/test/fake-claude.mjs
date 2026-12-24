// A stand-in for the viewer's `claude`: sampling answers from a script, and a db that keeps
// documents in memory and tells its listeners. A reply or verdict with a `code` is thrown, the way
// a failed call is. Self-contained, so preview.mjs can put it in a page.
export function fakeClaude({ replies = [], verdicts = [], stored = {}, limits = {}, absent = [] } = {}) {
  const calls = [];
  const next = (list) => { const x = list.shift(); if (x?.code) throw x; return x; };
  const docs = new Map(Object.entries(stored));
  const listeners = [];
  const snapshot = (fromCache = false) => ({
    docs: [...docs].map(([id, d]) => ({ id, exists: true, data: () => Object.freeze(structuredClone(d)) })), metadata: { fromCache },
  });
  const sample = async (input, options = {}) => {
    calls.push({ input, options });
    const text = next(replies) ?? 'What happens to a small one-step error when the model runs on its own output?';
    options.onText?.({ text, delta: text });
    return { text, truncated: false, modelTierApplied: options.modelTier };
  };
  sample.json = async (input, options = {}) => { calls.push({ input, options, json: true }); return next(verdicts); };
  sample.limits = async () => ({ maxPromptBytes: 262144, tools: { maxCount: 16 }, images: { maxCount: 4, maxInputBytes: 5 << 20, mediaTypes: ['image/png', 'image/jpeg'] }, ...limits });
  const db = { collection: () => ({
    onSnapshot: (tell) => { listeners.push(tell); tell(snapshot()); return () => {}; },
    doc: (id) => ({ set: async (d) => { docs.set(id, structuredClone(d)); for (const f of listeners) f(snapshot()); } }),
  }) };
  const served = { sample, db, user: { id: async () => 'reader' } };
  return { use: async (name) => absent.includes(name) ? null : served[name] ?? null, calls, docs, snapshot };
}
