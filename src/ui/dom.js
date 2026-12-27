export const $ = id => document.getElementById(id);
export function mk(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
// Text with `code` in backticks, as a list of nodes. Nothing is ever parsed as HTML.
export function rich(tag, text) {
  const e = mk(tag);
  text.split('`').forEach((part, i) => e.append(i % 2 ? mk('code', '', part) : part));
  return e;
}
export function toast(text) {
  const t = mk('div', 'toast', text);
  $('toasts').append(t);
  setTimeout(() => t.remove(), 3500);
}
export const isPhone = () => matchMedia('(max-width: 700px)').matches;
