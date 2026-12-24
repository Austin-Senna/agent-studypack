// The pack as the chat reads it: every topic's sections, the code notes' functions and prose, and the sources.
// Claude reaches it through page tools, so a pack can be any size without filling the prompt.
import { linearOrder, descendantsOf } from './tree.js';
import { roleOf, isUmbrella, umbrellas } from './schema.js';
import { placement, diagnosticLine } from './tutor.js';
import { nodeContext } from './ask.js';
import { chunkSources, sourceTools, terms } from './sources.js';

const MAX_MATERIAL_CHARS = 24000; // what one question is on, with everything under it

// What every page of the pack needs to show levels, without loading the pack itself: the umbrellas,
// each with the sections (`parts`) that credit it.
export function outline(id, doc) {
  const skills = umbrellas(doc.nodes);
  const ref = (n) => `${id}#${n.id}`;
  return {
    id, title: doc.meta?.title ?? id, diagnostic: diagnosticLine(doc),
    sections: skills.map(n => ({
      ref: ref(n), topic: id, title: n.title, priority: n.priority,
      parts: descendantsOf(doc.nodes, n.id).map(p => ({ ref: ref(p), title: p.title })),
    })),
    known: placement(doc, skills).map(n => `${id}#${n}`),
  };
}

export function createPack({ topics, code = [], sources = [] }) {
  const sections = topics.flatMap(topic => linearOrder(topic.nodes)
    .map(node => ({ ref: `${topic.id}#${node.id}`, title: node.title, topic, node })));
  return { topics, code, sources, sections, chunks: chunkSources(sources), byRef: new Map(sections.map(s => [s.ref, s])) };
}

// A section as Claude reads it: its text and model answer, then the same for each section under it.
// P2 ones are left out unless this section is itself P2. Past the cap the texts under it are cut,
// each to an equal share.
export function sectionText(pack, ref, max = MAX_MATERIAL_CHARS) {
  const { topic, node } = pack.byRef.get(ref);
  const answer = ({ quiz }) => quiz?.askAnswer ? `\n\nThe author's model answer to "${quiz.ask}": ${quiz.askAnswer}` : '';
  const own = nodeContext(topic.meta, node) + answer(node);
  const under = descendantsOf(topic.nodes, node.id).filter(n => n.priority <= Math.max(1, node.priority));
  const share = Math.max(0, max - own.length) / under.length;
  return own + under.map(n => `\n\n${roleOf(n).toUpperCase()}: ${nodeContext(topic.meta, n).slice(0, share)}${answer(n)}`).join('');
}

// What a question is on, as Claude reads it: its section, then the partner when it needs two, each
// within its part of the cap.
export function material(pack, { node, partner }) {
  const refs = [node, partner].filter(Boolean);
  return { title: pack.byRef.get(node).title, text: refs.map(ref => sectionText(pack, ref, MAX_MATERIAL_CHARS / refs.length)).join('\n\n') };
}

// Where to reread after a miss: the background sections that introduce what this one assumes.
export function backgroundFor(pack, ref) {
  const { topic, node } = pack.byRef.get(ref);
  const refs = (node.assumes ?? []).map(c => topic.concepts?.[c]?.introducedBy).filter(Boolean)
    .map(id => id.includes('.html#') ? id.replace('.html', '') : `${topic.id}#${id}`);
  return [...new Set(refs)].map(r => pack.byRef.get(r)).filter(s => s?.node.kind === 'background');
}

// "Why this question": the section, the one it is paired with if any, and the sentence of the topic's
// summary that rests on the first.
export function whyAsked(pack, { node: ref, partner }) {
  const { topic, node } = pack.byRef.get(ref);
  const name = (n) => `"${n.title}"${n.kind === 'main' ? ` (P${n.priority})` : ''}`;
  const about = partner ? `${name(node)} and connects it with ${name(pack.byRef.get(partner).node)}` : name(node);
  const claims = claimSentences(topic).filter((_, i) => node.supports?.includes(i));
  const rests = claims.length ? `This claim rests on it: "${claims.join(' ')}"` : `It is there because: ${node.hook}`;
  return `This question is about ${about}. ${rests}`;
}

// The claimSummary split into sentences, for `supports` indexes.
export function claimSentences(doc) {
  return String(doc.meta?.claimSummary ?? '').split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(Boolean);
}

// The section a reader named in "ask me about …": the title sharing most of their words, if at least
// half of those words are in it.
export function findSection(pack, text) {
  const wordsOf = (t) => new Set(terms(t.replaceAll('-', ' ')));
  const words = wordsOf(text);
  const best = pack.sections.map(s => ({ s, hits: [...wordsOf(s.title)].filter(t => words.has(t)).length }))
    .sort((a, b) => b.hits - a.hits)[0];
  return best?.hits && best.hits >= words.size / 2 ? best.s : null;
}

const textArg = (description) => ({ type: 'string', description });

// The page functions offered to Claude. Results stay small: every round re-reads everything so far.
export function packTools(pack, { levels, ticks }) {
  return [
    {
      name: 'list_pack',
      description: 'The whole study pack: every topic with its sections (ref, priority, role, title, the learner\'s level and tick) and every code notes page with its functions and prose sections.',
      execute: () => [
        ...pack.topics.map(t => `TOPIC ${t.id}: ${t.meta.title}\n${pack.sections.filter(s => s.topic === t).map(({ ref, title, node }) =>
          `${ref} | ${node.kind === 'main' ? `P${node.priority}` : 'background'} | ${roleOf(node)} | ${title}`
          + (isUmbrella(node) ? ` | ${levels(ref)}/5` : '') + (ticks.has(ref) ? ' | ticked' : '')).join('\n')}`),
        ...pack.code.map(c => `NOTES ${c.page}: ${c.title}${c.topic ? ` (topic ${c.topic})` : ''}\n${Object.keys(c.texts).join('\n')}`),
      ].join('\n\n'),
    },
    {
      name: 'read_section',
      description: 'The full text of one section with the P0 and P1 sections under it. Read a P2 section by its own ref.',
      inputSchema: { type: 'object', properties: { ref: textArg('A section ref from list_pack, such as paxos#acceptor') }, required: ['ref'] },
      execute: ({ ref }) => {
        if (!pack.byRef.has(ref)) throw new Error(`no section ${ref}; list_pack gives the refs`);
        return sectionText(pack, ref);
      },
    },
    {
      name: 'read_code',
      description: 'One whole function from the code notes, verbatim with its annotations, or one prose section of them.',
      inputSchema: { type: 'object', properties: { page: textArg('A code notes page from list_pack'), function: textArg('The name of the function or prose section') }, required: ['page', 'function'] },
      execute: ({ page, function: name }) => {
        const found = pack.code.find(c => c.page === page)?.texts[name];
        if (!found) throw new Error(`nothing named ${name} in ${page}; list_pack gives the names`);
        return found;
      },
    },
    ...sourceTools(pack.sources, pack.chunks),
  ];
}
