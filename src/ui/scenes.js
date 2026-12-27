// Animated lesson scenes. Each one stops when live() turns false. With reduced motion nothing slides, but the numbers and labels still change.
import { mk } from './dom.js';

export const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = ms => new Promise(r => setTimeout(r, ms));
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// One encoder, one switch, three displays. Returns handles to move things around.
function drawNet(stage, label, shared) {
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
  if (shared) top.append(svg('rect', { class: 'box', x: 418, y: 38, width: 62, height: 134, rx: 8 }), svg('text', { class: 'small', x: 449, y: 100, 'text-anchor': 'middle' }, 'Small'), svg('text', { class: 'small', x: 449, y: 120, 'text-anchor': 'middle' }, 'switch'));
  stage.append(root);
  const dot = (from, to, cls, ms = 700) => {
    if (STILL) return Promise.resolve();
    const c = svg('circle', { r: 9, class: cls });
    moving.append(c);
    return c.animate([{ transform: `translate(${from[0]}px,${from[1]}px)` }, { transform: `translate(${to[0]}px,${to[1]}px)` }], { duration: ms }).finished.then(() => c.remove(), () => {});
  };
  return {
    screen(i, state) { screens[i].setAttribute('class', 'screen ' + state); states[i].textContent = { play: 'Playing', frozen: 'Frozen' }[state] || 'Waiting'; },
    mark(i, state, text) { screens[i].setAttribute('class', 'screen ' + state); states[i].textContent = text; },
    timer(i, n) { timers[i].textContent = n; timers[i].classList.toggle('low', n === 'gone' || n < 150); },
    say(t) { call.textContent = t; },
    async video(to) { await dot(enc, [290, 155], 'video', 450); await Promise.all(to.map(i => dot(port(i), scr(i), 'video', 450))); },
    toScreen: (i, cls, ms) => dot(port(i), scr(i), cls, ms),
    toSwitch: (i, cls) => dot(scr(i), port(i), cls)
  };
}

// Two switches with one link between them, an encoder on the left and a display on the right.
function drawTrunk(stage, label) {
  const root = svg('svg', { viewBox: '0 0 660 220', class: 'net', role: 'img', 'aria-label': label });
  const moving = svg('g', {}), text = (x, y, t, cls = '') => svg('text', { class: cls, x, y, 'text-anchor': 'middle' }, t);
  const screen = svg('rect', { class: 'screen', x: 548, y: 72, width: 104, height: 58, rx: 5 }), state = text(600, 107, 'Waiting'), call = text(330, 190, '', 'call');
  root.append(svg('line', { class: 'wire', x1: 60, y1: 100, x2: 600, y2: 100 }), moving,
    svg('rect', { class: 'box', x: 8, y: 70, width: 100, height: 60, rx: 8 }), text(58, 107, 'Encoder'),
    svg('rect', { class: 'box', x: 160, y: 50, width: 110, height: 100, rx: 8 }), text(215, 107, 'Switch A'),
    svg('rect', { class: 'box', x: 390, y: 50, width: 110, height: 100, rx: 8 }), text(445, 107, 'Switch B'), screen, state, call);
  stage.append(root);
  const frame = (from, to, tagged) => new Promise(done => {
    const g = svg('g', {});
    g.append(svg('rect', { class: 'video', x: tagged ? -26 : -9, y: -10, width: tagged ? 52 : 18, height: 20, rx: 4 }));
    if (tagged) g.append(svg('text', { class: 'tag', x: 0, y: 6, 'text-anchor': 'middle' }, '20'));
    moving.append(g);
    if (STILL) { g.setAttribute('transform', 'translate(' + (from + to) / 2 + ' 100)'); setTimeout(() => { g.remove(); done(); }, 600); return; }
    const t0 = performance.now(), step = t => {
      const k = Math.min(1, (t - t0) / 700);
      g.setAttribute('transform', 'translate(' + (from + (to - from) * k) + ' 100)');
      if (k < 1) requestAnimationFrame(step); else { g.remove(); done(); }
    };
    requestAnimationFrame(step);
  });
  return { frame, say(t) { call.textContent = t; }, screen(cls, t) { screen.setAttribute('class', 'screen ' + cls); state.textContent = t; } };
}

