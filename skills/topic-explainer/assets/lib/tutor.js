// The tutor's decisions: pure state, leveling and what to ask next. No DOM, no storage, no sampling.
//
// The split that makes leveling reliable: Claude only ever (1) grades one answer into a small JSON
// verdict and (2) words the next message (lib/prompts.js). Everything that decides something is
// decided here, in code: what counts as evidence, when a level moves, what the tutor does next, when
// an earlier section comes back for review. A level can therefore never change because of how a reply
// was phrased.
//
// Section ids here are pack-wide refs, `<page>#<node id>`; nothing in this file looks inside one.
// Levels, evidence and strikes belong to an umbrella. A question is about an umbrella as a whole, or
// about one part of it when the reader names that part; either way it credits the umbrella.

import { isMap } from './storage.js';

// socratic-tutor's scale, word for word.
export const LEVEL_NAMES = [
  'unaware', 'heard of it', 'can follow along', 'can do with help', 'can do independently', 'can teach it',
];
export const MAX_LEVEL = 5;
export const TARGET_LEVEL = 4;

const CHECKS_TO_RAISE = 2;    // independent correct answers per level
const PAGE_SIGNAL_CEILING = 3; // quiz signals stop counting once a raise would pass "can do with help"
const DEVIL_EVERY = 3;        // every third unprompted right answer gets pushed back on
const REVIEW_GAP = 3;         // graded answers between two spaced reviews, at least
const REVIEW_BASE = 3;        // a level-1 section comes due after this many graded answers; doubles per level
const MIXED_TOPICS = 3;       // finished topics that set off a mixed review
const MIXED_QUESTIONS = 5;
const ASKED_KEPT = 12;         // past questions on one umbrella shown to the model
const ASKED_CHARS = 300;
const MAX_MISCONCEPTIONS = 12;
const MAX_RECALL = 60;        // questions kept per topic
const MAX_NOTE_CHARS = 160;

// A defense is not a check of its own: it is the same question, pushed on. Holding it marks the
// answer it defended (`defended: true`) instead of adding a second, falsely independent check.
const UNPROMPTED = new Set(['recall', 'review']);
const TUTOR_CHECKS = new Set(['recall', 'prompted', 'review']);
const PAGE_SIGNALS = new Set(['mcq']);
const MAX_POINTS = 4;           // what an offered skill would cover
const MAX_TITLE_CHARS = 80;
const RESULTS = new Set(['correct', 'partial', 'wrong', 'offtopic']);

function clampLevel(n) {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_LEVEL, Math.max(0, v)) : 0;
}

export function normalizeSkill(s) {
  return {
    level: clampLevel(s?.level),
    // Correct checks since the last level change: [{kind, teachable?, defended?}]
    evidence: Array.isArray(s?.evidence) ? s.evidence.filter(e => TUTOR_CHECKS.has(e?.kind) || PAGE_SIGNALS.has(e?.kind)) : [],
    strikes: Math.max(0, Number(s?.strikes) || 0), // failed attempts at the question now open
    told: Boolean(s?.told),                        // the answer was just given; the next right answer is not recall
    lastTurn: Math.max(0, Number(s?.lastTurn) || 0),
    covered: Boolean(s?.covered),                  // at least one graded answer
    left: Boolean(s?.left),                        // the tutor moved on; it comes back by review
  };
}

const PENDING_KINDS = ['check', 'retest', 'review', 'defense'];

