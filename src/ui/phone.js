// Phone layout: the two views and the row of extra keys.
import { $, mk, isPhone } from './dom.js';
import { setInput, submitLine, tab, history } from './terminal.js';

const field = () => $('cmd');
// [label, what it does]. Words get a space on each side; signs go in as they are.
const word = w => [w, () => insert(w, true)], sign = s => [s, () => insert(s, false)];
const KEYS = [
  ['Tab', tab], ['?', () => { insert('?', false); submitLine(); }], ['↑', () => history(-1)], sign('/'),
  ...['show', 'wait', 'streams', 'tune', 'clocks', 'sounds', 'ndi', 'changes', 'profile', 'enable', 'configure', 'interface', 'vlan', 'igmpsnooping', 'querier', 'exit', '| include'].map(word),
  ['Clear', () => setInput('')], ['Run', submitLine]
];
function insert(text, isWord) {
  const f = field(), a = f.selectionStart ?? f.value.length, before = f.value.slice(0, a), after = f.value.slice(f.selectionEnd ?? a);
  const t = isWord ? (before && !/\s$/.test(before) ? ' ' : '') + text + (/^\s/.test(after) ? '' : ' ') : text;
  f.value = before + t + after;
  f.setSelectionRange(a + t.length, a + t.length);
}
export function setView(view) {
  document.querySelector('main').dataset.view = view;
  document.querySelectorAll('#tabbar button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
  if (!isPhone()) return;
  document.querySelector(view === 'term' ? '.term' : document.body.dataset.page === 'lab' ? '#bench' : '.house').scrollIntoView({ block: 'start' });
  $('out').scrollTop = $('out').scrollHeight;
}
export function useCommand(text) { if (isPhone()) setView('term'); setInput(text); }

export function startPhone() {
  $('keys').append(...KEYS.map(([label]) => { const b = mk('button', '', label); b.type = 'button'; if (label === '↑') b.setAttribute('aria-label', 'Last command'); return b; }));
  $('keys').addEventListener('pointerdown', ev => ev.preventDefault());     // keep the phone keyboard open
  $('keys').addEventListener('click', ev => { const i = [...$('keys').children].indexOf(ev.target.closest('button')); if (i >= 0) { KEYS[i][1](); if (!$('done').open) field().focus({ preventScroll: true }); } });
  $('tabbar').addEventListener('click', ev => { const b = ev.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
  $('gototerm').addEventListener('click', () => setView('term'));
  field().addEventListener('focus', () => document.body.classList.add('typing'));
  field().addEventListener('blur', () => document.body.classList.remove('typing'));
}
