// The lab page: choose a network and a level, tap the map, and check the repair. Buttons type commands into the terminal,
// so everything that a button does can be learned as a command.
import { $, mk, rich, toast } from './dom.js';
import { S, inLab, bench, benchSite, ticket, newTicket, resetBench, labHint, labCheck, giveUp, faultsLeft, changed, save } from './game.js';
import { welcome, typeLine, renderPrompt } from './terminal.js';
import { drawMap, wayOnMap } from './netmap.js';
import { LEVELS, mapLinks, symptoms, reportOf } from '../engine/tickets.js';
import { clockText } from '../engine/state.js';
import { portUp } from '../engine/reach.js';
import { timeText } from '../engine/lecture.js';

let onMap = '', replyText = '', onMapOf = '';
const act = (text, lines, cls = 'btn') => { const b = mk('button', cls, text); b.type = 'button'; b.dataset.lines = JSON.stringify(lines); return b; };
const levelText = n => LEVELS[n].title + (n ? ' (' + LEVELS[n].xp + ' XP)' : '');
const lectureChips = ids => ids.map(id => DATA.lectures.find(l => l.id === id)).map(l => { const b = mk('button', '', (S.watched[l.id] ? '✓ ' : '▶ ') + l.number + '. ' + l.title); b.type = 'button'; b.dataset.id = l.id; return b; });
const plain = t => t.replaceAll('`', '');

// The documentation of the network: what is plugged in where, and who should show what. It never changes.
function planOf(site) {
  const table = (head, rows) => { const t = mk('table', 'plan'), line = (tag, cells) => { const r = mk('tr'); r.append(...cells.map(c => mk(tag, '', c))); return r; }; t.append(line('th', head), ...rows.map(r => line('td', r))); return t; };
  const { switches, endpoints, links } = site.setup, inVlan = e => Object.entries(switches.find(s => s.name === e.sw).access).find(([, list]) => list.some(r => { const [a, b = a] = r.split('-'), n = p => Number(p.split('/').at(-1)), base = p => p.slice(0, p.lastIndexOf('/')); return base(a) === base(e.port) && n(e.port) >= n(a) && n(e.port) <= n(b); }))[0];
  const job = e => e.wants ? 'shows ' + endpoints.find(x => x.sends?.[0].group === e.wants).name + ', group ' + e.wants : e.sends ? 'sends to ' + e.sends[0].group : e.plays ? 'plays ' + e.plays : e.partner ? 'works with ' + e.partner : '';
  const lagOf = ([sw, port]) => Object.entries(switches.find(s => s.name === sw).lags || {}).find(([, l]) => l.ports.some(r => r === port || (r.includes('-') && Number(port.split('/')[1]) >= Number(r.split('-')[0].split('/')[1]))))?.[0];
  const carried = Object.keys(switches[0].vlans).join(', '), querier = switches.find(s => s.igmp.querier.global).name, stack = switches.find(s => s.stack);
  const facts = mk('ul', 'facts');
  facts.append(...['VLANs: ' + Object.entries(switches[0].vlans).map(([id, name]) => id + ' ' + name).join(', ') + '.', 'The links between the switches carry VLAN ' + carried + ' with a tag.', 'The querier for VLAN 20 is ' + querier + '. IGMP snooping is on everywhere.',
    ...(links.some(l => lagOf(l.a)) ? ['The LAGs use LACP.'] : []), ...(stack ? [stack.name + ' is a stack of ' + stack.stack.units.length + ' units, connected in a ring.'] : []), ...(links.length >= switches.length && !stack ? ['The switches form a ring. Spanning tree blocks one port.'] : []), 'Every switch is saved.'].map(t => mk('li', '', t)));
  return [facts, table(['Device', 'Switch and port', 'VLAN', 'Job'], endpoints.map(e => [e.name + (e.screen ? ' (' + e.screen + ')' : ''), e.sw + ' ' + e.port, inVlan(e), job(e)])),
    table(['Cable from', 'to', 'LAG'], links.map(l => [l.a.join(' '), l.b.join(' '), lagOf(l.a) ? 'yes' : 'no']))];
}
const STATES = { up: 'Link up.', down: 'No link.', alone: 'Each end has a link, but the LAG does not use this cable.' };
function infoOf(b, site) {
  const l = b.lab, [type, ...rest] = onMap.split(' '), name = rest[0], box = [], row = mk('div', 'row'), title = t => box.push(mk('h3', '', t)), say = t => box.push(mk('p', '', t));
  const open = sw => act('Console: ' + sw, ['connect ' + sw]);
  if (type === 'switch' || type === 'unit') {
    const sw = l.switches[name];
    if (type === 'unit') {
      const u = sw.stack.units[rest[1]];
      title(name + ', unit ' + rest[1]); say('This unit ' + (u.on ? 'is on.' : 'is off.'));
      row.append(act(u.on ? 'Turn unit ' + rest[1] + ' off' : 'Turn unit ' + rest[1] + ' on', ['connect ' + name, 'unit ' + (u.on ? 'off ' : 'on ') + rest[1]]));
    } else { title(name); say(sw.model + ', simulated. ' + Object.keys(sw.ports).filter(p => !p.startsWith('lag') && portUp(l, name, p)).length + ' ports have a link.'); }
    row.prepend(open(name));
  } else {
    const k = mapLinks(l).find(x => x.id === onMap), end = k && (k.type === 'device' ? k.b : k.a), dev = type === 'device' && l.endpoints.find(e => e.name === name), stack = type === 'stack';
    if (!k) return [mk('p', 'dim', 'Tap a switch, a device or a cable.')];
    if (dev) {
      const bad = symptoms(site, l).find(s => s.name === name), way = wayOnMap(l, name);
      title(name + (dev.screen ? ', ' + dev.screen : '')); say('Plugged into ' + end[0] + ' port ' + end[1] + '. ' + STATES[k.state] + (k.out ? ' The cable is not plugged in.' : ''));
      if (dev.screen) say(bad ? 'What people notice: ' + bad.text + '.' : 'People notice nothing wrong here.');
      if (way.to.size) say(dev.sends.length ? 'The moving lines show where its video goes.' : 'The moving lines show the way from ' + [...way.from][0] + ' to here.');
      else if (dev.wants || dev.plays) say('Nothing arrives here at the moment.');
    } else {
      title((stack ? 'Stack cable, ' : 'Cable, ') + k.a.join(' port ') + ' to ' + (stack ? 'port ' + k.b[1] : k.b.join(' port ')));
      say(k.state === 'spare' ? 'Link up. Spanning tree blocks ' + k.blocked.join(' port ') + ', so this cable waits as a spare.' : STATES[k.state] + (k.out ? ' The cable is not plugged in.' : ''));
    }
    row.append(act(k.out ? 'Plug the cable in' : 'Pull the cable', ['connect ' + end[0], (k.out ? 'plug ' : 'pull ') + end[1]]), act('Use a new cable', ['connect ' + end[0], 'newcable ' + end[1]]), open(end[0]), ...(type === 'link' ? [open(k.b[0])] : []));
    if (dev && dev.wants) row.append(...l.endpoints.filter(e => e.sends.length && e.sends[0].group !== dev.wants).map(e => act('Show ' + e.name + ' here', ['tune ' + name + ' ' + e.name])));
  }
  return [...box, row, ...(replyText ? [mk('p', 'reply', replyText)] : [])];
}
function reportNodes(t, faults, title) {
  const out = [mk('h3', '', title)];
  for (const f of faults) {
    const r = reportOf(f), find = mk('p'), mend = mk('p');
    find.append('Quickest way to see it: ', ...r.find.flatMap((c, i) => [...(i ? [', '] : []), mk('code', '', c)]));
    mend.append('Repair: ', ...r.mend.flatMap((c, i) => [...(i ? [', '] : []), mk('code', '', c)]));
    const chips = mk('div', 'chips lect'); chips.append(...lectureChips(r.learn));
    out.push(mk('p', 'found', r.what), find, mend, mk('p', '', r.tip), chips);
  }
  return out;
}
const showTimer = () => { $('labtimer').textContent = S.timed ? 'Time ' + timeText(S.bench.spent || 0) : 'Show the time'; $('labtimer').setAttribute('aria-pressed', S.timed); };