// Whatever storage hands back (nothing, an older shape, garbage) becomes a usable state.
export function createTutor(saved) {
  const s = isMap(saved) ? saved : {};
  const skills = {};
  for (const [id, v] of Object.entries(isMap(s.skills) ? s.skills : {})) skills[id] = normalizeSkill(v);
  return {
    skills,
    misconceptions: Array.isArray(s.misconceptions) ? s.misconceptions.filter(m => m?.node && m?.text) : [],
    recall: Array.isArray(s.recall) ? s.recall.filter(r => r?.node && r?.q && r?.a) : [], // questions asked, with the model answer
    difficulty: Math.min(2, Math.max(-2, Math.round(Number(s.difficulty)) || 0)),
    turn: Math.max(0, Number(s.turn) || 0),     // graded answers so far; the clock reviews run on
    rights: Math.max(0, Number(s.rights) || 0), // unprompted right answers, for the devil's advocate cadence
    lastReviewTurn: Math.max(0, Number(s.lastReviewTurn) || 0),
    // The question now open: which section, what kind of check, and the partner section when it needs two.
    pending: typeof s.pending?.node === 'string'
      ? { ...refsOf(s.pending), kind: PENDING_KINDS.includes(s.pending.kind) ? s.pending.kind : 'check' } : null,
    // What the running mixed review has yet to ask, [{node, partner?}]; null when none is running.
    mixed: Array.isArray(s.mixed) ? s.mixed.filter(q => typeof q?.node === 'string').map(refsOf) : null,
    reviewed: Array.isArray(s.reviewed) ? s.reviewed : [], // topics that have had their mixed review
    // Skills of the reader's own: ref -> { title, points }, `points` being what the offer said it covers.
    own: Object.fromEntries(Object.entries(isMap(s.own) ? s.own : {}).filter(([, v]) => v?.title)
      .map(([ref, { title, points }]) => [ref, { title, points: Array.isArray(points) ? points : [] }])),
  };
}
function refsOf({ node, partner }) { return typeof partner === 'string' ? { node, partner } : { node }; }

// socratic-tutor places the learner before teaching. The explainer's Phase 3 diagnostic already
// did that in the terminal, so it is read instead of asked again: an umbrella that introduces
// a concept the reader showed they know starts at "can follow along", never higher.
export const PLACEMENT_LEVEL = 2;
export function placement(doc, skills) {
  const ids = new Set(skills.map(n => n.id));
  const known = (doc.diagnostic?.results ?? []).filter(r => r.known === true).map(r => doc.concepts?.[r.concept]?.introducedBy);
  return [...new Set(known.filter(id => ids.has(id)))];
}

// Right answers from cold to the target: one places the skill, the rest raise it.
export const ANSWERS_TO_TARGET = 1 + CHECKS_TO_RAISE * (TARGET_LEVEL - PLACEMENT_LEVEL);

// What the diagnostic found, in one line for the tutor's prompt, so questions are pitched at
// what the reader does and does not already know.
export function diagnosticLine(doc) {
  const results = doc?.diagnostic?.results ?? [];
  const known = results.filter(r => r?.known === true).map(r => r.concept);
  const unknown = results.filter(r => r?.known === false).map(r => r.concept);
  if (!known.length && !unknown.length) return '';
  return `From the reader's diagnostic: knows ${known.join(', ') || 'none of the probed concepts'}; `
    + `did not know ${unknown.join(', ') || 'none'}.`;
}

// The reader's own skills, shaped like a topic to show and save them. They are never among the pack's
// sections, so the tutor asks about one only when the reader names it.
export const OWN = 'own';
export function isOwn(ref) { return ref.startsWith(`${OWN}#`); }
export function ownTopic({ own }) {
  return { id: OWN, title: 'Your own', sections: Object.entries(own).map(([ref, { title }]) => ({ ref, topic: OWN, title, parts: [] })) };
}

// The umbrella a question on this section credits. A section under none (background, P2) is its own.
export function umbrellaOf(sections, ref) {
  return sections.find(s => s.ref === ref || s.parts.some(p => p.ref === ref))?.ref ?? ref;
}

export function skillOf(tutor, id) { return normalizeSkill(tutor?.skills?.[id]); }
export function levelOf(tutor, id) { return clampLevel(tutor?.skills?.[id]?.level); }

function fork(tutor, id) {
  const next = structuredClone(createTutor(tutor));
  if (id) next.skills[id] = normalizeSkill(next.skills[id]);
  return next;
}

// The grader's reply is untrusted: anything that is not exactly the expected shape is no verdict
// at all, and no verdict never moves a level.
export function validateAssessment(raw) {
  if (!raw || typeof raw !== 'object' || !RESULTS.has(raw.result)) return null;
  const note = typeof raw.misconception === 'string' ? raw.misconception.replace(/\s+/g, ' ').trim() : '';
  return {
    result: raw.result,
    teachable: raw.result === 'correct' && raw.teachable === true,
    misconception: raw.result !== 'correct' && raw.result !== 'offtopic' && note ? note.slice(0, MAX_NOTE_CHARS) : null,
  };
}