export const SCENES = {
  async flood(stage, p, live) {
    const n = drawNet(stage, p.snooping ? 'The switch sends the stream only to the display that asked.' : 'The switch copies the stream to the display, the laptop and the touch panel.');
    n.mark(0, '', 'Display'); n.mark(1, '', 'Laptop'); n.mark(2, '', 'Panel');
    const to = p.snooping ? [0] : [0, 1, 2];
    await n.video(to); if (!live()) return;
    n.mark(0, 'play', 'Playing');
    if (!p.snooping) { n.mark(1, 'frozen', 'Slow'); n.mark(2, 'frozen', 'Slow'); }
    n.say(p.snooping ? 'Only where asked' : 'A copy for everyone');
    while (!STILL && live()) await n.video(to);
  },

  async leave(stage, p, live) {
    const n = drawNet(stage, p.shared
      ? (p.fast ? 'Two displays share a port. One leaves, the switch stops the stream at once, and the other goes dark.' : 'Two displays share a port. One leaves, the switch asks first, and the other keeps playing.')
      : (p.fast ? 'A display leaves a stream and the switch stops it at once.' : 'A display leaves a stream, but the switch keeps sending it for up to 120 seconds.'), p.shared);
    [0, 1, 2].forEach(i => n.screen(i, 'play'));
    await n.video([0, 1, 2]); if (!live()) return;
    n.say('Top display: leave'); n.mark(0, '', 'New source');
    await n.toSwitch(0, 'answer'); if (!live()) return;
    if (p.fast) {
      n.say('Old stream stopped at once'); n.mark(0, 'play', 'Playing');
      if (p.shared) n.mark(1, 'frozen', 'Dark');
    } else if (p.shared) {
      n.say('Is anyone still watching?');
      await Promise.all([n.toScreen(0, 'ask'), n.toScreen(1, 'ask')]); if (!live()) return;
      n.say('Second display: I am');
      await n.toSwitch(1, 'answer'); if (!live()) return;
      n.mark(0, 'play', 'Playing');
    } else {
      n.mark(0, 'frozen', 'Breaking');
      for (const s of [120, 90, 60, 30, 0]) {
        n.timer(0, s || 'gone'); n.say(s ? 'Old and new together' : 'Old stream stopped');
        if (s) await Promise.all([n.toScreen(0, 'ask', 500), n.video([0, 1, 2])]);
        if (!live()) return;
      }
      n.mark(0, 'play', 'Playing');
    }
    const rest = p.fast && p.shared ? [0, 2] : [0, 1, 2];
    while (!STILL && live()) await n.video(rest);
  },

  async trunk(stage, p, live) {
    const n = drawTrunk(stage, p.tagged ? 'A frame crosses the link with a tag for VLAN 20 and reaches the display.' : 'A tagged frame reaches switch B, which does not carry VLAN 20, and is thrown away.');
    do {
      n.say('');
      await n.frame(108, 160, false); if (!live()) return;
      n.say('Tagged: VLAN 20');
      await n.frame(270, 390, true); if (!live()) return;
      if (p.tagged) { await n.frame(500, 548, false); if (!live()) return; n.screen('play', 'Playing'); n.say('Tag removed at the port'); }
      else { n.screen('', 'No picture'); n.say('No VLAN 20 here: thrown away'); }
      await pause(1100);
    } while (!STILL && live());
  },

  async load(stage, p, live) {
    const box = mk('div', 'load'), bar = mk('div', 'bar'), note = mk('p', '');
    box.append(mk('p', '', p.label), bar, note);
    stage.append(box);
    const all = p.streams.reduce((a, b) => a + b, 0), scale = Math.max(all, p.speed);
    const limit = mk('b', 'limit'); limit.style.left = p.speed / scale * 100 + '%';
    let sum = 0;
    for (const s of p.streams) {
      const part = mk('i', '', s); bar.append(part);
      if (!STILL) await pause(80);
      sum += s; part.style.width = s / scale * 100 + '%';
      note.textContent = sum + ' of ' + p.speed + ' Mbps' + (sum > p.speed ? '. It does not fit, so packets are lost.' : '');
      if (sum > p.speed) bar.classList.add('over');
      await pause(1000); if (!live()) return;
    }
    bar.append(limit);
  },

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
