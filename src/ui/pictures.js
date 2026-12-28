// The pictures of a lecture. What is on screen depends only on the scene, the sentence and the seconds into it, so jumping around always works.
import { mk } from './dom.js';
import { onScreen } from '../engine/lecture.js';
import { svg, STILL } from './scenes.js';

const LAYER_NAMES = ['Physical', 'Data Link', 'Network', 'Transport', 'Session', 'Presentation', 'Application'];
const latest = (list, line) => (list || []).findLast(x => (x.at || 1) <= line);
const amount = (v, unit) => (unit ? v + ' ' + unit : mbps(v));
const mbps = v => (v >= 1000 ? v / 1000 + ' Gbps' : v + ' Mbps');
// Things that come later keep their place, so nothing jumps when they appear.
const wait = (el, x, line) => { if ((x.at || 1) > line) el.classList.add('later'); else if ((x.at || 1) === line) el.classList.add('fresh'); return el; };
const gone = (x, line) => line > (x.to ?? Infinity);

// Simple line drawings, each about 76 by 52 around the middle.
export const ICONS = {
  laptop: 'M-26-24H26V12H-26ZM-38 20H38L32 26H-32Z', phone: 'M-14-28H14V28H-14ZM-4 21H4', server: 'M-26-28H26V28H-26ZM-26-9H26M-26 10H26M-16-18H-8M-16 1H-8M-16 19H-8',
  switch: 'M-42-18H42V18H-42ZM-32 2H-22V10H-32ZM-14 2H-4V10H-14ZM4 2H14V10H4ZM22 2H32V10H22ZM-32-9H-14', router: 'M0-28A28 28 0 1 0 0 28A28 28 0 1 0 0-28M-16 0H16M9-7L16 0L9 7M0-16V-6M0 6V16',
  ap: 'M-26 8H26V24H-26ZM-10-2A14 14 0 0 1 10-2M-19-11A27 27 0 0 1 19-11M-28-20A40 40 0 0 1 28-20', cloud: 'M-26 20A15 15 0 0 1-28-9A20 20 0 0 1 8-19A17 17 0 0 1 32-3A12 12 0 0 1 28 20Z',
  encoder: 'M-36-20H36V20H-36ZM-24-9L-8 0L-24 9ZM4 0H24M17-7L24 0L17 7', decoder: 'M-36-20H36V20H-36ZM-26 0H-6M-13-7L-6 0L-13 7M8-9H26V9H8Z',
  display: 'M-38-27H38V17H-38ZM-14 27H14M0 17V27', camera: 'M-34-18H14V18H-34ZM14-6L34-16V16L14 6',
  speaker: 'M-18-28H18V28H-18ZM0-20A5 5 0 1 0 0-10A5 5 0 1 0 0-20M0-2A11 11 0 1 0 0 20A11 11 0 1 0 0-2', mixer: 'M-36-24H36V24H-36ZM-20-16V16M0-16V16M20-16V16M-26-6H-14M-6 8H6M14-2H26', clock: 'M0-28A28 28 0 1 0 0 28A28 28 0 1 0 0-28M0-18V0L12 8'
};