// The rest of the grader's reply, just as untrusted: what the message was for, and the answer the
// grade was made against. `known` says whether a ref names a real section.
export function readIntent(raw, known) {
  const intent = String(raw?.intent ?? '');
  if (intent === 'skip' || intent === 'question') return { action: intent };
  const ref = intent.match(/^redirect:\s*(\S+)$/)?.[1];
  return ref && known(ref) ? { action: 'redirect', ref } : null;
}
// The skill the model proposes for what no section covers, or null when it is not one that can be offered.
export function readOffer(raw, about) {
  const clean = (t, max) => typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const title = clean(raw?.title, MAX_TITLE_CHARS);
  const points = (Array.isArray(raw?.points) ? raw.points : []).map(p => clean(p, MAX_NOTE_CHARS)).filter(Boolean).slice(0, MAX_POINTS);
  const slug = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return slug && points.length ? { ref: `${OWN}#${slug}`, title, points, about, question: raw.question === true } : null;
}
export function modelAnswer(raw) { return typeof raw?.answer === 'string' ? raw.answer.trim().slice(0, 600) : ''; }

// socratic-tutor: raise only on 2+ independent checks, at least one of them unprompted recall.
// The page's own quiz may stand in for one of the two checks, never for the unprompted one, and
// only up to "can do with help": picking an option, or explaining with the text on screen, shows
// recognition rather than independent use. Level 5 additionally needs a defended answer (the
// adversarial question) and an answer the grader judged clear enough to teach from.
export function canRaise(skill) {
  if (skill.level >= MAX_LEVEL) return false;
  const checks = skill.evidence.filter(e => TUTOR_CHECKS.has(e.kind));
  const unprompted = checks.filter(e => UNPROMPTED.has(e.kind));
  const pageCredit = skill.level < PAGE_SIGNAL_CEILING && skill.evidence.some(e => PAGE_SIGNALS.has(e.kind)) ? 1 : 0;
  if (unprompted.length < 1 || checks.length + pageCredit < CHECKS_TO_RAISE) return false;
  if (skill.level === MAX_LEVEL - 1) {
    return checks.some(e => e.defended) && checks.some(e => e.teachable);
  }
  return true;
}

// The first graded answer on an umbrella nobody has placed yet is the placement: right without help
// puts it at PLACEMENT_LEVEL at once, partly right at 1. Confirming one from cold then takes five
// right answers (one to place, two each for levels 3 and 4), or four when the diagnostic placed it.
// It is not evidence toward 3, and is not one of the answers the devil's advocate counts.
function placesNext(skill) { return !skill.covered && !skill.told && skill.level < PLACEMENT_LEVEL; }

// What still has to happen for the next level, in the reader's words, and whether half of it is
// banked. The meter shows the half, so no right answer goes unseen.
export function nextLevel(skill) {
  if (skill.level >= MAX_LEVEL) return { half: false, text: 'Top level' };
  if (placesNext(skill)) return { half: false, text: `Level ${PLACEMENT_LEVEL}: one right answer without help` };
  if (skill.level === TARGET_LEVEL) {
    return { half: skill.evidence.length > 0, text: 'Level 5: defend an answer under pushback, and explain one well enough to teach' };
  }
  const checks = skill.evidence.filter(e => TUTOR_CHECKS.has(e.kind) || skill.level < PAGE_SIGNAL_CEILING);
  const text = checks.some(e => UNPROMPTED.has(e.kind)) ? 'one more right answer'
    : checks.length ? 'one right answer without help' : 'two right answers, one without help';
  return { half: checks.length > 0, text: `Level ${skill.level + 1}: ${text}` };
}

// The evidence is spent with every move: the next level has to be earned from scratch.
function setLevel(skill, node, to, changes) {
  if (to !== skill.level) changes.push({ node, from: skill.level, to });
  skill.level = to;
  skill.evidence = [];
}
function raiseIfEarned(skill, node, changes) {
  if (canRaise(skill)) setLevel(skill, node, skill.level + 1, changes);
}

export function explainAfter(difficulty) { return difficulty < 0 ? 2 : 3; }

