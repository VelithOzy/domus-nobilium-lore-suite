// The journal draws HTML strings. These replace only the parts whose markup changed, so
// loaded pictures, focus, scroll positions and open menus survive a redraw.
const drawn = new WeakMap();

// Fills one region. Returns whether it had to change.
export function fill(el, html) {
  if (drawn.get(el) === html) return false;
  el.innerHTML = html;
  drawn.set(el, html);
  return true;
}
// Forgets a region that was emptied some other way.
export const forget = (el) => drawn.delete(el);

// Makes `parent` hold exactly `items`, in order. Each item is one root element, known by its
// key. `inner` patches a list inside that element: { sel, items }.
export function patch(parent, items) {
  // Leftovers from before the first patch have no key.
  const old = new Map();
  for (const node of [...parent.children]) {
    const key = node.patchKey;
    if (key === undefined || old.has(key)) node.remove();
    else old.set(key, node);
  }
  const fresh = items.filter(({ key, html }) => drawn.get(old.get(key)) !== html);
  const template = document.createElement("template");
  template.innerHTML = fresh.map((i) => i.html).join("");
  const made = new Map([...template.content.children].map((node, i) => [fresh[i], node]));
  const keep = new Set(items.map((i) => i.key));
  for (const [key, node] of old) if (!keep.has(key)) node.remove();
  let at = parent.firstElementChild;
  for (const item of items) {
    let node = made.get(item);
    if (node) {
      node.patchKey = item.key;
      drawn.set(node, item.html);
      const before = old.get(item.key);
      if (before) {
        if (at === before) at = node;
        before.replaceWith(node);
        // The list inside may be the same, so it moves over as it is.
        if (item.inner)
          node.querySelector(item.inner.sel).append(...before.querySelector(item.inner.sel).children);
      }
    } else node = old.get(item.key);
    if (node === at) at = at.nextElementSibling;
    else parent.insertBefore(node, at);
    if (item.inner) patch(node.querySelector(item.inner.sel), item.inner.items);
  }
}
