// The live map of the lab: switches, devices, and the state of every cable. It draws; bench.js decides what a tap does.
import { svg } from './scenes.js';
import { ICONS } from './pictures.js';
import { mapLinks, symptoms } from '../engine/tickets.js';
import { spread } from '../engine/spread.js';
import { wayTo } from '../engine/reach.js';
import { activeMembers } from '../engine/tree.js';

const spotOf = (lab, map, [name, port]) => { const n = lab.switches[name]?.stack ? name + '/' + port.split('/')[0] : name; return { x: map[n][0], y: map[n][1], sw: !!lab.switches[name] }; };
const HALF = { sw: [40, 24], dev: [21, 19] };
// Where a cable leaves the box of a device, plus a little space for its light.
function edgeOf(from, to, more = 0) {
  const [w, h] = HALF[from.sw ? 'sw' : 'dev'], dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, k = Math.min(w / Math.abs(dx || .001), h / Math.abs(dy || .001)) + more / len;
  return { x: from.x + dx * k, y: from.y + dy * k };
}
// The cables that carry the video or sound of this device right now: { 'sw|port that sends': true }, and the devices at both ends.
export function wayOnMap(lab, name) {
  const ep = lab.endpoints.find(e => e.name === name), sends = new Set(), from = new Set(), to = new Set();
  if (!ep) return { sends, from, to };
  const src = ep.wants ? lab.endpoints.find(e => e.sends.some(s => s.group === ep.wants)) : ep.sends.length ? ep : null;
  if (src) {
    const { got } = spread(lab, src, src.sends[0].group);
    for (const [n, g] of Object.entries(got)) if (ep === src ? lab.endpoints.find(e => e.name === n).wants === src.sends[0].group : n === name) { g.path.forEach(k => sends.add(k)); from.add(src.name); to.add(n); }
  }
  const partner = lab.endpoints.find(e => e.name === (ep.plays || ep.partner)), way = partner && wayTo(lab, partner, ep);
  for (const { sw, to: port } of way || []) { from.add(partner.name); to.add(name); for (const p of port.startsWith('lag') ? activeMembers(lab, sw, port) : [port]) sends.add(sw + '|' + p); }
  return { sends, from, to };
}
const LIGHT = { up: 'up', down: 'down', spare: 'up', alone: 'spare' };
function light(p, state) {
  const g = svg('g', { class: 'light ' + state, transform: `translate(${p.x} ${p.y})` });
  g.append(state === 'down' ? svg('path', { d: 'M-4-4L4 4M4-4L-4 4' }) : state === 'spare' ? svg('rect', { x: -4.5, y: -4.5, width: 9, height: 9 }) : svg('circle', { r: 4.5 }));
  return g;
}
export function drawMap(site, lab, chosen) {
  const root = svg('svg', { viewBox: '0 0 400 530', class: 'labmap', role: 'group', 'aria-label': 'Map of the network' }), links = mapLinks(lab).sort((a, b) => (a.type === 'stack') - (b.type === 'stack')), way = wayOnMap(lab, chosen.startsWith('device ') ? chosen.slice(7) : ''), bad = symptoms(site, lab), tops = [];
  for (const sw of Object.values(lab.switches).filter(s => s.stack)) {
    const all = Object.keys(sw.stack.units).map(u => site.map[sw.name + '/' + u]), x0 = Math.min(...all.map(p => p[0])) - 50, x1 = Math.max(...all.map(p => p[0])) + 50, y = all[0][1];
    root.append(svg('rect', { class: 'stackbox', x: x0, y: y - 36, width: x1 - x0, height: 108, rx: 12 }), svg('text', { class: 'big', x: (x0 + x1) / 2, y: y + 66, 'text-anchor': 'middle' }, sw.name));
  }
  for (const k of links) {
    const a = spotOf(lab, site.map, k.a), b = spotOf(lab, site.map, k.b), far = k.type === 'stack' && Math.abs(a.x - b.x) > 160, here = chosen === k.id || (k.type === 'device' && chosen === 'device ' + k.a[0]);
    const p = far ? { x: a.x, y: a.y + 24 } : edgeOf(a, b), q = far ? { x: b.x, y: b.y + 24 } : edgeOf(b, a), d = far ? `M${p.x} ${p.y}Q${(p.x + q.x) / 2} ${p.y + 40} ${q.x} ${q.y}` : `M${p.x} ${p.y}L${q.x} ${q.y}`;
    const goes = k.type === 'device' ? (way.from.has(k.a[0]) ? 'on' : way.to.has(k.a[0]) ? 'back' : '') : way.sends.has(k.a.join('|')) ? 'on' : way.sends.has(k.b.join('|')) ? 'back' : '';
    const names = k.type === 'device' ? k.a[0] + ' to ' + k.b.join(' port ') : k.a.join(' port ') + ' to ' + k.b.join(' port '), says = { up: 'link up', down: 'no link', spare: 'link up, waiting as a spare', alone: 'link up, but the LAG does not use it' }[k.state];
    const g = svg('g', { class: 'wire ' + k.type + ' ' + k.state + (here ? ' here' : ''), 'data-pick': k.type === 'device' ? 'device ' + k.a[0] : k.id, ...(k.type !== 'device' && { role: 'button', tabindex: 0, 'aria-label': 'Cable ' + names + ', ' + says }) });
    g.append(svg('path', { class: 'hit', d }), svg('path', { class: 'line', d }));
    if (goes) g.append(svg('path', { class: 'flowing ' + goes, d }));
    root.append(g);
    const la = far ? { x: p.x, y: p.y + 7 } : edgeOf(a, b, 9), lb = far ? { x: q.x, y: q.y + 7 } : edgeOf(b, a, 9), shows = end => k.blocked && end.join() === k.blocked.join() ? 'spare' : LIGHT[k.state];
    root.append(light(la, shows(k.a)), light(lb, shows(k.b)));
    if (here) for (const [at, end, back] of [[a, k.a, b], [b, k.b, a]]) if (end[1]) { const t = far ? { x: at.x, y: at.y + 45 } : edgeOf(at, back, 26); tops.push([t, end[1]]); }
  }
  const node = (name, kind, pick, lines, cls, above) => {
    const [x, y] = site.map[name], big = kind === 'switch', [w, h] = HALF[big ? 'sw' : 'dev'], g = svg('g', { class: 'node ' + cls + (chosen === pick ? ' here' : ''), transform: `translate(${x} ${y})`, 'data-pick': pick, role: 'button', tabindex: 0, 'aria-label': lines.join(' ') + (cls.includes('bad') ? ', has a problem' : '') });
    g.append(svg('rect', { class: 'box', x: -w, y: -h, width: w * 2, height: h * 2, rx: 7 }), svg('path', { class: 'icon', d: ICONS[kind], transform: big ? 'translate(0 -6) scale(.6)' : 'scale(.45)' }));
    if (big) g.append(svg('text', { y: 18, 'text-anchor': 'middle' }, lines[0]));
    else lines.forEach((t, i) => g.append(svg('text', { class: i ? 'sub' : '', y: above ? -h - 6 - (lines.length - 1 - i) * 12.5 : h + 13 + i * 12.5, 'text-anchor': 'middle' }, t)));
    if (cls.includes('bad')) g.append(svg('circle', { class: 'alarm', cx: w - 2, cy: -h + 2, r: 8 }), svg('text', { class: 'bang', x: w - 2, y: -h + 6.5, 'text-anchor': 'middle' }, '!'));
    root.append(g);
  };
  for (const sw of Object.values(lab.switches)) {
    if (!sw.stack) node(sw.name, 'switch', 'switch ' + sw.name, [sw.name], '');
    else for (const [u, x] of Object.entries(sw.stack.units)) node(sw.name + '/' + u, 'switch', 'unit ' + sw.name + ' ' + u, ['Unit ' + u], x.on ? '' : 'off');
  }
  for (const e of lab.endpoints) node(e.name, e.kind, 'device ' + e.name, [e.name, ...(e.screen ? e.screen.split(' ') : [])], bad.some(b => b.name === e.name) ? 'bad' : e.screen ? 'good' : '', site.map[e.name][1] < 100);   // the words stay away from the cable
  for (const [t, text] of tops) { const w = text.length * 6.6 + 8; const g = svg('g', { class: 'plug', transform: `translate(${t.x} ${t.y})` }); g.append(svg('rect', { x: -w / 2, y: -8, width: w, height: 16, rx: 4 }), svg('text', { y: 4, 'text-anchor': 'middle' }, text)); root.append(g); }
  return root;
}
