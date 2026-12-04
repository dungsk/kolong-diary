// Small DOM helpers shared by every screen.
export const $ = id => document.getElementById(id);

// el('button', {className: 'btn', onclick}, 'text', child...)
export function el(tag, props, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'dataset' || k === 'style') Object.assign(n[k], v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...children.filter(c => c != null && c !== false));
  return n;
}

let toastT = 0;
export function toast(msg, secs = 2.6) {
  const t = $('toast'); t.textContent = msg; t.hidden = false; t.style.opacity = 1;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.style.opacity = 0; setTimeout(() => { t.hidden = true; }, 400); }, secs * 1000);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = el('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {}
    ta.remove(); return ok;
  }
}

export function saveBlob(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// destructive buttons need a second tap within 3 seconds
export function twoTap(btn, label, armedLabel, onConfirm) {
  btn.textContent = label;
  btn.addEventListener('click', () => {
    if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = label; onConfirm(); return; }
    btn.dataset.armed = '1'; btn.textContent = armedLabel;
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = label; } }, 3000);
  });
  return btn;
}

// lets screens switch views without importing the app module (app.js fills these in)
export const nav = { show: view => {}, openLogin: () => {} };
