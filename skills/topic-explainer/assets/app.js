// What every page of a pack shares: which page this is, the reader's state, and the pack itself.
// A page built alone is a pack of one topic.
import { createDocs, loadOld } from './lib/storage.js';
import { docNames, readTutor, writeTutor, ticksOf, takeOver } from './lib/state.js';
import { upgrade } from './lib/schema.js';
import { skillRows, ownTopic, isOwn, OWN } from './lib/tutor.js';
import { createPack, outline, withOwn } from './lib/pack.js';

export function createApp() {
  const bundle = window.PACK ?? null; // written into every bundle page by studypack's nav.py
  const doc = window.NODES ? upgrade(window.NODES) : null;
  const slug = doc?.meta?.slug ?? 'explainer';
  const page = bundle?.page ?? slug;
  const topicId = doc ? page : null;
  const topics = bundle?.topics ?? [outline(topicId, doc)];
  const key = bundle?.key ?? slug;
  const topicIds = topics.map(t => t.id);
  const docs = createDocs(key, docNames(topicIds));
  // One theme for the pack, kept with the synced state so every page and device gets it.
  const applyTheme = () => { document.documentElement.dataset.theme = docs.get('pages').theme ?? ''; };
  docs.onChange(applyTheme);
  applyTheme();
  (document.querySelector('#theme-toggle') ?? addThemeToggle()).addEventListener('click', () => {
    const now = document.documentElement.dataset.theme;
    const dark = now ? now === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    docs.set('pages', { theme: dark ? 'light' : 'dark' });
  });
  if (doc) takeOver(docs, topicId, loadOld(slug));

  // No umbrella, or the tutor hidden: nothing to quiz on or level. A question a tutor left open before
  // that (the pack was rebuilt at another quiz depth) is dropped, or the next message would be graded.
  const tutorMode = window.TUTOR !== 'off' && topics.some(t => t.sections.length);
  const tutor = () => {
    const saved = readTutor(docs, topics);
    return tutorMode ? saved : { ...saved, pending: null, mixed: null };
  };

  let pack = null;
  async function loadPack() {
    pack ??= createPack(bundle ? await fetchPack() : { topics: [{ ...doc, id: topicId }], sources: window.SOURCES ?? [] });
    return withOwn(pack, tutor());
  }

  if (bundle) syncPageTicks(docs, `sp-done:${key}:`);
  addEventListener('storage', (e) => { if (e.key?.startsWith(`topic-explainer:${key}:`)) docs.reload(); });
  connectDb(docs);
  if (!doc) addEventListener('hashchange', () => dispatchEvent(new Event('section-change')));

  return {
    doc, topicId, topics, docs, loadPack,
    openTopic: topicId ?? bundle?.pairs, // code notes belong to the topic they pair
    title: bundle?.title ?? doc?.meta?.title ?? '',
    tutorMode, tutor,
    ticks: () => ticksOf(docs, topics),
    // Level changes are announced so the page can show them move.
    saveTutor(tutor, changes = []) {
      writeTutor(docs, topics, tutor);
      for (const detail of changes) document.dispatchEvent(new CustomEvent('level-change', { detail }));
    },
    rows: (topicId) => {
      const state = tutor();
      return skillRows(state, (topicId === OWN ? ownTopic(state) : topics.find(t => t.id === topicId)).sections);
    },
    href: (ref) => isOwn(ref) ? null : ref.startsWith(`${page}#`) ? ref.slice(ref.indexOf('#')) : ref.replace('#', '.html#'),
    // What the reader has open; the topic page replaces this with the section in view. On code notes,
    // `umbrella` is what the section in view is credited to.
    here: () => ({ ref: null, umbrella: umbrellaInView(bundle?.views ?? {}), title: document.title, text: (document.querySelector('.view.on, main') ?? document.body).innerText.slice(0, 8000) }),
    quizMe: null, // set by the chat once it can ask
  };
}

// A notes page of one section shows it without a view around it.
function umbrellaInView(views) {
  const open = document.querySelector('.view.on');
  return open ? views[open.dataset.v] : Object.values(views)[0];
}

// Topic pages and the hub have the button in their markup; code notes, mocks and sources do not.
function addThemeToggle() {
  const button = document.createElement('button');
  button.className = 'theme-toggle';
  button.id = 'theme-toggle';
  button.type = 'button';
  button.textContent = 'Theme';
  document.body.prepend(button);
  return button;
}

async function fetchPack() {
  const res = await fetch('pack.json').catch(() => null);
  if (!res?.ok) throw { code: 'pack_unavailable' };
  return res.json();
}

async function connectDb(docs) {
  const [db, user] = await Promise.all(['db', 'user'].map(name => window.claude?.use?.(name)));
  const id = db && await user?.id();
  if (id) docs.connect(db.collection(`data/users/${id}`));
}

// The hub keeps a tick per page in localStorage; carry those along too.
function syncPageTicks(docs, prefix) {
  const local = () => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith(prefix))
    .map(k => [k.slice(prefix.length), localStorage.getItem(k) === '1']));
  const push = () => { try { docs.set('pages', { ticks: { ...docs.get('pages').ticks, ...local() } }); } catch { /* no storage here */ } };
  const pull = () => {
    try {
      const now = local();
      const changed = Object.entries(docs.get('pages').ticks ?? {}).filter(([id, on]) => on !== Boolean(now[id]));
      for (const [id, on] of changed) localStorage.setItem(prefix + id, on ? '1' : '0');
      if (changed.length) dispatchEvent(new Event('sp-ticks'));
    } catch { /* no storage here */ }
  };
  push();
  addEventListener('sp-ticks', push);
  docs.onChange(pull);
}
