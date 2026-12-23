// Per-page numbered references: every source a section cites gets one number, in reading order.
import { linearOrder } from './tree.js';

export function buildRefs(nodes) {
  const seen = new Map();
  const byNode = new Map();
  for (const node of linearOrder(nodes)) {
    byNode.set(node.id, (node.sources ?? []).filter(s => s?.label).map(source => {
      const key = [source.label, source.url, source.locator, source.passage].join('|');
      if (!seen.has(key)) seen.set(key, { ...source, n: seen.size + 1 });
      return seen.get(key);
    }));
  }
  return { list: [...seen.values()], byNode };
}
