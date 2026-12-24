// Save state: the tutor's state as text the reader can keep, read, and paste back, here or into the
// socratic-tutor skill. Each row ends in its section's ref, which is what a paste is read by.
import { skillRows, skillOf, nextSection, askingOrder, createTutor, normalizeSkill, ownTopic, isOwn } from './tutor.js';

const NOTES_HEAD = 'Notes on the learner:';

export function saveState(title, topics, tutor, notes = '') {
  const pack = topics.flatMap(t => t.sections);
  const own = ownTopic(tutor);
  const all = [...pack, ...own.sections];
  const nameOf = new Map(all.map(s => [s.ref, s.title]));
  const next = nextSection(tutor, askingOrder(pack));
  const undrilled = all.filter(s => !skillOf(tutor, s.ref).covered);
  const mistakes = tutor.misconceptions.map(m => `- ${m.fixed ? 'fixed: ' : ''}${m.text} [${m.node}]`);
  return [
    `SAVE STATE: ${title}`,
    'Levels 0 to 5, target 4. A raise needs two right answers, one without help; a failed review lowers a level.',
    `Difficulty: ${tutor.difficulty}`,
    ...[...topics, own].filter(t => t.sections.length).flatMap(t => ['', `Skill map, ${t.title}:`, ...skillRows(tutor, t.sections)
      .map((r, i) => `${i + 1} ${r.title}   ${r.level}/5${r.note ? ` (${r.note})` : ''} [${r.ref}]`),
      ...t.sections.flatMap(s => (tutor.own[s.ref]?.points ?? []).map(p => `+ ${p} [${s.ref}]`))]),
    '', 'Misconceptions to re-ask:', ...(mistakes.length ? mistakes : ['- none recorded']),
    '', `Not drilled: ${undrilled.map(s => s.title).join('; ') || 'nothing left'}`,
    `Next: ${next ? nameOf.get(next) : 'nothing below the target'}`,
    ...(notes ? ['', NOTES_HEAD, notes] : []),
  ].join('\n');
}

// The tutor and notes a pasted block describes, or null when it holds no level this pack knows.
// Sections the block does not name keep the level they have.
export function readSaveState(text, tutor, packSections) {
  const [body, notes = ''] = String(text).split(`${NOTES_HEAD}\n`);
  const lines = body.split('\n').map(l => l.trim());
  const pointsOf = (ref) => lines.map(l => l.match(/^\+ (.+) \[([^\]\s]+)\]$/)).filter(m => m?.[2] === ref).map(m => m[1]);
  const own = { ...tutor.own, ...Object.fromEntries(lines.map(l => l.match(/^\d+ (.+?) {3}[0-5]\/5\b.*\[([^\]\s]+)\]$/))
    .filter(m => m && isOwn(m[2])).map(([, title, ref]) => [ref, { title, points: pointsOf(ref) }])) };
  const sections = [...packSections, ...ownTopic({ own }).sections];
  const known = new Set(sections.map(s => s.ref));
  const parts = new Set(sections.flatMap(s => s.parts.map(p => p.ref)));
  const levels = lines.map(l => l.match(/\s([0-5])\/5\b.*\[([^\]\s]+)\]$/)).filter(m => m && known.has(m[2]));
  if (!levels.length) return null;
  const undrilled = new Set((body.match(/^Not drilled: (.*)$/m)?.[1] ?? '').split('; '));
  const titleOf = new Map(sections.map(s => [s.ref, s.title]));
  const skills = { ...tutor.skills };
  for (const [, level, ref] of levels) skills[ref] = normalizeSkill({ level, covered: !undrilled.has(titleOf.get(ref)), lastTurn: tutor.turn });
  const misconceptions = lines.map(l => l.match(/^- (fixed: )?(.+) \[([^\]\s]+)\]$/)).filter(m => m && (known.has(m[3]) || parts.has(m[3])))
    .map(([, fixed, what, node]) => ({ node, text: what, ...(fixed && { fixed: true }) }));
  const difficulty = body.match(/^Difficulty: (-?\d)/m)?.[1];
  return { tutor: createTutor({ ...tutor, own, skills, misconceptions, difficulty, pending: null, mixed: null }), notes: notes.trim() };
}
