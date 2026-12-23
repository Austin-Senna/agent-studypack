// The section schema, shared by the verifier, the build and the page: which sections the tutor
// tracks, and the one-time mapping of documents written before priorities and roles existed.
import { linearOrder } from './tree.js';

export const KINDS = ['background', 'main'];
export const PRIORITY_NAMES = ['main line', 'supporting', 'supplemental'];
export const ROLES = ['idea', 'example', 'problem', 'derivation', 'result'];

export function roleOf(node) { return node.role ?? 'idea'; }

// Tracked sections carry a tutor level: the main ideas, never background, extras or their material.
export function isTracked(node) {
  return node.kind === 'main' && node.priority <= 1 && roleOf(node) === 'idea';
}
export function trackedNodes(nodes) { return linearOrder(nodes).filter(isTracked); }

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
