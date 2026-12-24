// Spec §8 verification. Blocking errors fail the build; warnings are reported only.
// Deliberately deterministic code, never an LLM judge — see the design doc's cost notes.

import { KINDS, ROLES, roleOf, isUmbrella, umbrellas, isMainIdea, isLegacy, upgrade } from './lib/schema.js';
import { claimSentences } from './lib/pack.js';
import { MATH } from './lib/prose.js';

const NODE_REQUIRED = ['id', 'title', 'kind', 'order', 'hook', 'spiral', 'sources'];
const SPIRAL_LAYERS = ['intuition', 'concrete', 'formal'];

function err(list, code, nodeId, message) { list.push({ code, nodeId, message }); }

export function checkStructure(doc, errors) {
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
  if (!doc.meta) err(errors, 'MISSING_FIELD', null, 'meta is absent');

  const seenIds = new Set();
  const seenOrders = new Set();

  for (const n of nodes) {
    const id = n.id ?? '(unnamed)';
    for (const f of NODE_REQUIRED) {
      if (n[f] === undefined || n[f] === null) err(errors, 'MISSING_FIELD', id, `${f} is absent`);
    }
    if (n.kind && !KINDS.includes(n.kind)) err(errors, 'BAD_KIND', id, `kind "${n.kind}" is not one of ${KINDS.join('/')}`);
    if (![0, 1, 2].includes(n.priority)) err(errors, 'BAD_PRIORITY', id, `priority ${n.priority} is not 0, 1 or 2`);
    if (!ROLES.includes(roleOf(n))) err(errors, 'BAD_ROLE', id, `role "${n.role}" is not one of ${ROLES.join('/')}`);
    if ((roleOf(n) === 'problem') !== Boolean(n.solution)) err(errors, 'BAD_SOLUTION', id, 'a problem needs a solution, and only a problem has one');
    // Rule 6.1: the main ideas carry all three layers; elsewhere the formal one is optional. A
    // problem's statement is its intuition.
    if (n.spiral) {
      for (const layer of SPIRAL_LAYERS) {
        if (layer === 'formal' && !isMainIdea(n)) continue;
        if (layer === 'concrete' && roleOf(n) === 'problem') continue;
        if (!n.spiral[layer]) err(errors, 'MISSING_FIELD', id, `spiral.${layer} is absent`);
      }
    }
    if (n.id) {
      if (seenIds.has(n.id)) err(errors, 'DUPLICATE_ID', n.id, 'two nodes share this id');
      seenIds.add(n.id);
    }
    if (typeof n.order === 'number') {
      if (seenOrders.has(n.order)) err(errors, 'DUPLICATE_ORDER', id, `order ${n.order} is used twice`);
      seenOrders.add(n.order);
    }
  }

  for (const n of nodes) {
    if (n.parent && !seenIds.has(n.parent)) {
      err(errors, 'BAD_PARENT', n.id, `parent "${n.parent}" names no node`);
    }
  }
}

export function normalizeWords(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
}

const NGRAM = 9; // "more than eight words" means a run of nine matches

function ngrams(words, n) {
  const out = new Set();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(' '));
  return out;
}