// The order umbrellas are asked in: the topic the reader has open, then the ones they ticked (read, so
// fair to ask), then the rest of the pack. Within a topic, ticked umbrellas come first, otherwise page order.
export function askingOrder(sections, { topic = null, ticks = new Set() } = {}) {
  const topics = [...new Set(sections.map(s => s.topic))];
  const rank = (s) => [s.topic === topic ? 0 : ticks.has(s.topic) ? 1 : 2, topics.indexOf(s.topic), ticks.has(s.ref) ? 0 : 1];
  return [...sections].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }).map(s => s.ref);
}

// Sorts refs, the one asked about longest ago first.
function longestAgo(tutor) { return (a, b) => skillOf(tutor, a).lastTurn - skillOf(tutor, b).lastTurn; }

// The next section below target: first the ones not asked about yet, then the one left longest ago.
export function nextSection(tutor, order, except = null) {
  const open = order.filter(id => id !== except && levelOf(tutor, id) < TARGET_LEVEL);
  return open.find(id => !skillOf(tutor, id).left)
    ?? open.sort(longestAgo(tutor))[0] ?? null;
}

// The section most overdue for an unannounced re-test, or null. Intervals expand with the level
// (3, 3, 6, 12, 24, 48 graded answers), so what is known well comes back rarely and what was only
// just learned comes back soon. Never the section in focus, and never two reviews close together.
export function pickReview(tutor, order, focus) {
  if (tutor.turn - tutor.lastReviewTurn < REVIEW_GAP) return null;
  let best = null;
  for (const id of order) {
    const s = tutor.skills[id];
    if (!s?.covered || id === focus) continue;
    const overdue = (tutor.turn - s.lastTurn) / (REVIEW_BASE * 2 ** Math.max(0, s.level - 1));
    if (overdue >= 1 && (!best || overdue > best.overdue)) best = { id, overdue };
  }
  return best?.id ?? null;
}

// The topics a mixed review is due on: finished (every umbrella at target) and not reviewed yet, once
// there are three of them or the whole pack is finished.
function topicsDue(tutor, sections) {
  const topics = [...new Set(sections.map(s => s.topic))];
  const finished = topics.filter(t => sections.every(s => s.topic !== t || levelOf(tutor, s.ref) >= TARGET_LEVEL));
  const due = finished.filter(t => !tutor.reviewed.includes(t));
  return due.length >= MIXED_TOPICS || finished.length === topics.length ? due : [];
}

// The topics take turns, each giving the umbrella it was asked about longest ago.
function takingTurns(tutor, sections) {
  const older = longestAgo(tutor);
  const oldest = [...sections].sort((a, b) => older(a.ref, b.ref));
  const turnOf = (s) => oldest.filter(o => o.topic === s.topic).indexOf(s);
  return [...oldest].sort((a, b) => turnOf(a) - turnOf(b));
}

// A mixed review's questions, on `sections`. The partner is from another topic of `pool`, and one not
// asked about itself while they last.
export function mixedQuestions(tutor, sections, pool = sections) {
  const targets = takingTurns(tutor, sections).slice(0, MIXED_QUESTIONS);
  const spare = takingTurns(tutor, pool).filter(s => !targets.includes(s));
  return targets.map((s, i) => {
    const others = [...spare.slice(i), ...targets.slice(i + 1), ...spare, ...targets];
    return refsOf({ node: s.ref, partner: others.find(o => o.topic !== s.topic)?.ref });
  });
}

// Where "Quiz me" starts: the umbrella in view while it is below target, else the next one, else
// (the pack is complete) the one asked about longest ago.
export function startSection(tutor, inView, { order, sections = [] }) {
  const umbrella = umbrellaOf(sections, inView);
  return order.includes(umbrella) && levelOf(tutor, umbrella) < TARGET_LEVEL ? umbrella
    : nextSection(tutor, order) ?? [...order].sort(longestAgo(tutor))[0];
}

function settle(tutor, move, changes = []) {
  tutor.pending = move.type === 'complete' ? null : { ...refsOf(move), kind: move.kind }; // 'complete' ends on a statement
  return { tutor, move, changes };
}

