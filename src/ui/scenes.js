// Animated lesson scenes. Each one stops when live() turns false. With reduced motion nothing slides, but the numbers and labels still change.
import { mk } from './dom.js';

const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = ms => new Promise(r => setTimeout(r, ms));
const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// One encoder, one switch, three displays. Returns handles to move things around.
function drawNet(stage, label) {
  const root = svg('svg', { viewBox: '0 0 660 310', class: 'net', role: 'img', 'aria-label': label });
  const ys = [55, 155, 255], enc = [75, 155], port = i => [390, ys[i]], scr = i => [540, ys[i]];
  const wires = svg('g', {}), moving = svg('g', {}), top = svg('g', {});
  root.append(wires, moving, top);
  wires.append(svg('line', { class: 'wire', x1: 75, y1: 155, x2: 290, y2: 155 }));
  ys.forEach(y => wires.append(svg('line', { class: 'wire', x1: 370, y1: y, x2: 540, y2: y })));
  top.append(svg('rect', { class: 'box', x: 20, y: 122, width: 108, height: 66, rx: 8 }), svg('text', { x: 74, y: 161, 'text-anchor': 'middle' }, 'Encoder'));
  top.append(svg('rect', { class: 'box', x: 270, y: 20, width: 118, height: 270, rx: 8 }), svg('text', { x: 329, y: 48, 'text-anchor': 'middle' }, 'Switch'));
  const screens = ys.map(y => svg('rect', { class: 'screen', x: 520, y: y - 32, width: 104, height: 58, rx: 5 }));
  const states = ys.map(y => svg('text', { x: 572, y: y + 3, 'text-anchor': 'middle' }));
  const timers = ys.map(y => svg('text', { class: 'timer', x: 378, y: y + 27, 'text-anchor': 'end' }));
  const call = svg('text', { class: 'call', x: 260, y: 268, 'text-anchor': 'end' });
  top.append(...screens, ...states, ...timers, call);
  stage.append(root);
  const dot = (from, to, cls, ms = 700) => {
    if (STILL) return Promise.resolve();
    const c = svg('circle', { r: 9, class: cls });
    moving.append(c);
    return c.animate([{ transform: `translate(${from[0]}px,${from[1]}px)` }, { transform: `translate(${to[0]}px,${to[1]}px)` }], { duration: ms }).finished.then(() => c.remove(), () => {});
  };
  return {
    screen(i, state) { screens[i].setAttribute('class', 'screen ' + state); states[i].textContent = { play: 'Playing', frozen: 'Frozen' }[state] || 'Waiting'; },
    timer(i, n) { timers[i].textContent = n; timers[i].classList.toggle('low', n === 'gone' || n < 150); },
    say(t) { call.textContent = t; },
    async video(to) { await dot(enc, [290, 155], 'video', 450); await Promise.all(to.map(i => dot(port(i), scr(i), 'video', 450))); },
    toScreen: (i, cls) => dot(port(i), scr(i), cls),
    toSwitch: (i, cls) => dot(scr(i), port(i), cls)
  };
}

export const SCENES = {
  async term(stage, p, live) {
    const box = mk('div', 'tm');
    stage.append(box);
    for (const [kind, text] of p.lines) {
      const row = mk('div', kind === '$' ? '' : 'o');
      box.append(row);
      if (kind !== '$') { row.textContent = text; await pause(600); if (!live()) return; continue; }
      const typed = mk('span');
      row.append(mk('span', 'pr', p.prompt + ' '), typed);
      if (STILL) typed.textContent = text;
      else for (const ch of text) { typed.textContent += ch; await pause(35); if (!live()) return; }
      await pause(350);
      if (!live()) return;
    }
  },

  async join(stage, p, live) {
    const n = drawNet(stage, 'Two displays ask the switch for a stream. The switch sends the video only to them.');
    [0, 1, 2].forEach(i => n.screen(i, ''));
    const on = [];
    for (const i of [0, 2]) {
      await pause(500); if (!live()) return;
      n.say('Display asks: join');
      await n.toSwitch(i, 'answer'); if (!live()) return;
      n.timer(i, 'asked'); on.push(i);
      await n.video(on); if (!live()) return;
      n.screen(i, 'play');
    }
    n.say('Only where asked');
    while (!STILL && live()) await n.video(on);
  },

  async querier(stage, p, live) {
    const n = drawNet(stage, p.present ? 'The switch asks who is watching. Each display answers and its timer goes back to 600.' : 'The timers fall to zero, the switch stops sending, and every display freezes.');
    const all = [0, 1, 2], set = t => all.forEach(i => n.timer(i, t));
    all.forEach(i => n.screen(i, 'play'));
    set(600);
    if (!p.present) {
      for (let t = 600; t >= 0; t -= 60) {
        set(t); n.say(t ? 'Seconds left' : '');
        await (t && !STILL ? n.video(all) : pause(300));
        if (!live()) return;
      }
      set('gone'); n.say('Nobody asked again');
      all.forEach(i => n.screen(i, 'frozen'));
      return;
    }
    do {
      n.say('');
      for (const t of [600, 580, 560, 540]) { set(t); await n.video(all); if (!live()) return; }
      n.say('Still watching?');
      await Promise.all(all.map(i => n.toScreen(i, 'ask'))); if (!live()) return;
      await Promise.all(all.map(i => n.toSwitch(i, 'answer'))); if (!live()) return;
      set(600); n.say('Timers full again');
      await pause(900);
    } while (!STILL && live());
  }
};