// The part of the 800 by 440 drawing that is used, so that a small drawing fills a small screen. It is the same for every sentence of a scene.
function frameOf(see) {
  const spot = Object.fromEntries(see.nodes.map(n => [n.id, n])), half = t => t.length * 7 + 14;
  const xs = [...see.nodes.flatMap(n => { const w = Math.max(56, half(n.label), half(n.sub || '')); return [n.x - w, n.x + w]; }), ...(see.notes || []).flatMap(t => [t.x - half(t.text), t.x + half(t.text)]), ...(see.flows || []).flatMap(f => f.path.flatMap(id => [spot[id].x - half(f.text), spot[id].x + half(f.text)]))];
  const ys = [...see.nodes.flatMap(n => [n.y - 44, n.y + (n.sub ? 98 : 72)]), ...(see.notes || []).flatMap(t => [t.y - 28, t.y + 12])];
  const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(800, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(440, Math.max(...ys));
  const w = Math.max(540, x1 - x0), h = Math.max(300, y1 - y0);
  return [(x0 + x1 - w) / 2, (y0 + y1 - h) / 2, w, h].map(Math.round).join(' ');
}
function net(see, line) {
  const root = svg('svg', { viewBox: frameOf(see), class: 'pic-net', role: 'img', 'aria-label': 'Drawing: ' + see.nodes.map(n => n.label).join(', ') });
  const spot = Object.fromEntries(see.nodes.map(n => [n.id, n]));
  for (const k of (see.links || []).filter(k => onScreen(k, line))) root.append(svg('line', { class: 'cable' + ((k.at || 1) === line ? ' fresh' : '') + (k.radio ? ' radio' : '') + (k.off ? ' off' : ''), x1: spot[k.a].x, y1: spot[k.a].y + (k.shift || 0), x2: spot[k.b].x, y2: spot[k.b].y + (k.shift || 0) }));
  for (const n of see.nodes.filter(n => onScreen(n, line))) {
    const spotted = svg('g', { transform: `translate(${n.x} ${n.y})`, class: 'device', 'data-kind': n.kind, 'data-name': n.label, role: 'button', tabindex: 0, 'aria-label': 'What does this do? ' + n.label }), g = svg('g', { class: (n.at || 1) === line ? 'fresh' : '' });
    spotted.append(g);
    g.append(svg('rect', { class: 'plate', x: -48, y: -36, width: 96, height: 72, rx: 10 }), svg('path', { class: 'icon', d: ICONS[n.kind] }), svg('text', { y: 62, 'text-anchor': 'middle' }, n.label));
    if (n.sub) g.append(svg('text', { class: 'sub', y: 88, 'text-anchor': 'middle' }, n.sub));
    root.append(spotted);
  }
  for (const t of (see.notes || []).filter(t => onScreen(t, line))) root.append(svg('text', { class: 'mark ' + ((t.at || 1) === line ? 'fresh ' : '') + (t.tone || ''), x: t.x, y: t.y, 'text-anchor': 'middle' }, t.text));

  // Moving labels. They travel together, unless "then" says that one waits for the one before.
  // A place on the way is a number: 0 is the start, 1 is the second device, 1.5 is half way from there to the third.
  let turn = 0;
  const flows = (see.flows || []).filter(f => (f.at || 1) <= line && line <= (f.to ?? f.at ?? 1)).map((f, i) => {
    if (f.then && i) turn++;
    const g = svg('g', { class: 'flow ' + (f.tone || '') }), w = f.text.length * 12.5 + 22, pts = f.path.map(id => ({ x: spot[id].x, y: spot[id].y + (f.shift || 0) }));
    g.append(svg('rect', { class: 'grip', x: -w / 2 - 12, y: -38, width: w + 24, height: 76 }), svg('rect', { x: -w / 2, y: -18, width: w, height: 36, rx: 18 }), svg('text', { y: 8, 'text-anchor': 'middle' }, f.text));
    root.append(g);
    const legs = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
    return { g, pts, legs, turn, text: f.text, names: f.path.map(id => spot[id].label) };
  });
  if (!flows.length) return [root, null];
  const show = (now, spotOf) => {
    for (const f of flows) {
      f.g.style.display = f.turn === now ? '' : 'none';
      const at = Math.min(f.legs.length, spotOf(f)), i = Math.min(f.legs.length - 1, Math.floor(at)), a = f.pts[i], b = f.pts[i + 1], k = at - i;
      f.g.setAttribute('transform', `translate(${a.x + (b.x - a.x) * k} ${a.y + (b.y - a.y) * k})`);
    }
  };
  const along = (f, part) => {   // the same speed on a long and on a short cable
    let left = part * f.legs.reduce((a, b) => a + b, 0), i = 0;
    while (i < f.legs.length - 1 && left > f.legs[i]) left -= f.legs[i++];
    return i + left / f.legs[i];
  };
  const when = sec => { const trip = sec / 1.7; return { turn: Math.floor(trip) % (turn + 1), part: STILL ? 0.75 : Math.min(1, trip % 1 * 1.15) }; };
  const move = sec => { const w = when(sec); show(w.turn, f => along(f, w.part)); };
  // For the hand of the viewer, when the lecture is paused.
  move.flows = flows; move.root = root;
  move.hops = Array.from({ length: turn + 1 }, (_, t) => Math.max(...flows.filter(f => f.turn === t).map(f => f.legs.length)));
  move.hand = (t, at) => show(t, () => at);
  move.spot = sec => { const w = when(sec), f = flows.filter(f => f.turn === w.turn).sort((a, b) => b.legs.length - a.legs.length)[0]; return { turn: w.turn, at: along(f, w.part) }; };
  return [root, move];
}

const DRAW = {
  net,
  title: (see, line) => { const b = mk('div', 'pic-title' + (line === 1 ? ' fresh' : '')); b.append(mk('b', '', see.big), mk('span', '', see.small || '')); return [b]; },
  layers(see, line) {
    const box = mk('div', 'pic-layers'), ol = mk('ul'), hot = latest(see.hot, line)?.layers || [], side = latest(see.side, line);
    for (let i = 7; i >= 1; i--) { const li = mk('li', hot.includes(i) ? 'hot' : ''); li.append(mk('b', '', i), mk('span', '', LAYER_NAMES[i - 1])); ol.append(li); }
    box.append(ol);
    if (side) { const p = mk('div', 'side'); p.append(mk('b', '', side.title), mk('span', '', side.text)); box.append(p); }
    return [box];
  },
  wrap(see, line) {
    const box = mk('div', 'pic-wrap'), row = mk('div', 'parcel'), parts = see.parts.filter(p => onScreen(p, line));
    const show = p => mk('span', (p.tone || '') + ((p.at || 1) === line ? ' fresh' : ''), p.text);
    row.append(...parts.filter(p => p.side === 'left').reverse().map(show), ...parts.filter(p => !p.side).map(show), ...parts.filter(p => p.side === 'right').map(show));
    box.append(row, mk('p', '', latest(see.names, line)?.text || ''));
    return [box];
  },
  points(see, line) {
    const box = mk('div', 'pic-points');
    if (see.title) box.append(mk('h3', '', see.title));
    for (const x of see.items.filter(x => !gone(x, line))) { const d = wait(mk('div'), x, line); d.append(mk('b', '', x.term), mk('span', '', x.text)); box.append(d); }
    return [box];
  },
  table(see, line) {
    const t = mk('table', 'pic-table'), row = (tag, cells) => { const r = mk('tr'); r.append(...cells.map(c => mk(tag, '', c))); return r; };
    if (see.title) t.append(mk('caption', '', see.title));
    if (see.head) { const h = mk('thead'); h.append(row('th', see.head)); t.append(h); }
    const b = mk('tbody');
    for (const x of see.rows.filter(x => !gone(x, line))) { const r = wait(row('td', x.cells), x, line); if (x.tone) r.classList.add(x.tone); b.append(r); }
    t.append(b);
    return [t];
  },
  bars(see, line) {
    const box = mk('div', 'pic-bars');
    for (const x of see.items.filter(x => !gone(x, line))) {
      const d = wait(mk('div'), x, line), rail = mk('div', 'rail'), fill = mk('i', x.tone || ''), head = mk('p');
      head.append(mk('span', '', x.label), mk('b', '', amount(x.value, see.unit)));
      fill.style.width = x.value / see.max * 100 + '%';
      rail.append(fill);
      if (see.limit) { const l = mk('u'); l.style.left = see.limit / see.max * 100 + '%'; rail.append(l); }
      d.append(head, rail); box.append(d);
    }
    const note = see.limit ? 'White line: ' + (see.limitText || 'what the link can carry') + ', ' + mbps(see.limit) : see.note;
    if (note) box.append(mk('p', 'foot', note));
    return [box];
  },
  split(see, line) {
    const box = mk('div', 'pic-split'), row = mk('div');
    for (const x of see.parts) { const d = wait(mk('div', x.tone || ''), x, line); d.append(mk('b', '', x.text), wait(mk('span', '', x.label), { at: x.labelAt }, line)); row.append(d); }
    box.append(row, mk('p', '', see.note || ''));
    return [box];
  }
};
// Draws one sentence. Returns a function that moves the moving parts, or null when nothing moves. What is new gets the class "fresh" and pops in.
export function drawPicture(stage, see, line) {
  const [el, move] = DRAW[see.type](see, line);
  stage.replaceChildren(el);
  return move || null;
}
