// Kleine DOM-Helfer: Elemente, Overlays (mit Fokusfalle), Toasts.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Element erzeugen: el('button', {class:'btn', onclick}, 'Text', kind2, …) */
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

/** SVG-Icon aus dem Sprite in index.html */
export function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// ---------------- Overlays ----------------
const openStack = [];

export function openOverlay(node, { onClose } = {}) {
  if (openStack.some((o) => o.node === node)) return;
  const prevFocus = document.activeElement;
  node.hidden = false;
  node.classList.remove('is-closing');
  const entry = { node, onClose, prevFocus };
  openStack.push(entry);
  // Fokus in das Overlay setzen (erster Button), Esc schliesst
  requestAnimationFrame(() => {
    const f = node.querySelector('[data-autofocus]') || node.querySelector('button, [href], input, select, [tabindex]:not([tabindex="-1"])');
    f?.focus({ preventScroll: true });
  });
}

export function closeOverlay(node) {
  const idx = openStack.findIndex((o) => o.node === node);
  if (idx < 0) return;
  const [entry] = openStack.splice(idx, 1);
  node.hidden = true;
  entry.onClose?.();
  if (entry.prevFocus && document.contains(entry.prevFocus)) entry.prevFocus.focus({ preventScroll: true });
}

export function topOverlay() {
  return openStack[openStack.length - 1]?.node || null;
}

// Fokusfalle + Esc für das oberste Overlay
document.addEventListener('keydown', (e) => {
  const top = openStack[openStack.length - 1];
  if (!top) return;
  if (e.key === 'Escape' && top.node.dataset.dismiss !== 'false') {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeOverlay(top.node);
    return;
  }
  if (e.key === 'Tab') {
    const f = $$('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])', top.node).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
}, true);

// ---------------- Toasts ----------------
export function toast(msg, { action, onAction, duration = 3600 } = {}) {
  const wrap = $('#toasts');
  if (!wrap) return;
  while (wrap.children.length >= 2) wrap.firstElementChild.remove();
  const t = el('div', { class: 'toast', role: 'status' }, el('span', {}, msg));
  let timer = 0;
  const kill = () => {
    clearTimeout(timer);
    t.remove();
  };
  if (action) {
    t.append(
      el('button', {
        type: 'button',
        onclick: () => {
          onAction?.();
          kill();
        },
      }, action),
    );
  }
  wrap.append(t);
  timer = setTimeout(kill, duration);
  return kill;
}
