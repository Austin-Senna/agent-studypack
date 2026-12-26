// The section schema, shared by the verifier, the build and the page: which sections are skills with
// a level, and the one-time mapping of documents written before priorities and roles existed.
import { linearOrder } from './tree.js';

export const KINDS = ['background', 'main'];
export const PRIORITY_NAMES = ['main line', 'supporting', 'supplemental'];
export const ROLES = ['idea', 'example', 'problem', 'derivation', 'result'];

export function roleOf(node) { return node.role ?? 'idea'; }

// A skill is an umbrella: a top-level P0 or P1 section under Main. It is what the tutor asks about and
// levels; everything under it is its material and has no level of its own.
export function isUmbrella(node) { return node.kind === 'main' && !node.parent && node.priority <= 1; }
export function umbrellas(nodes) { return linearOrder(nodes).filter(isUmbrella); }

// How much of a topic is quizzed, chosen when it is planned and kept in meta.tutor: every umbrella
// ('full', the default), the P0 umbrellas only ('light'), or nothing ('off': the chat only answers).
// It decides which sections need quiz fields and which have a level.
export const TUTOR_DEPTHS = ['off', 'light', 'full'];
export function tutorDepth(doc) { return doc.meta?.tutor ?? 'full'; }
export function skills(doc) {
  const depth = tutorDepth(doc);
  return umbrellas(doc.nodes ?? []).filter(n => depth === 'full' || (depth === 'light' && n.priority === 0));
}

// The main ideas at any depth: what must be written in full, whether or not it has a level.
export function isMainIdea(node) {
  return node.kind === 'main' && node.priority <= 1 && roleOf(node) === 'idea';
}

const LEGACY = {
  prereq: () => ({ kind: 'background', priority: 1 }),
  core: (n) => ({ kind: 'main', priority: n.central ? 0 : 1 }),
  extension: () => ({ kind: 'main', priority: 2 }),
};

export function isLegacy(doc) { return (doc.nodes ?? []).some(n => n.kind in LEGACY); }

export function upgrade(doc) {
  if (!isLegacy(doc)) return doc;
  return { ...doc, nodes: doc.nodes.map(upgradeNode) };
}

function upgradeNode(node) {
  const { central, quiz, ...rest } = node;
  const out = { ...rest, ...LEGACY[node.kind]?.(node) };
  if (quiz) {
    const { mcq, selfExplain, selfExplainAnswer, predict, ...kept } = quiz;
    out.quiz = { ...kept };
    if (mcq) out.quiz.check = mcq.map(upgradeMcq);
    if (selfExplain) Object.assign(out.quiz, { ask: selfExplain, askAnswer: selfExplainAnswer });
  }
  return out;
}

// The old question-level explanation becomes the right option's reason when it had none.
function upgradeMcq({ stem, options, explanation }) {
  return { type: 'mcq', stem, options: (options ?? []).map(o => o.correct ? { ...o, why: o.why || explanation } : o) };
}