// The tutor leaves a section after one right answer, or after it had to give the answer. Either way
// the section comes back: through review, or from nextSection once everything else has been asked.
// A running mixed review goes on first, however the last question ended. In a complete pack every
// question is a review.
function moveOn(next, from, { order, sections }, changes, after) {
  next.skills[from].left = true;
  let review = next.mixed?.shift();
  let starts = null;
  const ended = next.mixed && !review;
  if (ended) next.mixed = null;
  if (after === 'correct' && !review) {
    const due = topicsDue(next, sections);
    if (due.length) {
      const targets = sections.filter(s => due.includes(s.topic));
      next.mixed = mixedQuestions(next, targets, nextSection(next, order) ? targets : sections);
      next.reviewed.push(...due);
      starts = { questions: next.mixed.length, topics: Math.min(due.length, next.mixed.length) };
      review = next.mixed.shift();
    } else if (!ended) {
      const node = pickReview(next, order, from);
      review = node && { node };
    }
  }
  if (!review && !nextSection(next, order)) {
    if (ended) return settle(next, { type: 'complete', node: from, after }, changes);
    review = { node: order.filter(id => id !== from).sort(longestAgo(next))[0] ?? from };
  }
  if (review) {
    next.lastReviewTurn = next.turn;
    return settle(next, { type: 'review', ...review, kind: 'review', after, starts }, changes);
  }
  return settle(next, { type: 'question', node: nextSection(next, order, from) ?? from, kind: 'check', after }, changes);
}

// THE transition. Given the state and a validated verdict on the open question, return the new
// state, the tutor's next move and any level changes. Pure.
//   move.type: question | narrow | probe | explain | devil | review | reask | complete
// `order` is the umbrellas in asking order, `sections` the same with their parts. A section under no
// umbrella (background or P2, asked about on request) is graded but never leveled; a skill of the
// reader's own is leveled though it is in neither.
export function applyAssessment(tutor, assessment, { order = [], sections = [] } = {}) {
  const pending = tutor.pending;
  const id = umbrellaOf(sections, pending.node);
  // Nothing gradable: no evidence, no level change.
  if (!assessment || assessment.result === 'offtopic') {
    return settle(fork(tutor), { type: 'reask', ...pending });
  }

  const next = fork(tutor, id);
  const skill = next.skills[id];
  const changes = [];
  const leveled = order.includes(id) || id in next.own;
  const placing = leveled && placesNext(skill);
  next.turn += 1;
  skill.lastTurn = next.turn;
  skill.covered = true;

  if (placing && assessment.result === 'correct') {
    setLevel(skill, id, PLACEMENT_LEVEL, changes);
    return moveOn(next, id, { order, sections }, changes, 'correct');
  }
  if (assessment.result === 'correct') {
    const prompted = skill.told || skill.strikes > 0;
    skill.strikes = 0;
    skill.told = false;
    if (pending.kind === 'defense') {
      // The answer held under pressure: it now counts as defended, and the raise it was waiting
      // on (if any) can happen.
      const held = skill.evidence.findLast(e => e.kind === 'recall');
      if (held) {
        held.defended = true;
        if (assessment.teachable) held.teachable = true;
      }
    } else {
      const kind = pending.kind === 'review' ? 'review' : prompted ? 'prompted' : 'recall';
      skill.evidence.push(assessment.teachable ? { kind, teachable: true } : { kind });
      if (kind !== 'prompted') {
        next.misconceptions = next.misconceptions.map(m => m.node === pending.node ? { ...m, fixed: true } : m);
      }
      if (kind === 'recall') {
        next.rights += 1;
        // Pushed back on before it can count: no raise until the defense is in.
        if (next.rights % DEVIL_EVERY === 0) {
          return settle(next, { type: 'devil', node: pending.node, kind: 'defense' }, changes);
        }
      }
    }
    if (leveled) raiseIfEarned(skill, id, changes);
    return moveOn(next, id, { order, sections }, changes, 'correct');
  }

  // Wrong, or partial. A vague or half-right answer is not a right answer.
  if (assessment.misconception) {
    const others = next.misconceptions.filter(m => m.node !== pending.node || m.text !== assessment.misconception);
    next.misconceptions = [...others, { node: pending.node, text: assessment.misconception }].slice(-MAX_MISCONCEPTIONS);
  }
  skill.told = false;
  if (placing && assessment.result === 'partial' && skill.level === 0) setLevel(skill, id, 1, changes);
  if (pending.kind === 'review') {
    // socratic-tutor: a failed review lowers the level, and the section is revisited. A mixed review
    // states the answer and goes on, so there the section comes back in the normal order.
    setLevel(skill, id, Math.max(0, skill.level - 1), changes);
    if (next.mixed) {
      skill.strikes = 0;
      skill.told = true;
      return moveOn(next, id, { order, sections }, changes, 'missed');
    }
    skill.strikes = 1;
    return settle(next, { type: 'narrow', node: pending.node, kind: 'check', after: 'review' }, changes);
  }
  if (pending.kind === 'defense') {
    // An answer the reader gave up under pressure was not held: take back the credit it earned.
    const given = skill.evidence.findLastIndex(e => e.kind === 'recall');
    if (given >= 0) skill.evidence.splice(given, 1);
    skill.strikes = 1;
    return settle(next, { type: 'narrow', node: pending.node, kind: 'check', after: 'defense' }, changes);
  }
  if (pending.kind === 'retest') {
    // The answer was already given once. Drilling it now would test short-term memory.
    skill.strikes = 0;
    return moveOn(next, id, { order, sections }, changes, 'missed');
  }
  skill.strikes += 1;
  if (skill.strikes >= explainAfter(next.difficulty)) {
    skill.strikes = 0;
    skill.told = true;
    return settle(next, { type: 'explain', node: pending.node, kind: 'retest' }, changes);
  }
  const type = assessment.result === 'partial' ? 'probe' : 'narrow';
  return settle(next, { type, node: pending.node, kind: 'check' }, changes);
}

