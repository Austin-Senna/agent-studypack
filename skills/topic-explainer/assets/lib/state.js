// The reader's state as documents: one per topic (ticks, quick-check answers, levels, recall), one
// for the conversation. The tutor works on the whole pack at once; this puts it together and apart.
import { createTutor, normalizeSkill, umbrellaOf, PLACEMENT_LEVEL, OWN } from './tutor.js';
import { sameDoc } from './storage.js';

const topicDoc = (id) => `topic-${id}`;
const topicOf = (ref) => ref.split('#')[0];

export function docNames(topicIds) { return ['chat', 'pages', ...[...topicIds, OWN].map(topicDoc)]; }

// `topics` is the pack's outline: [{ id, title, sections: [{ref, title, priority, parts}], known: [ref] }].
export function readTutor(docs, topics) {
  const saved = [...topics.map(t => t.id), OWN].map(id => docs.get(topicDoc(id)));
  const placed = Object.fromEntries(topics.flatMap(t => t.known).map(ref => [ref, normalizeSkill({ level: PLACEMENT_LEVEL })]));
  const sections = topics.flatMap(t => t.sections);
  // Levels were once kept on every section: one saved against a section inside an umbrella is dropped.
  const skills = saved.flatMap(d => Object.entries(d.skills ?? {})).filter(([ref]) => umbrellaOf(sections, ref) === ref);
  return createTutor({
    ...docs.get('chat').tutor,
    skills: { ...placed, ...Object.fromEntries(skills) },
    misconceptions: saved.flatMap(d => d.misconceptions ?? []),
    recall: saved.flatMap(d => d.recall ?? []),
    own: docs.get(topicDoc(OWN)).own,
  });
}

export function writeTutor(docs, topics, { skills, misconceptions, recall, own, ...rest }) {
  for (const id of [...topics.map(t => t.id), OWN]) {
    const mine = (list) => list.filter(x => topicOf(x.node) === id);
    const next = {
      skills: Object.fromEntries(Object.entries(skills).filter(([ref]) => topicOf(ref) === id)),
      misconceptions: mine(misconceptions), recall: mine(recall),
    };
    const { skills: s = {}, misconceptions: m = [], recall: r = [] } = docs.get(topicDoc(id));
    if (!sameDoc(next, { skills: s, misconceptions: m, recall: r })) docs.set(topicDoc(id), next);
  }
  if (Object.keys(own).length) docs.set(topicDoc(OWN), { own });
  docs.set('chat', { tutor: rest });
}

// What the reader ticked, their own "read it, think I get it": refs of sections, and ids of whole pages.
export function ticksOf(docs, topics) {
  return new Set(['pages', ...topics.map(t => topicDoc(t.id))]
    .flatMap(name => Object.entries(docs.get(name).ticks ?? {}).filter(([, on]) => on).map(([id]) => id)));
}
export function toggleTick(docs, ref) {
  const { ticks = {} } = docs.get(topicDoc(topicOf(ref)));
  docs.set(topicDoc(topicOf(ref)), { ticks: { ...ticks, [ref]: !ticks[ref] } });
}

export function checksOf(docs, topicId) { return docs.get(topicDoc(topicId)).checks ?? {}; }
// Keeps the first pick only, and says whether this was it.
export function saveCheck(docs, topicId, nodeId, chosen) {
  const checks = checksOf(docs, topicId);
  if (nodeId in checks) return false;
  docs.set(topicDoc(topicId), { checks: { ...checks, [nodeId]: chosen } });
  return true;
}

// What a page built before the rename saved in this browser, taken over once.
export function takeOver(docs, topicId, old) {
  if (Object.keys(docs.get(topicDoc(topicId))).length || !(old.marked || old.tutor)) return;
  const ref = (id) => `${topicId}#${id}`;
  const byRef = (map) => Object.fromEntries(Object.entries(map ?? {}).map(([id, v]) => [ref(id), v]));
  docs.set(topicDoc(topicId), {
    ticks: byRef(old.marked),
    skills: byRef(old.tutor?.skills),
    misconceptions: (old.tutor?.misconceptions ?? []).map(m => ({ ...m, node: ref(m.node) })),
  });
  if (!docs.get('chat').thread && old.chat?.length) {
    docs.set('chat', { thread: old.chat.map(({ role, content }) => ({ role, content })) });
  }
}
