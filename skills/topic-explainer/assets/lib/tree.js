// Pure tree and ordering helpers. No DOM, no storage.

export function linearOrder(nodes) {
  return [...nodes].sort((a, b) => a.order - b.order);
}

export function buildTree(nodes) {
  const wrap = new Map(nodes.map(n => [n.id, { node: n, children: [] }]));
  const roots = [];
  for (const n of linearOrder(nodes)) {
    const self = wrap.get(n.id);
    const parent = n.parent ? wrap.get(n.parent) : null;
    if (parent) parent.children.push(self);
    else roots.push(self);
  }
  return roots;
}

export function ancestorsOf(nodes, id) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const chain = [];
  let cur = byId.get(id);
  const guard = new Set(); // a malformed parent cycle must not hang the page
  while (cur?.parent && !guard.has(cur.parent)) {
    guard.add(cur.parent);
    const parent = byId.get(cur.parent);
    if (!parent) break;
    chain.unshift(parent);
    cur = parent;
  }
  return chain;
}

export function descendantsOf(nodes, id) {
  return linearOrder(nodes).filter(n => ancestorsOf(nodes, n.id).some(a => a.id === id));
}