// Ask about one section: when the tutor starts ('open') or because the reader named it ('redirect').
// It only starts on one at target when the pack is complete, and then the question is a review.
export function openMove(tutor, node, after = 'open', { sections = [] } = {}) {
  const id = umbrellaOf(sections, node);
  const next = fork(tutor, id);
  next.skills[id].strikes = 0;
  const kind = after === 'open' && levelOf(next, id) >= TARGET_LEVEL ? 'review' : 'check';
  return settle(next, { type: 'question', node, kind, after });
}

// "skip": on to the next umbrella, with nothing recorded about this one.
export function skipMove(tutor, ctx) {
  const id = umbrellaOf(ctx.sections, tutor.pending.node);
  const next = fork(tutor, id);
  next.skills[id].strikes = 0;
  return moveOn(next, id, ctx, [], 'skip');
}

// "just tell me" and "show me an example": the open question is answered, or shown worked, for this
// question only. Being told is recorded, so the re-test cannot count as unprompted recall.
export function tellMove(tutor, type = 'tell', { sections = [] } = {}) {
  const id = umbrellaOf(sections, tutor.pending.node);
  const next = fork(tutor, id);
  next.skills[id].told = true;
  next.skills[id].strikes = 0;
  return settle(next, { type, ...tutor.pending, kind: 'retest' });
}

// "harder" / "easier": the open question is asked again at the new difficulty. No grading.
export function difficultyMove(tutor, delta) {
  const next = fork(tutor);
  next.difficulty = Math.min(2, Math.max(-2, next.difficulty + Math.sign(delta)));
  return settle(next, { type: 'question', ...tutor.pending, after: delta > 0 ? 'harder' : 'easier' });
}

// One turn of the conversation: what the reader did (`action`), the grader's reply when it was an
// answer (`raw`), and the section they named or have in view (`ref`). Returns the new state, the
// tutor's move, any level changes, and, for an answer, what the recall list should keep.
export function takeTurn(tutor, { action, ref = null, raw = null }, ctx) {
  const intent = action === 'answer' && tutor.pending ? readIntent(raw, ctx.known) : null;
  if (intent) return takeTurn(tutor, intent, ctx);
  // A question of the reader's own changes nothing: whatever was open stays open.
  if (action === 'question' || (action === 'answer' && !tutor.pending)) return { tutor, move: { type: 'answer' }, changes: [] };
  if (action === 'redirect') return openMove(tutor, ref, 'redirect', ctx);
  if (action === 'start' || !tutor.pending) return openMove(tutor, startSection(tutor, ref, ctx), 'open');
  switch (action) {
    case 'skip': return skipMove(tutor, ctx);
    case 'tell': case 'example': return tellMove(tutor, action, ctx);
    case 'harder': case 'easier': return difficultyMove(tutor, action === 'harder' ? 1 : -1);
    default: {
      const verdict = validateAssessment(raw);
      const graded = verdict && verdict.result !== 'offtopic' ? { node: tutor.pending.node, result: verdict.result, answer: modelAnswer(raw) } : null;
      return { ...applyAssessment(tutor, verdict, ctx), graded };
    }
  }
}

