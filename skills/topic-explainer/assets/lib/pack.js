// The pack as the chat reads it: every topic's sections, the code notes' functions and the sources.
// Claude reaches it through page tools, so a pack can be any size without filling the prompt.
import { linearOrder } from './tree.js';
import { roleOf, isTracked, trackedNodes } from './schema.js';
import { placement, diagnosticLine } from './tutor.js';
import { nodeContext } from './ask.js';
import { chunkSources, sourceTools, terms } from './sources.js';

// What every page of the pack needs to show levels, without loading the pack itself.
export function outline(id, doc) {
  const tracked = trackedNodes(doc.nodes);
  return {
    id, title: doc.meta?.title ?? id, diagnostic: diagnosticLine(doc),
    sections: tracked.map(n => ({ ref: `${id}#${n.id}`, topic: id, title: n.title, priority: n.priority })),
    known: placement(doc, tracked).map(n => `${id}#${n}`),
  };
}

export function createPack({ topics, code = [], sources = [] }) {
  const sections = topics.flatMap(topic => linearOrder(topic.nodes)
    .map(node => ({ ref: `${topic.id}#${node.id}`, title: node.title, topic, node })));
  return { topics, code, sources, sections, chunks: chunkSources(sources), byRef: new Map(sections.map(s => [s.ref, s])) };
}

// A section as Claude reads it: its own text, the examples and problems under it, the model answer.
export function sectionText(pack, ref) {
  const { topic, node } = pack.byRef.get(ref);
  const material = topic.nodes.filter(n => n.parent === node.id && roleOf(n) !== 'idea')
    .map(n => `\n\n${roleOf(n).toUpperCase()}: ${nodeContext(topic.meta, n)}`).join('');
  const answer = node.quiz?.askAnswer ? `\n\nThe author's model answer to "${node.quiz.ask}": ${node.quiz.askAnswer}` : '';
  return nodeContext(topic.meta, node) + answer + material;
}

// Where to reread after a miss: the background sections that introduce what this one assumes.
export function backgroundFor(pack, ref) {
  const { topic, node } = pack.byRef.get(ref);
  const refs = (node.assumes ?? []).map(c => topic.concepts?.[c]?.introducedBy).filter(Boolean)
    .map(id => id.includes('.html#') ? id.replace('.html', '') : `${topic.id}#${id}`);
  return [...new Set(refs)].map(r => pack.byRef.get(r)).filter(s => s?.node.kind === 'background');
}

// "Why this question": the section, and the sentence of the topic's summary that rests on it.
export function whyAsked(pack, ref) {
  const { topic, node } = pack.byRef.get(ref);
  const claims = claimSentences(topic).filter((_, i) => node.supports?.includes(i));
  const rests = claims.length ? `This claim rests on it: "${claims.join(' ')}"` : `It is there because: ${node.hook}`;
  return `This question is about "${node.title}"${node.kind === 'main' ? ` (P${node.priority})` : ''}. ${rests}`;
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
      description: 'The whole study pack: every topic with its sections (ref, priority, role, title, the learner\'s level and tick) and every code notes page with its functions.',
      execute: () => [
        ...pack.topics.map(t => `TOPIC ${t.id}: ${t.meta.title}\n${pack.sections.filter(s => s.topic === t).map(({ ref, title, node }) =>
          `${ref} | ${node.kind === 'main' ? `P${node.priority}` : 'background'} | ${roleOf(node)} | ${title}`
          + (isTracked(node) ? ` | ${levels(ref)}/5` : '') + (ticks.has(ref) ? ' | ticked' : '')).join('\n')}`),
        ...pack.code.map(c => `CODE ${c.page}: ${c.title}\n${Object.keys(c.functions).join(', ')}`),
      ].join('\n\n'),
    },
    {
      name: 'read_section',
      description: 'The full text of one section, with its examples and problems.',
      inputSchema: { type: 'object', properties: { ref: textArg('A section ref from list_pack, such as paxos#acceptor') }, required: ['ref'] },
      execute: ({ ref }) => {
        if (!pack.byRef.has(ref)) throw new Error(`no section ${ref}; list_pack gives the refs`);
        return sectionText(pack, ref);
      },
    },
    {
      name: 'read_code',
      description: 'One whole function from the code notes, verbatim with its annotations.',
      inputSchema: { type: 'object', properties: { page: textArg('A code notes page from list_pack'), function: textArg('The function name') }, required: ['page', 'function'] },
      execute: ({ page, function: name }) => {
        const found = pack.code.find(c => c.page === page)?.functions[name];
        if (!found) throw new Error(`no function ${name} in ${page}; list_pack gives the names`);
        return found;
      },
    },
    ...sourceTools(pack.sources, pack.chunks),
  ];
}
