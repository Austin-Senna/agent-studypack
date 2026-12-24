// Where a reader's state lives: small named documents, kept in this browser and, when the page has
// the artifact's db, in the reader's private collection there so they follow them between devices.
// Every localStorage path is wrapped: private windows, blocked site data and quota limits all throw
// or return null, and the page must render correctly in all of those cases.

const PREFIX = 'topic-explainer:';
const OLD_PREFIX = 'research-explainer:';

function defaultBacking() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function createStore(slug, backing = defaultBacking(), prefix = PREFIX) {
  const key = prefix + slug;
  return {
    load() {
      try {
        const raw = backing?.getItem(key);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch { return {}; }
    },
    save(obj) {
      try {
        backing.setItem(key, JSON.stringify(obj));
        return true;
      } catch { return false; }
    },
    clear() {
      try { backing.removeItem(key); return true; } catch { return false; }
    },
  };
}

// What this page saved before the skill was renamed; read once, never written.
export function loadOld(slug, backing = defaultBacking()) { return createStore(slug, backing, OLD_PREFIX).load(); }

export const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// Key order is not meaning: the db may hand a document back in another order.
const canon = (v) => JSON.stringify(v, (_, x) => isMap(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => p < q ? -1 : 1)) : x);
export function sameDoc(a, b) { return canon(a) === canon(b); }

// Every field, and every entry of a map field (one section's level, one tick), carries the time it
// last changed, in `at`. So a tick made on a phone holding last week's copy moves that tick only.
export function stamp(doc, changes, now) {
  const at = { ...doc.at };
  for (const [k, v] of Object.entries(changes)) {
    if (!isMap(v)) { if (!sameDoc(v, doc[k])) at[k] = now; continue; }
    for (const e of Object.keys(v)) if (!sameDoc(v[e], doc[k]?.[e])) at[`${k}/${e}`] = now;
  }
  return { ...doc, ...changes, at };
}

// Two copies of one document, from two devices: the newer value wins, field by field.
export function mergeDocs(a, b) {
  const out = { at: { ...a.at } };
  const pick = (path, x, y) => {
    const useB = x === undefined || (y !== undefined && (b.at?.[path] ?? 0) > (a.at?.[path] ?? 0));
    if (useB && b.at?.[path]) out.at[path] = b.at[path];
    return useB ? y : x;
  };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'at') continue;
    if (!isMap(a[k] ?? b[k])) { out[k] = pick(k, a[k], b[k]); continue; }
    out[k] = {};
    for (const e of new Set([...Object.keys(a[k] ?? {}), ...Object.keys(b[k] ?? {})])) out[k][e] = pick(`${k}/${e}`, a[k]?.[e], b[k]?.[e]);
  }
  return out;
}

export function createDocs(packKey, names, backing = defaultBacking()) {
  const cache = new Map();
  const listeners = [];
  const unsaved = new Set(); // names whose newest copy the db does not have yet
  const writing = new Map(); // name -> the copy on its way to the db
  let remote = null;         // set only once the db has answered: a write before that could erase what it holds
  const local = (name) => createStore(`${packKey}:${name}`, backing);

  function get(name) {
    if (!cache.has(name)) cache.set(name, local(name).load());
    return cache.get(name);
  }
  function keep(name, doc) { cache.set(name, doc); local(name).save(doc); }
  function notify() { for (const f of listeners) f(); }

  async function push(name) {
    if (!remote || writing.has(name)) return;
    // One write at a time per document; whatever changed meanwhile goes in the next one.
    while (remote && unsaved.delete(name)) {
      writing.set(name, JSON.parse(JSON.stringify(get(name))));
      try {
        await remote.doc(name).set(writing.get(name));
      } catch {
        if (unsaved.has(name)) continue;
        unsaved.add(name); // nothing newer to send: wait for the next change or snapshot
        break;
      }
    }
    writing.delete(name);
  }
  function pushAll() { for (const name of [...unsaved]) push(name); }

  return {
    get,
    set(name, changes) {
      if (Object.entries(changes).every(([k, v]) => sameDoc(v, get(name)[k]))) return;
      keep(name, stamp(get(name), changes, Date.now()));
      if (names.includes(name)) { unsaved.add(name); pushAll(); }
      notify();
    },
    // Another tab of the pack saved something.
    reload() { cache.clear(); notify(); },
    onChange(f) { listeners.push(f); },
    connect(collection) {
      collection.onSnapshot((snap) => {
        const theirs = new Map(snap.docs.map(d => [d.id, d.data()]));
        let changed = false;
        for (const name of names) {
          const saved = theirs.get(name) ?? {};
          const merged = mergeDocs(get(name), saved);
          if (!sameDoc(merged, get(name))) { keep(name, merged); changed = true; }
          // A cached snapshot says what an earlier visit saw, not what is stored. A copy on its way
          // replaces what is stored, so that is the one to compare with.
          if (!snap.metadata.fromCache && !sameDoc(merged, writing.get(name) ?? saved) && Object.keys(merged.at).length) unsaved.add(name);
        }
        if (changed) notify();
        if (snap.metadata.fromCache) return;
        remote = collection;
        pushAll();
      }, () => { remote = null; });
    },
  };
}
