// The control page: all switches, their ports, network profiles and the log. Every button types a command into the terminal,
// so the page and the command line can never disagree.
import { $, mk } from './dom.js';
import { S, lab, mission } from './game.js';
import { typeLine } from './terminal.js';
import { clockText } from '../engine/state.js';
import { portUp } from '../engine/reach.js';
import { rates } from '../engine/traffic.js';
import { unsaved, profileOf, SEVERITIES } from '../engine/control.js';

let shown = '', picked = [], of = 0;
const portList = ports => [...ports].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(',');
const button = (text, pressed) => { const b = mk('button', '', text); b.type = 'button'; if (pressed !== undefined) b.setAttribute('aria-pressed', pressed); return b; };

export function renderBoard() {
  const l = lab();
  $('boardbtn').hidden = !l.profiles;
  if (!l.profiles || !$('board').open) return;
  if (of !== S.cur || !l.switches[shown]) { of = S.cur; shown = l.console.sw; picked = []; }
  const sw = l.switches[shown];
  $('btitle').textContent = mission().title;
  $('bswitches').replaceChildren(...Object.values(l.switches).map(s => {
    const b = button(s.name, s.name === shown); b.dataset.sw = s.name;
    b.append(mk('small', '', Object.keys(s.ports).filter(p => portUp(l, s.name, p)).length + ' ports in use, ' + (unsaved(s) ? 'not saved' : 'saved')));
    return b;
  }));
  $('bstate').className = 'bstate ' + (unsaved(sw) ? 'warn' : 'good');
  $('bstate').textContent = unsaved(sw) ? 'There are changes that a restart would lose.' : 'All settings of ' + shown + ' are saved.';
  $('bports').replaceChildren(...Object.entries(sw.ports).map(([p, x]) => {
    const up = portUp(l, shown, p), dev = l.endpoints.find(e => e.sw === shown && e.port === p), link = l.links.flatMap(k => [[k.a, k.b], [k.b, k.a]]).find(([a]) => a[0] === shown && a[1] === p);
    const r = up ? rates(l, shown, p) : null, prof = profileOf(l, shown, p), b = button('', picked.includes(p)), name = mk('b', '', p + ' ');
    name.append(mk('i', '', up ? '●' : '○'), mk('span', 'sr', up ? ' link up' : ' no link'));
    b.dataset.port = p; b.className = up ? 'up' : '';
    b.append(name, mk('span', '', dev ? dev.name : link ? 'to ' + link[1][0] : 'free'), mk('em', '', prof ? prof.name : x.tagged.length ? 'Link, ' + x.member.length + ' VLANs' : 'VLAN ' + x.pvid), mk('span', '', r ? r.tx + r.rx + ' Mbps' : 'no link'));
    return b;
  }));
  $('bpick').textContent = picked.length ? 'Chosen: ' + portList(picked).replaceAll(',', ', ') : 'Tap the ports, then apply a profile.';
  $('bprofiles').replaceChildren(...l.profiles.map(p => {
    const row = mk('div'), text = mk('span'), b = button('Apply'); b.className = 'btn'; b.dataset.profile = p.name; b.disabled = !picked.length;
    b.setAttribute('aria-label', 'Apply the profile ' + p.name);
    text.append(mk('b', '', p.name), mk('small', '', p.about)); row.append(text, b);
    return row;
  }));
  $('bsave').disabled = !unsaved(sw);
  $('blog').replaceChildren(...sw.log.slice(0, 4).map(m => mk('li', '', (m.time || clockText(l, m.at)) + '  ' + SEVERITIES[m.sev] + '  ' + m.text)));
}
// The page belongs to one switch, and the console may be on another one.
function send(line) { if (lab().console.sw !== shown) typeLine('connect ' + shown); typeLine(line); }
export function startBoard() {
  $('boardbtn').addEventListener('click', () => { $('board').showModal(); renderBoard(); });
  $('bclose').addEventListener('click', () => $('board').close());
  $('bswitches').addEventListener('click', ev => { const b = ev.target.closest('[data-sw]'); if (b) { shown = b.dataset.sw; picked = []; renderBoard(); $('bswitches').querySelector('[aria-pressed=true]').focus(); } });
  $('bports').addEventListener('click', ev => {
    const p = ev.target.closest('[data-port]')?.dataset.port;
    if (!p) return;
    picked = picked.includes(p) ? picked.filter(x => x !== p) : [...picked, p];
    renderBoard(); $('bports').querySelector('[data-port="' + p + '"]').focus();
  });
  $('bprofiles').addEventListener('click', ev => { const b = ev.target.closest('[data-profile]'); if (!b) return; const ports = portList(picked); picked = []; send('profile ' + b.dataset.profile + ' ' + ports); });
  $('bsave').addEventListener('click', () => {
    if (lab().console.sw !== shown) typeLine('connect ' + shown);
    const { mode } = lab().console;
    if (mode === 'user') typeLine('enable'); else if (mode !== 'priv') typeLine('^z');
    typeLine('write memory');
  });
}