// `required` collects what the tutor needs on umbrellas. Documents mapped from the old schema
// never had some of it, so there it is a warning and they still build.
export function checkQuizzes(doc, sourceText, errors, required = errors) {
  const sourceGrams = ngrams(normalizeWords(sourceText), NGRAM);
  const sourceWords = ` ${normalizeWords(sourceText).join(' ')} `;
  const quotesSource = (text) => {
    for (const g of ngrams(normalizeWords(text), NGRAM)) if (sourceGrams.has(g)) return true;
    return false;
  };

  for (const n of doc.nodes ?? []) {
    const q = n.quiz ?? {};
    const locators = (n.sources ?? []).map(s => s.locator).filter(Boolean);

    // A field the page no longer reads would be silently dropped, so it fails loudly here instead.
    for (const f of ['cloze', 'mcq', 'selfExplain', 'predict']) {
      if (f in q) err(errors, 'QUIZ_FIELD_UNSUPPORTED', n.id, `quiz.${f} is no longer supported; write quiz.check, ask and askAnswer`);
    }
    // The tutor starts from `ask` and grades against `askAnswer`.
    if (isUmbrella(n)) for (const f of ['ask', 'askAnswer']) {
      if (!String(q[f] ?? '').trim()) err(required, 'NO_ASK', n.id, `a top-level P${n.priority} section needs quiz.${f}`);
    }
    if (isMainIdea(n) && n.priority === 0 && !q.check?.length) err(required, 'NO_CHECK', n.id, 'a P0 section needs a quiz.check question');
    if (isUmbrella(n) && n.priority === 0) {
      // P0 means a claim rests on it: name the claimSummary sentence(s).
      const count = claimSentences(doc).length;
      const ok = Array.isArray(n.supports) && n.supports.length
        && n.supports.every(i => Number.isInteger(i) && i >= 0 && i < count);
      if (!ok) err(required, 'NO_CLAIM', n.id, `P0 needs supports: indexes into the ${count} claimSummary sentences`);
    }
    for (const s of n.sources ?? []) {
      if (s.passage && sourceText && !sourceWords.includes(` ${normalizeWords(s.passage).join(' ')} `)) {
        err(errors, 'PASSAGE_NOT_FOUND', n.id, `passage "${s.passage.slice(0, 60)}" is not in the source text; copy it verbatim`);
      }
    }

    if (locators.length === 0) {
      err(errors, 'UNGROUNDED', n.id, 'node has no source locator to ground its explanations');
    }

    for (const [i, m] of (q.check ?? []).entries()) {
      const where = `check[${i}]`;
      const opts = m.options ?? [];
      if (m.type === 'tf') {
        if (opts.map(o => o.text).join() !== 'True,False') err(errors, 'TF_OPTIONS', n.id, `${where} options must be exactly True and False`);
      } else if (m.type !== 'mcq') err(errors, 'BAD_CHECK_TYPE', n.id, `${where} type "${m.type}" is not mcq or tf`);
      else if (opts.length !== 3) err(errors, 'MCQ_OPTION_COUNT', n.id, `${where} has ${opts.length} options, expected exactly 3`);

      const correct = opts.filter(o => o.correct).length;
      if (correct !== 1) err(errors, 'MCQ_CORRECT_COUNT', n.id, `${where} has ${correct} correct options, expected exactly 1`);

      for (const [j, o] of opts.entries()) {
        // Every option shows its reason, so each must say something: why it holds, or the misreading.
        if (normalizeWords(o.why ?? '').length < 6) err(errors, 'NO_WHY', n.id, `${where}.options[${j}] has no substantive why`);
      }

      if (quotesSource(m.stem ?? '')) err(errors, 'VERBATIM', n.id, `${where} stem quotes the source verbatim`);
      for (const [j, o] of opts.entries()) {
        if (quotesSource(o.text ?? '')) err(errors, 'VERBATIM', n.id, `${where}.options[${j}] quotes the source verbatim`);
      }
    }
  }
}

