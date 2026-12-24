// "Ask about this" — pure helpers for the sample capability.
// Everything here is testable without a browser; the DOM wiring lives in chat.js.

// sample takes at most 64 KiB of text per call (sample.d.ts) and rejects prompt_too_large beyond
// it, which this page treats as fatal. Every call is fitted under a budget below that cap; the page
// lowers it further when sample.limits() reports a smaller maxPromptBytes.
export const DEFAULT_PROMPT_BYTES = 64 * 1024;
export function promptBudget(maxPromptBytes) {
  const cap = Number(maxPromptBytes) > 0 ? Number(maxPromptBytes) : DEFAULT_PROMPT_BYTES;
  return Math.floor(cap * 0.85); // headroom for the tool rounds that ride on a call
}
const MAX_SECTION_CHARS = 20000; // one section's text; real sections run 2-5k
const MAX_EXCERPT_CHARS = 12000; // what retrieval may add to one question
const MAX_HISTORY_TURNS = 8;    // drop oldest exchanges, never the instructions turn

// Codes that mean this view will never be able to sample. Hide the feature for good.
const FATAL = new Set([
  'not_granted', 'sampling_disabled', 'not_declared',
  'capability_disabled', 'capability_removed',
]);

// Codes that mean the page is malformed. Hide too — retrying cannot help.
const PAGE_BUG = new Set([
  'invalid_request', 'prompt_too_large', 'transform_error', 'queue_overflow',
]);

export function isFatal(code) { return FATAL.has(code) || PAGE_BUG.has(code); }

export function copyForError(code) {
  switch (code) {
    case 'image_rejected':   return 'That image could not be read. Try a JPEG, PNG, WebP or GIF.';
    case 'pack_unavailable': return 'The rest of the pack could not be loaded. Reload the page and try again.';
    case 'rate_limited':     return 'That was a lot of questions at once. Give it a minute and try again.';
    case 'session_expired':  return 'Your session expired. Sign in again and retry.';
    case 'refused':          return 'Claude declined to answer that one. Try asking it differently.';
    case 'empty_completion': return 'No answer came back. Try asking for something more specific.';
    case 'upstream_error':   return 'Something went wrong on the way. Try again.';
    case 'cancelled':        return '';
    default:                 return 'That did not work. Try again.';
  }
}

// Everything Claude is told about the section being read. Sliced, never measured byte by byte.
export function nodeContext(meta, node) {
  const parts = [
    `EXPLAINER: ${meta?.title ?? ''}`,
    `SECTION: ${node.title}`,
    `Why this section exists: ${node.hook}`,
    '',
    node.spiral?.intuition ?? '',
    '',
    node.spiral?.concrete ?? '',
    '',
    node.spiral?.formal ?? '',
  ];
  if (node.wrongTurn) {
    parts.push('', `A common wrong turn: ${node.wrongTurn.belief} Correction: ${node.wrongTurn.correction}`);
  }
  if (node.solution) parts.push('', `Solution: ${node.solution}`);
  const sources = (node.sources ?? [])
    .map(s => `- ${s.label}${s.locator ? `, ${s.locator}` : ''}${s.url ? ` <${s.url}>` : ''}`).join('\n');
  if (sources) parts.push('', 'This section was written from:', sources);
  return parts.join('\n').slice(0, MAX_SECTION_CHARS);
}

export const INSTRUCTIONS = [
  'Someone is studying from a pack of pages, has the one below open, and has a question.',
  '',
  'You have the open section, the list of sources the pack was written from, and excerpts from those sources that match the question. Where tools are offered, list_pack, read_section and read_code reach every other part of the pack, and search_sources and read_source let you read more of any source; use them when what you have does not settle the question.',
  'Answer from the pack and the sources. When a claim comes from a source, name it and where in it, e.g. (TuneAhead, Table 1). Where neither covers the question, say so in a few words and answer from general knowledge, marked as such. Never attribute to a source something it does not say.',
  'Lead with the answer in one or two sentences. If that settles it, stop there.',
  'When the answer has parts, organize it so it can be scanned: "- " bullets (indent two spaces to nest a detail under a point), "1." for steps in order, a short "### " subheading when there are two or more distinct parts, **bold** for the key term in a bullet, and a small table (| a | b |) when comparing things on the same attributes. Keep it tight: a few bullets beat a long paragraph, and a subheading needs at least two bullets under it.',
  'Write any math as TeX, $...$ inside a sentence and $$...$$ on a line of its own; the page typesets it. A dollar amount is written \\$5.',
  'Plain language. No preamble, no restating their question back, no "great question".',
  'If they ask for an example, give one concrete worked example rather than describing what an example would look like.',
  'If a number or claim appears in the section or a source, use that exact number rather than approximating it.',
].join('\n');

