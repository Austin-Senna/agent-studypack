// One turn of the conversation without the DOM: grade the message when a question is open, let
// lib/tutor.js decide the move, and write the prompt that has Claude word it. chat.js streams the
// reply and shows the result.
import { takeTurn, addRecall, questionsAsked, weakestAreas, readOffer, ANSWERS_TO_TARGET, TARGET_LEVEL } from './tutor.js';
import { tutorTurns, gradePrompt, findPrompt } from './prompts.js';
import { buildTurns } from './ask.js';
import { sectionText, material, backgroundFor, withOwn } from './pack.js';
import { searchChunks, formatExcerpts, catalog } from './sources.js';
import { sameDoc } from './storage.js';

// `turn` is what the reader did ({ action, ref, about, offer }), `said` their message as the thread shows it, and
// `options` what every sample call of this exchange shares (signal, tools, images); `here` is the
// page or section in view. Nothing is saved here: `tutor` is the state to keep, and `above` and
// `below` the lines to show around the reply, once it has arrived. A turn that needs no reply from
// Claude comes back as just the `lines` to show.
export async function planStep({ sample, pack, tutor, turn, said, history, sections, order, here, notes, options, maxBytes, status }) {
  const known = (ref) => pack.byRef.has(ref);
  const titleOf = (ref) => pack.byRef.get(ref).title;
  const exists = ({ node, partner = node }) => known(node) && known(partner); // a section may since be gone
  const pending = tutor.pending && exists(tutor.pending) ? tutor.pending : null;
  const mixed = tutor.mixed && tutor.mixed.filter(exists);
  const question = history.findLast(t => t.node)?.content ?? '';
  const open = pending ? question.trim().split(/(?<=[.?!])\s+/).at(-1) : '';
  const stillOpen = open ? [{ role: 'note', content: `Still open: ${open}` }] : [];
  if (turn.action === 'redirect' && !turn.ref) {
    status('Looking through the pack');
    const found = await findAbout(pack, turn.about, { sample, options, maxBytes });
    if (found.lines) return found;
    turn = { ...turn, ref: found.ref };
  } else if (turn.action === 'accept') {
    const { ref, title, points } = turn.offer;
    tutor = { ...tutor, own: { ...tutor.own, [ref]: { title, points } } };
    pack = withOwn(pack, tutor);
    turn = { action: 'redirect', ref };
  } else if (turn.action === 'decline') {
    if (!turn.offer.question) return { lines: stillOpen };
    turn = { action: 'question', about: turn.offer.about };
  }
  let raw = null;
  if (turn.action === 'answer' && pending) {
    status('Checking your answer');
    const prompt = gradePrompt(material(pack, pending), question, said, {
      kind: pending.kind, paired: Boolean(pending.partner), notes, maxBytes,
      sections: sectionList(pack),
    });
    try {
      raw = await sample.json(prompt, options);
    } catch (e) {
      if (e?.code !== 'invalid_json') throw e; // an unreadable grade is no grade
    }
    status('Thinking');
  }

  const { tutor: next, move, changes, graded } = takeTurn({ ...tutor, pending, mixed }, { ...turn, raw }, { order, sections, known });
  if (move.type === 'answer') {
    // A content-free question ("explain this more simply") finds nothing: fall back to the title.
    const asking = turn.about ?? said;
    const byText = searchChunks(pack.chunks, asking, 4);
    const hits = byText.length ? byText : searchChunks(pack.chunks, `${asking} ${here.title}`, 4);
    return {
      changes, tutor: next, sources: hits.map(h => h.label), above: [], below: stillOpen,
      turns: buildTurns(here.ref ? sectionText(pack, here.ref) : `Page: ${here.title}\n\n${here.text}`, history, turn.about ? `Answer briefly: ${turn.about}` : said, {
        catalog: catalog(pack.sources), excerpts: formatExcerpts(hits), notes, open, maxBytes,
      }),
    };
  }
  const { node, partner } = move;
  const kept = graded?.answer && question ? addRecall(next, graded.node, question.trim().split(/\n\s*\n/).at(-1), graded.answer) : next;
  const asked = [node, partner].filter(Boolean).flatMap(ref => questionsAsked(kept, ref, sections));
  const hits = searchChunks(pack.chunks, `${titleOf(node)} ${turn.action === 'answer' ? said : ''}`, 3);
  const reread = graded && graded.result !== 'correct' ? backgroundFor(pack, graded.node).map(({ ref, title }) => ({ ref, title })) : [];
  return {
    node, partner, changes, sources: [], below: [],
    turns: tutorTurns(material(pack, move), history, said, move, {
      catalog: catalog(pack.sources), excerpts: formatExcerpts(hits), notes,
      difficulty: next.difficulty, answered: pending && pending.node !== node ? material(pack, pending) : null,
      titleOf, weak: weakestAreas(next, sections), answer: graded?.answer, seed: asked.length ? '' : pack.byRef.get(node).node.quiz?.ask, asked, maxBytes,
    }),
    tutor: kept,
    above: [
      ...changes.map(c => ({ role: 'level', ...c })),
      ...(reread.length ? [{ role: 'note', reread }] : []),
      ...(move.starts ? [{ role: 'note', content: reviewLine(move) }] : []),
    ],
  };
}

function sectionList(pack) { return pack.sections.map(s => `${s.ref} ${s.title}`).join('\n'); }

// What the reader named and no title matched: the section Claude says covers it, else an offer to make
// it a skill of their own, else that there is nothing on it.
async function findAbout(pack, about, { sample, options, maxBytes }) {
  const code = pack.codeTexts.filter(t => t.umbrella).map(t => `${t.umbrella} code: ${[t.name, ...t.routines.map(r => r.name)].join(', ')}`);
  const raw = await sample.json(findPrompt(about, {
    sections: [sectionList(pack), ...code].join('\n'), excerpts: formatExcerpts(searchChunks(pack.chunks, about)), maxBytes,
  }), options);
  if (pack.byRef.has(raw?.section)) return { ref: raw.section };
  if (!raw?.title || !pack.chunks.length) return { lines: [{ role: 'note', content: "The pack's sources have nothing on that." }] };
  const offer = readOffer(raw, about);
  if (!offer) throw { code: 'invalid_json' };
  if (pack.byRef.has(offer.ref)) return { ref: offer.ref };
  return { lines: [{ role: 'assistant', offer, content: `No section covers that, but the sources do. A skill on **${offer.title}** would cover:\n${offer.points.map(p => `- ${p}`).join('\n')}\n\n`
    + `It takes about ${ANSWERS_TO_TARGET} questions to reach level ${TARGET_LEVEL}. Make it a skill?` }] };
}

function reviewLine({ partner, starts: { questions, topics } }) {
  const count = `${questions} question${questions === 1 ? '' : 's'}`;
  if (!partner) return `Review: ${count} on this topic`;
  return `Mixed review: ${count} ${topics === 1 ? 'on the last topic and earlier ones' : `across the last ${topics} topics`}`;
}

// A quick check answered, or another device heard from, while the reply was streaming: keep the
// live skill wherever this turn did not change it.
export function keepLive(next, before, live) {
  const skills = { ...next.skills };
  for (const [ref, skill] of Object.entries(live.skills)) {
    if (!sameDoc(skill, before.skills[ref]) && sameDoc(skills[ref], before.skills[ref])) skills[ref] = skill;
  }
  return { ...next, skills, own: { ...live.own, ...next.own } };
}
