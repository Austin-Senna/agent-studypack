// Just enough DOM to drive the real page and panel: an element answers every selector with one stable child.
export function element() {
  const found = new Map();
  const handlers = {};
  const el = {
    value: '', innerHTML: '', textContent: '', hidden: false, dataset: {}, children: [], parent: null,
    style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, focus() {}, getBoundingClientRect: () => ({ width: 0 }),
    querySelector: (sel) => { if (!found.has(sel)) found.set(sel, element()); return found.get(sel); },
    querySelectorAll: () => [],
    addEventListener: (type, f) => { (handlers[type] ??= []).push(f); },
    fire: (type, event = {}) => Promise.all((handlers[type] ?? []).map(f => f({ preventDefault() {}, ...event }))),
    append(...els) { for (const e of els) { e.parent = el; el.children.push(e); } },
    prepend(e) { e.parent = el; el.children.unshift(e); },
    before(e) { e.parent = el.parent; el.parent.children.splice(el.parent.children.indexOf(el), 0, e); },
    replaceChildren(...els) { el.children = els; },
    remove() { el.parent.children = el.parent.children.filter(e => e !== el); },
    get childElementCount() { return el.children.length; },
  };
  return el;
}