// TeX the page cannot typeset shows as red source, so the commonest slips fail here: a brace or an
// environment left open, and a `$$` block that never closes (which swallows the prose after it).
function mathSlip(tex) {
  const bare = tex.replace(/\\[{}]/g, '');
  let depth = 0;
  for (const c of bare) {
    if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return 'a } with no {';
  }
  if (depth) return 'a { with no }';
  if ((bare.match(/\\begin\{/g) ?? []).length !== (bare.match(/\\end\{/g) ?? []).length) return '\\begin and \\end do not pair up';
  if ((bare.match(/\\left\b/g) ?? []).length !== (bare.match(/\\right\b/g) ?? []).length) return '\\left and \\right do not pair up';
  return null;
}

export function checkMath(doc, errors) {
  for (const n of doc.nodes ?? []) {
    const texts = [n.hook, n.solution, n.caveats, ...Object.values(n.spiral ?? {}), ...Object.values(n.wrongTurn ?? {}),
      n.quiz?.ask, n.quiz?.askAnswer, ...(n.quiz?.check ?? []).flatMap(c => [c.stem, ...(c.options ?? []).flatMap(o => [o.text, o.why])])];
    for (const text of texts.map(t => String(t ?? '').replace(/^\s*```[\s\S]*?^\s*```/gm, ''))) {
      if ((text.match(/\$\$/g) ?? []).length % 2) err(errors, 'MATH_UNCLOSED', n.id, 'a $$ equation is opened and never closed');
      for (const m of text.matchAll(new RegExp(MATH.source, 'g'))) {
        const slip = mathSlip(m[1] ?? m[2]);
        if (slip) err(errors, 'MATH_BROKEN', n.id, `"${m[0].slice(0, 60)}": ${slip}`);
      }
    }
  }
}

export function checkGraph(doc, errors) {
  const nodes = doc.nodes ?? [];
  const byId = new Map(nodes.map(n => [n.id, n]));
  const concepts = doc.concepts ?? {};
  const known = new Set(
    (doc.diagnostic?.results ?? []).filter(r => r.known).map(r => r.concept)
  );

  for (const n of nodes) {
    for (const c of n.assumes ?? []) {
      if (known.has(c)) continue; // reader already holds it; no node need introduce it
      const intro = concepts[c]?.introducedBy;
      if (!intro) {
        err(errors, 'ASSUMES_UNKNOWN', n.id, `assumes "${c}" but nothing introduces it and the diagnostic did not clear it`);
        continue;
      }
      if (intro.includes('.html#')) continue; // an earlier topic of the pack introduces it
      const introNode = byId.get(intro);
      if (!introNode) {
        err(errors, 'ASSUMES_UNKNOWN', n.id, `assumes "${c}", introduced by missing node "${intro}"`);
      } else if (introNode.order >= n.order) {
        err(errors, 'ASSUMES_LATER', n.id, `assumes "${c}" but it is introduced later, at order ${introNode.order}`);
      }
    }

    const drawn = (x) => Boolean(x?.svg || x?.mermaid);
    if (n.diagram && Array.isArray(n.diagram.steps) && n.diagram.steps.length) {
      // Rule 9.9: each step is a full redraw with one part added, so each needs its own drawing.
      n.diagram.steps.forEach((st, i) => {
        if (!drawn(st)) err(errors, 'MISSING_FIELD', n.id, `diagram step ${i + 1} needs svg or mermaid`);
      });
    } else if (n.diagram && !drawn(n.diagram)) {
      err(errors, 'MISSING_FIELD', n.id, 'diagram needs svg or mermaid');
    }
    if (n.diagram && !String(n.diagram.alt ?? '').trim()) {
      err(errors, 'MISSING_FIELD', n.id, 'diagram has no alt text');
    }

    // Spec §9.5: prefer the paper's own figure. Borrowed figures carry alt text for screen readers
    // and a credit naming where they came from.
    for (const [i, f] of (n.figures ?? []).entries()) {
      if (!f.src) err(errors, 'MISSING_FIELD', n.id, `figures[${i}] has no src`);
      if (!String(f.alt ?? '').trim()) err(errors, 'FIGURE_NO_ALT', n.id, `figures[${i}] has no alt text`);
      if (!String(f.credit ?? '').trim()) err(errors, 'FIGURE_NO_CREDIT', n.id, `figures[${i}] has no credit`);
    }

    if (isMainIdea(n) && !n.wrongTurn) {
      err(errors, 'NO_WRONG_TURN', n.id, 'P0 and P1 sections must declare one common wrong turn');
    }
  }

  for (const o of doc.meta?.oversimplifications ?? []) {
    const d = byId.get(o.declaredIn);
    const c = byId.get(o.correctedIn);
    if (!d) err(errors, 'UNCORRECTED', o.declaredIn, `oversimplification declared in missing node "${o.declaredIn}"`);
    if (!c && !o.correctedIn?.includes('.html#')) err(errors, 'UNCORRECTED', o.declaredIn ?? null, `oversimplification corrected in missing node "${o.correctedIn}"`);
    if (d && c && c.order <= d.order) {
      err(errors, 'UNCORRECTED', o.declaredIn, `oversimplification is corrected at order ${c.order}, before or at its declaration (${d.order})`);
    }
  }
}

const MAX_CUES = 10;
const MAX_BLOCK_WORDS = 250;
// Rule 6.8: explanation words per section; a problem's solution has the same budget to itself.
export const WORD_BUDGET = 300;
// The collapsed Details block (spiral.formal) is opt-in depth, but still capped.
export const DETAILS_BUDGET = 250;
// What the reader sees: a [title](url) link shows its title, not its URL, whether it renders as a
// link (web, bundle sibling) or as plain text (file://); see linkable() in lib/render.js. A formula
// counts as one word however much TeX it takes to write, so typesetting never spends the budget.
export function visibleWords(text) {
  return normalizeWords(String(text ?? '').replace(new RegExp(MATH.source, 'g'), ' formula ').replace(/\[([^\]]+)\]\(([a-z]+:\/\/[^\s)]+|[A-Za-z0-9_-]+\.html(?:#[A-Za-z0-9-]+)?)\)/g, '$1')).length;
}
const MAX_SKILLS = 8;
const STEP_CUES = 5;
const CAVEAT_PHRASE = /\b(?:could not be (?:checked|opened|verified|confirmed|read|found)|not found in anything|search snippet|was not seen|do not rely on (?:it|this))\b/i;
const NARRATION = /\bI(?:'m| am| will|'ll| asked| want you)\b|\b(?:the key insight|the one idea to hold onto|the thing to walk away with|here is where it gets interesting|this is the tricky part|worth (?:slowing down|pausing) on|at its core|TL;DR)\b|\bwill feel (?:slower|harder|worse)\b/i;
const VAGUE_SOURCE = /\b(?:researchers?|studies|a study|a (?:review|survey|paper)(?: of [^.]{0,40})?|one of (?:these|the) papers|(?:some|recent|prior) work|the literature|experts)\b[^.]{0,80}\b(?:show(?:s|n|ed)?|f(?:ou|i)nds?|found|suggests?|reports?|argues?|argued)\b/i;
const CONNECTIVES = ['but', 'therefore', 'so', 'because', 'however', 'yet', 'instead', 'which is why', 'unless'];

function warn(list, code, nodeId, message) { list.push({ code, nodeId, message }); }

export function checkWarnings(doc, warnings) {
  const nodes = [...(doc.nodes ?? [])].sort((a, b) => a.order - b.order);
  for (const n of nodes) {
    if (n.quiz?.check?.length > 1) warn(warnings, 'TOO_MANY_CHECKS', n.id, `${n.quiz.check.length} quick-check questions; the page asks one`);
  }
  // P0 means the claims rest on it: a few sections, not most of the topic.
  const ideas = nodes.filter(isMainIdea);
  const top = ideas.filter(n => n.priority === 0).length;
  if (!top) warn(warnings, 'NO_P0', null, 'no section is P0; the quick check has nothing to ask');
  else if (top > Math.max(2, Math.ceil(ideas.length / 2))) {
    warn(warnings, 'TOO_MANY_P0', null, `${top} P0 sections of ${ideas.length} main ideas; keep it to the ones the claims rest on`);
  }
  const skills = umbrellas(nodes).length;
  if (skills > MAX_SKILLS) warn(warnings, 'TOO_MANY_SKILLS', null, `${skills} top-level sections, too many skills to level; group them`);

  // Rule 6.8: depth is more sections, not longer ones. Visible words are the intuition, the concrete layer and
  // the wrong turn; the formal layer sits collapsed under Details and has its own cap.
  for (const n of nodes) {
    const words = [n.spiral?.intuition, n.spiral?.concrete, n.wrongTurn?.belief, n.wrongTurn?.correction]
      .reduce((sum, t) => sum + visibleWords(t), 0);
    if (words > WORD_BUDGET) warn(warnings, 'OVER_BUDGET', n.id, `${words} visible words; a section gets ${WORD_BUDGET}`);
    const solution = visibleWords(n.solution);
    if (solution > WORD_BUDGET) warn(warnings, 'OVER_BUDGET', n.id, `${solution} words in the solution; it gets ${WORD_BUDGET}`);
    const details = visibleWords(n.spiral?.formal);
    if (details > DETAILS_BUDGET) warn(warnings, 'LONG_DETAILS', n.id, `${details} words under Details; cap is ${DETAILS_BUDGET}`);
  }

  // Prose the reader sees, per node, for the style checks below.
  const prose = (n) => [n.hook, n.spiral?.intuition, n.spiral?.concrete, n.spiral?.formal,
    n.wrongTurn?.belief, n.wrongTurn?.correction].filter(Boolean).join('\n');
  const sentences = (t) => String(t).split(/(?<=[.!?])\s+|\n+/);

  for (const n of nodes) {
    const text = prose(n);
    // Rule 6.16: the page explains the subject, never itself or the reader's feelings.
    const narration = text.match(NARRATION);
    if (narration) warn(warnings, 'NARRATION', n.id, `"${narration[0]}": say the thing, not what the page is doing`);
    // Rule 6.22: notes on what could not be verified belong in `caveats`, not the explanation.
    const body = [n.spiral?.intuition, n.spiral?.concrete, n.spiral?.formal].filter(Boolean).join('\n');
    const caveat = body.match(CAVEAT_PHRASE);
    if (caveat) warn(warnings, 'CAVEAT_IN_BODY', n.id, `"${caveat[0]}": move verification notes to caveats`);
    // Rule 6.16: no em dashes. Use a period, a colon or a comma.
    const dashes = (text.match(/\u2014/g) ?? []).length;
    if (dashes) warn(warnings, 'EM_DASH', n.id, `${dashes} em dash${dashes > 1 ? 'es' : ''}`);
    // Rule 6.21: a claim credited to other people names them, with a link, in the same sentence.
    const vague = sentences(text).find(x => VAGUE_SOURCE.test(x) && !/\]\(https?:\/\//.test(x));
    if (vague) warn(warnings, 'UNNAMED_SOURCE', n.id, `"${vague.slice(0, 80)}": name the source as [title](url)`);
    // Rule 9.9: a picture with five or more parts is built up step by step.
    const d = n.diagram;
    if (d && !d.steps?.length && typeof d.cueCount === 'number' && d.cueCount >= STEP_CUES) {
      warn(warnings, 'ALL_AT_ONCE', n.id, `diagram shows ${d.cueCount} parts at once; build it up in steps`);
    }
  }

  // Rule 6.5: the idea comes before its name. A term in bold in the opening sentence is a
  // definition-first opening.
  for (const n of nodes) {
    const first = String(n.spiral?.intuition ?? '').split(/(?<=[.!?])\s+/)[0] ?? '';
    if (/\*\*[^*]+\*\*/.test(first)) {
      warn(warnings, 'NAME_FIRST', n.id, 'the intuition opens by naming a term; explain the idea in plain words, then name it');
    }
  }

  for (const n of nodes) {
    if (n.diagram && typeof n.diagram.cueCount === 'number' && n.diagram.cueCount > MAX_CUES) {
      warn(warnings, 'CUE_OVERLOAD', n.id, `diagram declares ${n.diagram.cueCount} cues; cap is ${MAX_CUES}`);
    }

    for (const [layer, text] of Object.entries(n.spiral ?? {})) {
      // A block is prose between blank lines. Headings, lists and code fences also break a block.
      for (const block of String(text).split(/\n\s*\n/)) {
        const words = normalizeWords(block).length;
        if (words > MAX_BLOCK_WORDS) {
          warn(warnings, 'LONG_BLOCK', n.id, `spiral.${layer} has a ${words}-word block with no break; cap is ${MAX_BLOCK_WORDS}`);
        }
      }
    }
  }

  // Rule 6.17: an intuition layer that names three or more siblings without an organising
  // axis is a taxonomy, not an intuition. Observed to leave a real reader unable to say why
  // anyone would pick one over another.
  // Phrases that signal the author named the dimension before naming the members.
  // A near-miss here is a false alarm on good writing, so the list covers plurals and
  // the ordered-progression case (L1/L2/L3, tiers, stages) as well as explicit contrast.
  const AXIS_WORDS = ['differ', 'unlike', 'whereas', 'instead of', 'each one', 'the difference',
    'varies', 'they vary', 'what distinguishes', 'the choice between', 'compared',
    'axis', 'axes', 'dimension', 'levels', 'tiers', 'stages', 'progression', 'in order',
    'removes', 'minus', 'trade-off', 'tradeoff', 'versus'];
  for (const n of nodes) {
    // Any layer can hold the taxonomy, and in the observed failure it was the concrete
    // layer, not the intuition. Check all three.
    for (const [layer, text] of Object.entries(n.spiral ?? {})) {
      const body = String(text ?? '');
      // The shape that actually failed a reader is a definitional list: bullets each
      // opening with a bolded term. Bold used for emphasis inside prose is NOT this —
      // counting it flagged ten passages in a document that reads fine, and a warning
      // that cries wolf is worse than none.
      const named = (body.match(/^\s*[-*]\s+\*\*[^*]+\*\*/gm) ?? []).length;
      if (named < 3) continue;
      const lower = body.toLowerCase();
      if (!AXIS_WORDS.some(w => lower.includes(w))) {
        warn(warnings, 'TAXONOMY_WITHOUT_AXIS', n.id,
          `spiral.${layer} defines ${named} siblings as a list with no organising axis; see authoring rule 6.17`);
      }
    }
  }

  // Blog standard: when the reader asked for images, every node carries one (a paper figure, a
  // Mermaid diagram or a drawn SVG). Advisory, since a pure-vocabulary node may not need one.
  if ((doc.meta?.images ?? 'none') !== 'none') {
    for (const n of nodes) {
      if (!n.diagram && !(n.figures ?? []).length) warn(warnings, 'NO_VISUAL', n.id, 'images are on but this node has no figure or diagram');
    }
  }

  // Three consecutive hooks with no causal connective means the spine is a list, not an explanation.
  let run = 0;
  for (const n of nodes) {
    const hook = String(n.hook ?? '').toLowerCase();
    const hasConnective = CONNECTIVES.some(c => hook.includes(c));
    run = hasConnective ? 0 : run + 1;
    if (run >= 3) {
      warn(warnings, 'AND_THEN_CHAIN', n.id, 'three consecutive hooks with no but/therefore; the spine reads as a list');
      run = 0;
    }
  }
}

// Top-level sections read Background, then Main: the sidebar groups them, and the arrow keys follow
// `order`, so the two must agree.
function checkKindOrder(doc, errors) {
  const top = (doc.nodes ?? []).filter(n => !n.parent).sort((a, b) => a.order - b.order);
  const firstMain = top.find(n => n.kind === 'main');
  for (const n of top) {
    if (n.kind === 'background' && firstMain && n.order > firstMain.order) {
      err(errors, 'KIND_ORDER', n.id, `a background section comes after the main section "${firstMain.id}"`);
    }
  }
}

export function verify(input, sourceText) {
  const doc = upgrade(input);
  const errors = [];
  const warnings = [];
  checkStructure(doc, errors);
  checkKindOrder(doc, errors);
  checkQuizzes(doc, sourceText ?? '', errors, isLegacy(input) ? warnings : errors);
  checkGraph(doc, errors);
  checkMath(doc, errors);
  checkWarnings(doc, warnings);
  return { errors, warnings };
}

// --- CLI ---------------------------------------------------------------
import { readFileSync as _read } from 'node:fs';
import { pathToFileURL } from 'node:url';

function formatReport({ errors, warnings }) {
  const lines = [];
  for (const e of errors)   lines.push(`  ERROR  [${e.code}] ${e.nodeId ?? '-'}: ${e.message}`);
  for (const w of warnings) lines.push(`  warn   [${w.code}] ${w.nodeId ?? '-'}: ${w.message}`);
  lines.push('');
  lines.push(`  ${errors.length} error(s), ${warnings.length} warning(s)`);
  return lines.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [docPath, ...rest] = process.argv.slice(2);
  if (!docPath) {
    console.error('usage: node assets/verify.mjs <nodes.json> [--source <file>]');
    process.exit(2);
  }
  const srcIdx = rest.indexOf('--source');
  const sourceText = srcIdx >= 0 ? _read(rest[srcIdx + 1], 'utf8') : '';
  const result = verify(JSON.parse(_read(docPath, 'utf8')), sourceText);
  console.log(formatReport(result));
  process.exit(result.errors.length > 0 ? 1 : 0);
}

export { formatReport };