const COMMANDS = {
  'quiz me': 'start', harder: 'harder', easier: 'easier', skip: 'skip', 'just tell me': 'tell', 'show me an example': 'example',
  'why this question': 'why', 'show progress': 'progress', 'save state': 'save',
};

// Commands are matched whole, never found inside an answer: "it gets harder to train" is an answer.
// Yes and no are commands only while a skill is `offered`.
export function parseCommand(text, { offered = false } = {}) {
  const t = String(text ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (offered && /^(yes|yeah|yep|sure|ok|okay)( please)?$/.test(t)) return { action: 'accept' };
  if (offered && /^(no|nope|nah)( thanks| thank you)?$/.test(t)) return { action: 'decline' };
  const about = t.match(/^(?:ask|quiz) me (?:about|on) (.+)$/)?.[1];
  return about ? { action: 'redirect', about } : COMMANDS[t] ? { action: COMMANDS[t] } : null;
}

// The quick check counts as evidence, conservatively (see canRaise): a right pick is one check, never
// the unprompted one, so it cannot raise a level alone. A wrong pick shows the reader the answer, so
// the section counts as just told: the tutor's next right answer on it is prompted, not recall. Before
// the placement a wrong pick changes nothing: the quick check is low commitment, so it cannot block it.
// Called once per section: saveCheck keeps only the first pick.
export function applyPageSignal(tutor, nodeId, correct) {
  const next = fork(tutor, nodeId);
  const skill = next.skills[nodeId];
  const changes = [];
  if (correct) skill.evidence.push({ kind: 'mcq' });
  else if (!placesNext(skill)) skill.told = true;
  raiseIfEarned(skill, nodeId, changes);
  return { tutor: next, changes };
}

// What this section's umbrella has been asked lately, so the next question covers something else.
// Bounded, because the list goes into a prompt whole.
export function questionsAsked(tutor, node, sections) {
  const id = umbrellaOf(sections, node);
  return tutor.recall.filter(r => umbrellaOf(sections, r.node) === id).slice(-ASKED_KEPT).map(r => r.q.slice(0, ASKED_CHARS));
}

export function addRecall(tutor, node, q, a) {
  const topicOf = (ref) => ref.split('#')[0];
  const kept = tutor.recall.filter(r => r.node !== node || r.q !== q);
  const sameTopic = kept.filter(r => topicOf(r.node) === topicOf(node));
  const dropped = sameTopic.length >= MAX_RECALL ? sameTopic[0] : null;
  return { ...tutor, recall: [...kept.filter(r => r !== dropped), { node, q, a }] };
}

// --- Skill map ---

export function skillRows(tutor, sections) {
  return sections.map(s => {
    const skill = skillOf(tutor, s.ref);
    const slip = tutor.misconceptions.findLast(m => umbrellaOf(sections, m.node) === s.ref);
    return { ...s, level: skill.level, name: LEVEL_NAMES[skill.level], ...nextLevel(skill), covered: skill.covered,
             note: slip ? `${slip.fixed ? 'fixed: ' : ''}${slip.text}` : '' };
  });
}

export function confirmedCount(rows) { return rows.filter(r => r.level >= TARGET_LEVEL).length; }

// How far the sections are toward the target together, 0 to 1: every level up to it counts.
export function targetProgress(rows) {
  return rows.reduce((sum, r) => sum + Math.min(r.level, TARGET_LEVEL), 0) / (TARGET_LEVEL * Math.max(1, rows.length));
}

// The weakest areas for the closing summary: umbrellas with a recorded misconception, then the
// lowest levels. Titles, at most three.
export function weakestAreas(tutor, sections) {
  const title = new Map(sections.map(s => [s.ref, s.title]));
  const fromMistakes = tutor.misconceptions.map(m => umbrellaOf(sections, m.node)).filter(id => title.has(id));
  const byLevel = [...sections].sort((a, b) => levelOf(tutor, a.ref) - levelOf(tutor, b.ref)).map(s => s.ref);
  return [...new Set([...fromMistakes, ...byLevel])].slice(0, 3).map(id => title.get(id));
}
