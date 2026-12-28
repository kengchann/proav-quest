// Carol and King, drawn in SVG. The mouth follows the loudness of the recording.
import { svg, STILL } from './scenes.js';

const PEOPLE = { Carol: ['#d99a6c', '#3a2219', '#62d6c0'], King: ['#efc39a', '#8a4a22', '#ffb547'] };
const HAIR = {
  Carol: ['M40 80Q38 28 85 28Q132 28 130 80L134 124Q120 132 112 118L58 118Q50 132 36 124Z', 'M49 74Q56 44 92 46Q112 48 121 74Q124 38 85 34Q46 38 49 74Z'],
  King: ['', 'M48 74Q44 34 80 32Q86 24 96 33Q126 36 122 74Q116 58 104 54Q80 62 60 54Q52 62 48 74Z']
};

// Returns the drawing, and a function that sets it: who talks, how far the mouth is open (0 to 1), and the time in seconds.
export function makeFace(name) {
  const [skin, hair, top] = PEOPLE[name], late = name === 'King' ? 1.3 : 0, lean = name === 'King' ? -4 : 4;
  const el = svg('svg', { viewBox: '0 0 170 170', class: 'face', 'aria-hidden': 'true' }), clip = svg('clipPath', { id: 'clip' + name }), body = svg('g', { 'clip-path': `url(#clip${name})` }), head = svg('g', {});
  clip.append(svg('circle', { cx: 85, cy: 85, r: 78 }));
  const eyes = [70, 100].map(cx => svg('ellipse', { cx, cy: 82, rx: 4.6, fill: '#221710' })), brows = [62, 92].map(() => svg('path', { stroke: hair, 'stroke-width': 3.4, fill: 'none', 'stroke-linecap': 'round' }));
  const smile = svg('path', { d: 'M73 102q12 9 24 0', stroke: '#5b1f1c', 'stroke-width': 3.4, fill: 'none', 'stroke-linecap': 'round' }), mouth = svg('ellipse', { cx: 85, cy: 104, fill: '#5b1f1c' });
  if (HAIR[name][0]) head.append(svg('path', { d: HAIR[name][0], fill: hair }));
  head.append(svg('rect', { x: 73, y: 108, width: 24, height: 26, rx: 10, fill: skin }), svg('ellipse', { cx: 85, cy: 82, rx: 35, ry: 40, fill: skin }), svg('path', { d: HAIR[name][1], fill: hair }), ...eyes, ...brows, smile, mouth);
  body.append(svg('path', { d: 'M25 175Q30 128 85 126Q140 128 145 175Z', fill: top }), head);
  el.append(clip, svg('circle', { class: 'ring', cx: 85, cy: 85, r: 80 }), body);
  const set = (talks, open, t) => {
    el.classList.toggle('on', talks);
    const bob = STILL ? 0 : talks ? Math.sin(t * 5) * 2.2 - open * 3 : Math.sin(t * 1.6) * 1.2, tilt = STILL ? 0 : talks ? Math.sin(t * 2.3) * 3 : lean;
    head.setAttribute('transform', `translate(0 ${bob.toFixed(2)}) rotate(${tilt.toFixed(2)} 85 120)`);
    for (const e of eyes) e.setAttribute('ry', !STILL && (t + late) % 3.4 < 0.13 ? 0.8 : 5.6);
    brows.forEach((b, i) => b.setAttribute('d', `M${i ? 92 : 62} ${(69 - open * 4).toFixed(1)}q8 -5 16 0`));
    const talking = open > 0.08;
    smile.style.display = talking ? 'none' : ''; mouth.style.display = talking ? '' : 'none';
    mouth.setAttribute('rx', (10 + open * 2).toFixed(1)); mouth.setAttribute('ry', (2 + open * 8).toFixed(1));
  };
  set(false, 0, 0);
  return { el, set };
}