// Turn list for the sample call: a standing instructions turn that is never dropped,
// then the trimmed conversation, ending on the new question with its retrieved excerpts.
export function buildTurns(context, history, question, { catalog = '', excerpts = '', notes = '', open = '', maxBytes = promptBudget() } = {}) {
  return fitTurns(({ history, excerpts, context }) => {
    const lead = {
      role: 'user',
      content: `${INSTRUCTIONS}${notes ? `\n\nWhat is known about them: ${notes}` : ''}`
        + (open ? `\n\nYou are also quizzing them, and this question of yours is still open: "${open}" The page repeats it below your answer, so do not repeat it, answer it or hint at its answer.` : '')
        + `\n\n--- THE SECTION THEY ARE READING ---\n${context}\n--- END OF SECTION ---`
        + (catalog ? `\n\n--- SOURCES (index, label, url) ---\n${catalog}\n--- END OF SOURCES ---` : ''),
    };
    const tail = excerpts
      ? `${question}\n\n--- SOURCE EXCERPTS MATCHING THIS QUESTION ---\n${excerpts.slice(0, MAX_EXCERPT_CHARS)}\n--- END OF EXCERPTS ---`
      : question;
    return [lead, ...history, { role: 'user', content: tail }];
  }, { history: trimHistory(history), excerpts, context }, maxBytes);
}

// Threads also carry display-only fields (sources shown, tier used); Claude gets role and content.
// A turn list must start and end on a user turn, so a leading assistant turn is dropped.
export function trimHistory(history, turns = MAX_HISTORY_TURNS) {
  const trimmed = (history ?? []).filter(t => t.role === 'user' || t.role === 'assistant')
    .slice(-turns).map(({ role, content }) => ({ role, content }));
  while (trimmed.length && trimmed[0].role !== 'user') trimmed.shift();
  return trimmed;
}

const encoder = new TextEncoder();
export function turnsBytes(turns) {
  return turns.reduce((n, t) => n + encoder.encode(t.content).length, 0);
}

// Shrink one call until it fits the byte budget, giving up what matters least first: the oldest
// exchange (dropping to the next user turn, so the list still starts on one), then the retrieved
// excerpts by halves, then the list of code the same way, then the tail of the section text. The
// instructions and the new message are never cut. `build` turns the parts into a turn list.
export function fitTurns(build, { history = [], excerpts = '', code = '', context = '' }, maxBytes) {
  let turns = build({ history, excerpts, code, context });
  while (turnsBytes(turns) > maxBytes && history.length) {
    history = history.slice(1);
    while (history.length && history[0].role !== 'user') history = history.slice(1);
    turns = build({ history, excerpts, code, context });
  }
  const halve = (text) => text.length < 400 ? '' : text.slice(0, Math.floor(text.length / 2));
  while (turnsBytes(turns) > maxBytes && (excerpts || code)) {
    if (excerpts) excerpts = halve(excerpts); else code = halve(code);
    turns = build({ history, excerpts, code, context });
  }
  while (turnsBytes(turns) > maxBytes && context.length > 1000) {
    context = context.slice(0, Math.floor(context.length * 0.75));
    turns = build({ history, excerpts, code, context });
  }
  return turns;
}

// The viewer's own model tiers: the page cannot pick a specific model or toggle thinking, only
// these three (quick answers at once; default and complex think first, complex longest).
export const MODEL_TIERS = [
  { id: 'quick', label: 'Fast' },
  { id: 'default', label: 'Balanced' },
  { id: 'complex', label: 'Deep' },
];

export function tierLabel(id) {
  return MODEL_TIERS.find(t => t.id === id)?.label ?? 'Balanced';
}

// One conversation for the whole pack, saved with the reader's state. Capped so its document stays
// well under the db's 256 KiB; Claude only ever sees the last few turns anyway.
export const MAX_STORED_TURNS = 60;
export function appendTurns(thread, ...entries) {
  return [...(thread ?? []), ...entries].slice(-MAX_STORED_TURNS);
}

// Shift+Tab in the composer cycles the tier, the way it cycles modes in Claude Code.
export function nextTier(id) {
  const i = MODEL_TIERS.findIndex(t => t.id === id);
  return MODEL_TIERS[(i + 1) % MODEL_TIERS.length].id;
}

// What the reader sees while a tool runs, so a long answer never looks frozen.
export function toolStatus(name, input, sources) {
  if (name === 'search_sources') return `Searching sources for \u201c${String(input?.query ?? '').slice(0, 60)}\u201d`;
  if (name === 'read_section') return 'Reading another section';
  if (name === 'read_code') return `Reading ${String(input?.function ?? 'the code')}`;
  if (name === 'read_source') return `Reading ${sources?.[Number(input?.source)]?.label ?? 'a source'}`;
  return 'Working';
}

