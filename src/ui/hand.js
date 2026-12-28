// The viewer's hand: when a lecture is paused, move the packets step by step or with a finger, and tap a device to see what it does.
import { $, mk } from './dom.js';
import { STILL } from './scenes.js';
import { aboutDevice, CARGO, stepsOf, stepText } from '../engine/hand.js';

let moving = null, steps = [], spotNow = { turn: 0, at: 0 }, tools = null, glide = 0, dropped = -1e9;

const put = (turn, at) => { spotNow = { turn, at }; moving.hand(turn, at); };
// Letting go of a label also makes a click on the stage. That click must not start the lecture again.
export const justDropped = () => performance.now() - dropped < 400;
// The step that is finished at this place: 0 is the start.
const stepAt = () => steps.findLastIndex(s => s.turn < spotNow.turn || (s.turn === spotNow.turn && s.at <= spotNow.at + 1e-6)) + 1;
function drawHop(text) {
  const n = stepAt(), between = spotNow.at % 1 > 1e-6;
  $('vhop').textContent = text || (between && steps[n] ? 'On the way. ' + stepText(moving.flows, steps[n]) : '') || (n ? 'Step ' + n + ' of ' + steps.length + '. ' + stepText(moving.flows, steps[n - 1]) : 'The start. Press ▶, or drag the label.');
  $('vhopback').disabled = !n && spotNow.at === 0; $('vhopon').disabled = n === steps.length;
}
function buttons(paused) {
  const has = !!moving;
  $('vgrab').hidden = !has || paused;
  for (const id of ['vhopback', 'vhop', 'vhopon']) $(id).hidden = !has || !paused;
}
function tidy() { cancelAnimationFrame(glide); document.querySelectorAll('#vstage .picked').forEach(e => e.classList.remove('picked')); }
export function handPlay(move) { tidy(); moving = move; buttons(false); }
export function handStop(move, sec) {
  tidy(); moving = move;
  if (move) { steps = stepsOf(move.hops); spotNow = move.spot(sec); move.hand(spotNow.turn, spotNow.at); drawHop('Use ◀ and ▶, or drag the label.'); }
  buttons(true);
}
export function handQuiz() { tidy(); moving = null; buttons(true); }

function hop(by) {
  cancelAnimationFrame(glide); tools.back();
  const n = stepAt();
  if (by < 0) {   // back to the last device, or one step more when it is already there
    const here = n && Math.abs(steps[n - 1].at - spotNow.at) < 1e-6 && steps[n - 1].turn === spotNow.turn, to = here ? n - 1 : n;
    const s = steps[to - 1];
    put(s ? s.turn : 0, s ? s.at : 0); return drawHop();
  }
  const s = steps[n]; if (!s) return;
  const from = s.turn === spotNow.turn ? spotNow.at : 0, t0 = performance.now();
  if (STILL) { put(s.turn, s.at); return drawHop(); }
  const go = now => {
    const k = Math.min(1, Math.max(0, now - t0) / 650), ease = k * k * (3 - 2 * k);
    put(s.turn, k === 1 ? s.at : from + (s.at - from) * ease);
    if (k < 1) glide = requestAnimationFrame(go); else drawHop();
  };
  $('vhop').textContent = stepText(moving.flows, s);
  go(t0);
}
function tell(name, text) {
  $('vsay').className = 'vsay info';
  $('vsay').replaceChildren(mk('b', '', name + '. '), text);
  $('vsay').setAttribute('aria-label', name + '. ' + text);
}
function tapDevice(g) {
  if (tools.isPlaying()) tools.pause();
  document.querySelectorAll('#vstage .picked').forEach(e => e.classList.remove('picked'));
  g.classList.add('picked');
  tell(g.dataset.name, aboutDevice(g.dataset.kind, g.dataset.name));
}
// Where on its way is the label closest to the finger?
function nearest(f, p) {
  let best = 0, far = Infinity;
  f.legs.forEach((_, i) => {
    const a = f.pts[i], b = f.pts[i + 1], len = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, k = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len));
    const d = Math.hypot(a.x + (b.x - a.x) * k - p.x, a.y + (b.y - a.y) * k - p.y);
    if (d < far - 0.01) { far = d; best = i + k; }
  });
  return best;
}
export function startHand(player) {
  tools = player;
  const stage = $('vstage');
  $('vgrab').addEventListener('click', () => { tools.pause(); $('vhopon').focus({ preventScroll: true }); });
  $('vhopback').addEventListener('click', () => hop(-1));
  $('vhopon').addEventListener('click', () => hop(1));
  stage.addEventListener('click', ev => { const g = ev.target.closest('.device'); if (g) tapDevice(g); });
  stage.addEventListener('keydown', ev => { const g = ev.target.closest('.device'); if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); ev.stopPropagation(); tapDevice(g); } });
  let held = null, moved = false;
  stage.addEventListener('pointerdown', ev => {
    const g = ev.target.closest('.flow');
    if (!g || !moving) return;
    if (tools.isPlaying()) tools.pause();
    cancelAnimationFrame(glide);
    held = moving.flows.find(f => f.g === g); moved = false;
    held.x = ev.clientX; held.y = ev.clientY;
    stage.setPointerCapture(ev.pointerId); ev.preventDefault();
  });
  stage.addEventListener('pointermove', ev => {
    if (!held || (!moved && Math.hypot(ev.clientX - held.x, ev.clientY - held.y) < 5)) return;
    moved = true;
    put(held.turn, nearest(held, new DOMPoint(ev.clientX, ev.clientY).matrixTransform(moving.root.getScreenCTM().inverse())));
    drawHop();
  });
  const drop = () => { if (held) dropped = performance.now(); if (held && !moved) { const what = CARGO.find(([re]) => re.test(held.text)); tell('"' + held.text + '"', what ? what[1] : 'A message on its way from ' + held.names[0] + ' to ' + held.names.at(-1) + '.'); } held = null; };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', () => { if (held) dropped = performance.now(); held = null; });
}