export function renderBench() {
  if (!inLab()) return;
  const b = bench(), site = benchSite(), t = ticket(), level = LEVELS[b.level], done = b.state === 'done', now = symptoms(site, b.lab), key = [b.site, b.level, b.seed].join();
  if (onMapOf !== key) { onMapOf = key; onMap = replyText = ''; $('labsite').value = b.site; $('lablevel').value = b.level; $('labplan').replaceChildren(...planOf(site)); }
  const solved = LEVELS.reduce((n, l) => n + (S.fixed[l.id] || 0), 0);
  $('labintro').textContent = 'A whole simulated network, with real commands. You get a complaint, like in real life, and you find the reason.' + (solved ? ' You have solved ' + solved + (solved === 1 ? ' ticket.' : ' tickets.') : '');
  showAbout();
  const head = mk('p', 'chap', b.level ? 'Ticket ' + b.seed + ': ' + site.title + ', ' + level.title : 'Free practice: ' + site.title), list = mk('ul');
  head.append(mk('span', 'when', clockText(b.lab)));
  list.append(...(b.level ? t.says : ['Nothing is broken. Pull a cable, turn a port off, change a VLAN. Watch the map and the screens. Start again brings everything back.']).map(x => mk('li', '', x)));
  const note = b.level ? 'There ' + (level.faults === 1 ? 'is 1 fault' : 'are ' + level.faults + ' faults') + (t.silent ? ', and ' + (t.silent === 1 ? 'one of them is' : t.silent + ' of them are') + ' silent: people see nothing' : '') + '. Repair, save, then check.' : '';
  $('labticket').replaceChildren(head, ...(b.level ? [mk('p', '', 'What people said:')] : []), list, ...(note ? [mk('p', 'dim', note)] : []));
  const at = document.activeElement?.closest?.('#labmap [data-pick]')?.dataset.pick;
  $('labmap').replaceChildren(drawMap(site, b.lab, onMap));
  if (at) $('labmap').querySelector('.node[data-pick="' + at + '"],[role=button][data-pick="' + at + '"]')?.focus({ preventScroll: true });
  $('labinfo').replaceChildren(...infoOf(b, site));
  $('labcheck').textContent = b.level ? 'Check my repair' : 'Check the network';
  for (const id of ['labhint', 'labanswer']) $(id).hidden = !b.level || done;
  $('labanswer').disabled = b.state !== 'open';
  $('labsaid').replaceChildren(...b.said.map(x => mk('p', '', x))); $('labsaid').className = 'said' + (b.said.length ? done || (!b.level && !now.length) ? ' good' : ' warn' : '');
  $('labhints').replaceChildren(...b.notes.map(x => rich('p', x)));
  $('labreport').hidden = b.state === 'open' || !b.level;
  if (done) $('labreport').replaceChildren(mk('h3', '', 'Solved' + (b.won ? ': +' + b.won + ' XP' : '')), mk('p', '', b.typed + ' commands' + (b.notes.length ? ', ' + b.notes.length + (b.notes.length === 1 ? ' hint' : ' hints') : ', no hints') + ', ' + timeText(b.spent) + ' minutes.'), ...reportNodes(t, t.faults, 'What was wrong'));
  else if (b.state === 'shown') { const left = faultsLeft(); $('labreport').replaceChildren(...(left.length ? reportNodes(t, left, 'The answer. Now repair it yourself.') : [mk('p', '', 'Every fault is repaired. Save, and check.')])); }
  $('labchips').replaceChildren(...site.commands.map(c => { const x = mk('button', '', c); x.type = 'button'; x.dataset.cmd = c; return x; }));
  $('lablearn').replaceChildren(...lectureChips(site.learn));
  $('tgoals').replaceChildren(...(b.level ? (done ? [mk('p', 'met', '✓ Ticket ' + b.seed + ' is solved. Read the report below the map.')] : now.length ? now.map(s => mk('p', '', '○ ' + s.screen + ': ' + s.text)) : [mk('p', '', '○ People see nothing wrong now. Type check.')]) : [mk('p', '', 'Free practice: ' + site.title)]));
  showTimer();
}
function showAbout() { const s = DATA.sites.find(x => x.id === $('labsite').value), l = LEVELS[$('lablevel').value]; $('lababout').textContent = s && l ? s.about + ' ' + l.about : ''; }
function pickOnMap(id) { onMap = id; replyText = ''; renderBench(); }
function pressed(lines) {
  let last = null;
  for (const l of lines) if (l !== 'connect ' + bench().lab.console.sw || lines.length === 1) last = typeLine(l);
  replyText = last ? plain(last.err || last.out) : '';
  renderBench();
}
export function startBenchPage() {
  $('labsite').append(...DATA.sites.map(s => new Option(s.title, s.id)));
  $('lablevel').append(...LEVELS.map(l => new Option(levelText(l.id), l.id)));
  for (const id of ['labsite', 'lablevel']) $(id).addEventListener('change', showAbout);
  $('labnew').addEventListener('submit', ev => { ev.preventDefault(); newTicket($('labsite').value, Number($('lablevel').value)); welcome(); $('labticket').scrollIntoView({ block: 'nearest' }); });
  const pick = ev => { const g = ev.target.closest('[data-pick]'); if (g) pickOnMap(g.dataset.pick); };
  $('labmap').addEventListener('click', pick);
  $('labmap').addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(ev); } });
  $('labinfo').addEventListener('click', ev => { const b = ev.target.closest('[data-lines]'); if (b) pressed(JSON.parse(b.dataset.lines)); });
  $('labcheck').addEventListener('click', () => { typeLine('check'); if (S.bench.state === 'done') { toast('Ticket solved'); $('labreport').scrollIntoView({ block: 'nearest' }); } else $('labsaid').scrollIntoView({ block: 'nearest' }); });
  $('labhint').addEventListener('click', () => { const said = labHint(); if (!S.bench.notes.includes(said)) toast(plain(said)); $('labhints').scrollIntoView({ block: 'nearest' }); });
  $('labanswer').addEventListener('click', () => { giveUp(); $('labreport').scrollIntoView({ block: 'nearest' }); });
  $('labreset').addEventListener('click', () => { resetBench(); welcome(); toast('Everything is back to how it started.'); });
  $('labtimer').addEventListener('click', () => { S.timed = !S.timed; changed(); });
  for (const b of document.querySelectorAll('[data-wait]')) b.addEventListener('click', () => { typeLine('wait ' + b.dataset.wait); replyText = ''; });
  // The clock on the wall runs while the page is open, and stops when the ticket is solved.
  setInterval(() => { if (!inLab() || document.hidden || S.bench.state === 'done') return; S.bench.spent++; showTimer(); }, 1000);
  addEventListener('pagehide', save);
}
