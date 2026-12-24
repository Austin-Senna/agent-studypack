// The quick check: one low-stakes question per P0 section that has one. No DOM, no storage.
import { linearOrder } from './tree.js';
import { isMainIdea } from './schema.js';

export function quickCheck(nodes) {
  return linearOrder(nodes).filter(n => isMainIdea(n) && n.priority === 0 && n.quiz?.check?.length)
    .map(node => ({ node, check: node.quiz.check[0] }));
}

export function isRight(check, chosen) { return Boolean(check.options[chosen]?.correct); }

// `answers` maps a section id to the option index picked, -1 for "I don't know".
export function checkCounts(questions, answers) {
  const done = questions.filter(q => q.node.id in answers);
  return { total: questions.length, answered: done.length, right: done.filter(q => isRight(q.check, answers[q.node.id])).length };
}
