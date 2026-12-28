// The console: input, output, history and Tab.
import { $, mk, toast, isPhone } from './dom.js';
import { S, lab, mission, run, nextMission, inLab, bench, benchSite } from './game.js';
import { debriefNodes } from './brief.js';
import { clockText } from '../engine/state.js';
import { promptOf, complete } from '../engine/cli.js';
import { duration } from '../engine/commands/game.js';

const out = $('out'), input = $('cmd');
let histAt = -1, tabLeaves = false;

export function print(text, cls) {
  if (!text) return;
  const block = mk('div', cls, isPhone() ? text.replace(/\.{4,}/g, '...') : text);   // long rows of dots do not fit a phone
  out.append(block);
  if (/^-{3,}/m.test(text)) {                       // a table: keep its columns, and scroll sideways if needed
    block.classList.add('table');
    if (block.scrollWidth > block.clientWidth) {
      block.tabIndex = 0;
      block.setAttribute('role', 'region');
      block.setAttribute('aria-label', 'Table, scrolls sideways');
      out.append(mk('div', 's', 'Scroll the table sideways to see every column.'));
    }
  }
  while (out.children.length > 400) out.firstChild.remove();
  out.scrollTop = out.scrollHeight;
}
function echo(line) {
  const row = mk('div', 'p', promptOf(lab()) + ' '), b = mk('button', '', line);
  b.type = 'button'; b.dataset.cmd = line; b.title = 'Use this command again';
  if (line) row.append(b);
  out.append(row);
}
export function renderPrompt() {
  const l = lab(), sw = l.console.sw;
  $('prompt').textContent = promptOf(l);
  $('tbar').textContent = 'Console: ' + sw + ' (' + l.switches[sw].model + ', simulated)';
}
export function setInput(text) {
  input.value = text; histAt = -1;
  input.focus({ preventScroll: true });
  input.setSelectionRange(text.length, text.length);
}
const EVENT = { none: 'froze', ok: 'picture is back', degraded: 'is breaking up', flooding: 'picture is back', off: 'lost its link', on: 'is back on', guarded: 'was turned off by BPDU guard', clean: 'sound is clear again', clicks: 'sound clicks', silent: 'no sound' };

export function submitLine() {
  const line = input.value;
  input.value = ''; histAt = -1; tabLeaves = false;
  typeLine(line);
}
export function typeLine(line) {
  let said = null;
  echo(line);
  if (line.trim()) {
    S.hist.push(line); if (S.hist.length > 200) S.hist.shift();
    const r = said = run(line);
    print(r.out);
    print(r.err, 'e');
    const l = lab(), times = [...new Set(r.events.map(e => e.at))];
    for (const at of times) for (const to of new Set(r.events.filter(e => e.at === at).map(e => e.to))) {
      if (to === 'note') { for (const e of r.events.filter(x => x.at === at && x.to === to)) print(clockText(l, at) + '  ' + e.receiver, 's'); continue; }
      print(clockText(l, at) + '  Radio: ' + r.events.filter(e => e.at === at && e.to === to).map(e => e.receiver).join(', ') + ': ' + EVENT[to] + '.', 's');
    }
    if (r.waited) print(duration(r.waited) + ' went by. It is now ' + clockText(l) + '.');
    for (const g of r.met) { print('✓ Goal done: ' + g.text, 'ok'); if (!r.won) toast('Goal done: ' + g.text); }
    if (r.won) finish(r.won);
  }
  renderPrompt();
  out.scrollTop = out.scrollHeight;
  return said;
}
function finish(xp) {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();   // the control page can finish a mission too
  $('donexp').textContent = '+' + xp + ' XP';
  $('donemsg').replaceChildren(...debriefNodes(mission()));
  const next = nextMission();
  $('donenext').hidden = !next;
  if (next) $('donenext').textContent = 'Next: ' + next.title;
  input.blur();
  $('done').showModal();
  $('done').scrollTop = 0;
}
export function tab() {
  const r = complete(lab(), input.value);
  if (r.words.length && r.line === input.value) { echo(input.value); print(r.words.join('  ')); }
  input.value = r.line;
}
export function history(step) {
  if (!S.hist.length) return;
  histAt = histAt < 0 ? (step < 0 ? S.hist.length - 1 : -1) : histAt + step;
  if (histAt >= S.hist.length) histAt = -1; else if (step < 0) histAt = Math.max(0, histAt);
  input.value = histAt < 0 ? '' : S.hist[histAt];
}
export function welcome() {
  out.replaceChildren();
  if (inLab()) {
    const b = bench();
    print('Lab, ' + benchSite().title + '. ' + (b.level ? 'Ticket ' + b.seed + '. Find the ' + (b.level > 1 ? 'faults' : 'fault') + ', repair and save, then type check.' : 'Free practice: nothing is broken yet.') + '\nType help for the basics, ? for switch commands, hint if you are stuck.\n', 's');
    return renderPrompt();
  }
  const m = mission();
  print('Grand Meridian, network console. Type help for the basics, ? for switch commands, hint if you are stuck.', 's');
  print('Mission ' + m.id + ': ' + m.title + '\n');
  renderPrompt();
}
export function startTerminal() {
  $('form').addEventListener('submit', ev => { ev.preventDefault(); submitLine(); });
  input.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowUp') { ev.preventDefault(); history(-1); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); history(1); }
    else if (ev.ctrlKey && ev.key.toLowerCase() === 'z' && !input.value) { ev.preventDefault(); input.value = '^z'; submitLine(); }
    else if (ev.key === 'Escape') tabLeaves = true;                       // lets keyboard users move on with Tab
    else if (ev.key === 'Tab' && !ev.shiftKey && !tabLeaves) { ev.preventDefault(); tab(); }
    else if (ev.key !== 'Tab') tabLeaves = false;
  });
  out.addEventListener('click', ev => { const b = ev.target.closest('[data-cmd]'); if (b) setInput(b.dataset.cmd); else if (!getSelection().toString() && !isPhone()) input.focus({ preventScroll: true }); });
}
