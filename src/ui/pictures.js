// The pictures of a lecture. What is on screen depends only on the scene, the sentence and the seconds into it, so jumping around always works.
import { mk } from './dom.js';
import { onScreen } from '../engine/lecture.js';
import { svg, STILL } from './scenes.js';

const LAYER_NAMES = ['Physical', 'Data Link', 'Network', 'Transport', 'Session', 'Presentation', 'Application'];
const latest = (list, line) => (list || []).findLast(x => (x.at || 1) <= line);
const amount = (v, unit) => (unit ? v + ' ' + unit : mbps(v));
const mbps = v => (v >= 1000 ? v / 1000 + ' Gbps' : v + ' Mbps');
// Things that come later keep their place, so nothing jumps when they appear.
const wait = (el, x, line) => { if ((x.at || 1) > line) el.classList.add('later'); return el; };
const gone = (x, line) => line > (x.to ?? Infinity);

// Simple line drawings, each about 76 by 52 around the middle.
const ICONS = {
  laptop: 'M-26-24H26V12H-26ZM-38 20H38L32 26H-32Z', phone: 'M-14-28H14V28H-14ZM-4 21H4', server: 'M-26-28H26V28H-26ZM-26-9H26M-26 10H26M-16-18H-8M-16 1H-8M-16 19H-8',
  switch: 'M-42-18H42V18H-42ZM-32 2H-22V10H-32ZM-14 2H-4V10H-14ZM4 2H14V10H4ZM22 2H32V10H22ZM-32-9H-14', router: 'M0-28A28 28 0 1 0 0 28A28 28 0 1 0 0-28M-16 0H16M9-7L16 0L9 7M0-16V-6M0 6V16',
  ap: 'M-26 8H26V24H-26ZM-10-2A14 14 0 0 1 10-2M-19-11A27 27 0 0 1 19-11M-28-20A40 40 0 0 1 28-20', cloud: 'M-26 20A15 15 0 0 1-28-9A20 20 0 0 1 8-19A17 17 0 0 1 32-3A12 12 0 0 1 28 20Z',
  encoder: 'M-36-20H36V20H-36ZM-24-9L-8 0L-24 9ZM4 0H24M17-7L24 0L17 7', decoder: 'M-36-20H36V20H-36ZM-26 0H-6M-13-7L-6 0L-13 7M8-9H26V9H8Z',
  display: 'M-38-27H38V17H-38ZM-14 27H14M0 17V27', camera: 'M-34-18H14V18H-34ZM14-6L34-16V16L14 6',
  speaker: 'M-18-28H18V28H-18ZM0-20A5 5 0 1 0 0-10A5 5 0 1 0 0-20M0-2A11 11 0 1 0 0 20A11 11 0 1 0 0-2', mixer: 'M-36-24H36V24H-36ZM-20-16V16M0-16V16M20-16V16M-26-6H-14M-6 8H6M14-2H26', clock: 'M0-28A28 28 0 1 0 0 28A28 28 0 1 0 0-28M0-18V0L12 8'
};

function net(see, line) {
  const root = svg('svg', { viewBox: '0 0 800 440', class: 'pic-net', role: 'img', 'aria-label': 'Drawing: ' + see.nodes.map(n => n.label).join(', ') });
  const spot = Object.fromEntries(see.nodes.map(n => [n.id, n]));
  for (const k of (see.links || []).filter(k => onScreen(k, line))) root.append(svg('line', { class: 'cable' + (k.radio ? ' radio' : '') + (k.off ? ' off' : ''), x1: spot[k.a].x, y1: spot[k.a].y + (k.shift || 0), x2: spot[k.b].x, y2: spot[k.b].y + (k.shift || 0) }));
  for (const n of see.nodes.filter(n => onScreen(n, line))) {
    const g = svg('g', { transform: `translate(${n.x} ${n.y})` });
    g.append(svg('rect', { class: 'plate', x: -48, y: -36, width: 96, height: 72, rx: 10 }), svg('path', { class: 'icon', d: ICONS[n.kind] }), svg('text', { y: 62, 'text-anchor': 'middle' }, n.label));
    if (n.sub) g.append(svg('text', { class: 'sub', y: 88, 'text-anchor': 'middle' }, n.sub));
    root.append(g);
  }
  for (const t of (see.notes || []).filter(t => onScreen(t, line))) root.append(svg('text', { class: 'mark ' + (t.tone || ''), x: t.x, y: t.y, 'text-anchor': 'middle' }, t.text));

  // Moving labels. They travel together, unless "then" says that one waits for the one before.
  let turn = 0;
  const flows = (see.flows || []).filter(f => (f.at || 1) <= line && line <= (f.to ?? f.at ?? 1)).map(f => {
    if (f.then) turn++;
    const g = svg('g', { class: 'flow ' + (f.tone || '') }), w = f.text.length * 12.5 + 22, pts = f.path.map(id => ({ x: spot[id].x, y: spot[id].y + (f.shift || 0) }));
    g.append(svg('rect', { x: -w / 2, y: -18, width: w, height: 36, rx: 18 }), svg('text', { y: 8, 'text-anchor': 'middle' }, f.text));
    root.append(g);
    const legs = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
    return { g, pts, legs, long: legs.reduce((a, b) => a + b, 0), turn };
  });
  const turns = turn + 1, place = (f, part) => {
    let left = part * f.long, i = 0;
    while (i < f.legs.length - 1 && left > f.legs[i]) left -= f.legs[i++];
    const k = left / f.legs[i], a = f.pts[i], b = f.pts[i + 1];
    f.g.setAttribute('transform', `translate(${a.x + (b.x - a.x) * k} ${a.y + (b.y - a.y) * k})`);
  };
  const move = sec => {
    const trip = sec / 1.7, now = Math.floor(trip) % turns, part = trip % 1;
    for (const f of flows) {
      f.g.style.display = f.turn === now ? '' : 'none';
      place(f, STILL ? 0.75 : Math.min(1, part * 1.15));
    }
  };
  return [root, flows.length ? move : null];
}

const DRAW = {
  net,
  title: see => { const b = mk('div', 'pic-title'); b.append(mk('b', '', see.big), mk('span', '', see.small || '')); return [b]; },
  layers(see, line) {
    const box = mk('div', 'pic-layers'), ol = mk('ul'), hot = latest(see.hot, line)?.layers || [], side = latest(see.side, line);
    for (let i = 7; i >= 1; i--) { const li = mk('li', hot.includes(i) ? 'hot' : ''); li.append(mk('b', '', i), mk('span', '', LAYER_NAMES[i - 1])); ol.append(li); }
    box.append(ol);
    if (side) { const p = mk('div', 'side'); p.append(mk('b', '', side.title), mk('span', '', side.text)); box.append(p); }
    return [box];
  },
  wrap(see, line) {
    const box = mk('div', 'pic-wrap'), row = mk('div', 'parcel'), parts = see.parts.filter(p => onScreen(p, line));
    const show = p => mk('span', p.tone || '', p.text);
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
// Draws one sentence. Returns a function that moves the moving parts, or null when nothing moves.
export function drawPicture(stage, see, line) {
  const [el, move] = DRAW[see.type](see, line);
  stage.replaceChildren(el);
  return move || null;
}
