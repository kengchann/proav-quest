// Lectures: length, timing, content rules, order of the course, and XP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { lectureProblems } from '../scripts/validate.mjs';
import { cuesOf, cueAt, lectureTime, sayTime, onScreen, timeText } from '../src/engine/lecture.js';

const IDS = data.missions.map(m => m.id), all = data.lectures;
const bad = change => { const l = structuredClone(all.find(l => l.id === 1)); delete l.voice; change(l); return lectureProblems(l, IDS).join('; '); };

test('the course starts at zero: what travels, what a network is, then the OSI model, then layer by layer', () => {
  assert.deepEqual(all.map(l => l.number), all.map((l, i) => i + 1));
  [/How data travels/, /Bits, frames and packets/, /What is a network/, /OSI model/].forEach((t, i) => assert.match(all[i].title, t));
  // Nobody hears about layers before the lecture that explains them, except that it comes next.
  for (const l of all.slice(0, 3)) assert.doesNotMatch(JSON.stringify([l.scenes, l.terms, l.questions]).replace('into layers', ''), /\blayers?\b/i, l.title);
  const at = re => all.findIndex(l => re.test(l.title));
  const order = [/OSI/, /Layer 1/, /Layer 2/, /Layer 3/, /Layer 4/, /VLANs:/, /STP/, /LAG/, /Routing between/, /QoS/, /AV over IP/, /multicast/, /IGMP/].map(at);
  assert.deepEqual(order, order.toSorted((a, b) => a - b));
  assert.ok(!order.includes(-1));
});
test('every lecture takes 1 to 5 minutes, also at the slowest and fastest speed', () => {
  for (const l of all) for (const rate of [0.75, 1, 1.25, 1.5]) {
    const min = lectureTime(l) / rate / 60;
    assert.ok(min <= 5 && (rate > 1 || min >= 1), l.title + ' at ' + rate + ': ' + min.toFixed(2));
  }
});
test('the term that a lecture explains is really said or shown in it', () => {
  for (const l of all) {
    const words = JSON.stringify(l.scenes).toLowerCase();
    for (const [term] of l.terms) {
      const keys = term.toLowerCase().replace(/^layers? [\d to]+, /, '').split(/, | and | /).filter(w => w.length > 2);
      assert.ok(keys.every(k => words.includes(k.replace(/s$/, ''))), l.title + ' never mentions "' + term + '"');
    }
  }
});
test('every mission points at one or more lectures, and at IGMP for the IGMP missions', () => {
  for (const id of IDS) assert.ok(all.some(l => l.before.includes(id)), 'no lecture for mission ' + id);
  for (const id of [301, 302, 303, 304]) assert.ok(all.find(l => /^IGMP/.test(l.title)).before.includes(id));
});
test('ids of published lectures never change, because saved progress uses them', () => {
  const title = id => all.find(l => l.id === id).title;
  assert.match([1, 2, 3, 4, 10, 11, 13, 14, 27].map(title).join('|'), /^What is.*\|The OSI.*\|Bits, frames.*\|Layer 1.*\|VLANs.*\|AV over IP.*\|IGMP.*\|Troubleshooting.*\|How data travels$/);
  assert.equal(new Set(all.map(l => l.id)).size, all.length);
});
test('the parts are not mixed: all networking comes before ProAV', () => {
  const parts = all.map(l => Number(l.part.match(/^Part (\d)/)[1]));
  assert.deepEqual(parts, parts.toSorted((a, b) => a - b));
});
test('sentences follow each other without gaps, and any second finds its sentence', () => {
  for (const l of all) {
    const cues = cuesOf(l);
    cues.forEach((c, i) => {
      if (i) assert.ok(Math.abs(c.start - cues[i - 1].start - cues[i - 1].secs) < 1e-9);
      assert.equal(cueAt(cues, c.start), i);
      assert.equal(cueAt(cues, c.start + c.secs / 2), i);
    });
    assert.equal(cueAt(cues, 1e6), cues.length - 1);
    assert.equal(cueAt(cues, -1), 0);
  }
});
test('small timing helpers', () => {
  assert.equal(sayTime('Hi.'), 2);
  assert.ok(sayTime('one two three four five six seven eight nine ten') === 4.6);
  assert.deepEqual([timeText(0), timeText(65.9), timeText(300)], ['0:00', '1:05', '5:00']);
  assert.deepEqual([onScreen({}, 1), onScreen({ at: 2 }, 1), onScreen({ at: 2 }, 3), onScreen({ at: 1, to: 2 }, 3)], [true, false, true, false]);
});
test('mistakes in a lecture stop the build', () => {
  assert.equal(bad(() => {}), '');
  assert.match(bad(l => { l.scenes = l.scenes.slice(0, 1); }), /1 to 5 minutes/);
  assert.match(bad(l => { l.scenes[0].say = Array(200).fill('one two three four five six'); }), /1 to 5 minutes/);
  assert.match(bad(l => { l.scenes[0].see.type = 'film'; }), /unknown picture/);
  assert.match(bad(l => { l.scenes[1].see.nodes[0].at = 9; }), /does not exist/);
  assert.match(bad(l => { l.scenes[2].see.flows[0].path = ['a', 'zz']; }), /flow uses a device/);
  assert.match(bad(l => { l.scenes[2].see.links[0].b = 'zz'; }), /link uses a device/);
  assert.match(bad(l => { l.scenes[2].see.links[0].bend = 9; }), /does not know "bend"/);
  assert.match(bad(l => { l.questions.pop(); }), /3 questions/);
  assert.match(bad(l => { l.questions[0].answer = 7; }), /3 questions/);
  assert.match(bad(l => { l.before = [999]; }), /999/);
});
test('homemade words do not come back: the missions use the proper terms', () => {
  assert.doesNotMatch(JSON.stringify([data.missions, data.lessons, all]), /roll call|keep that note/i);
});

const KEY = 'proav-quest-v1', store = new Map();
globalThis.DATA = data;
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
let n = 0;
const load = saved => { if (saved) store.set(KEY, JSON.stringify(saved)); return import('../src/ui/game.js?lectures=' + ++n); };

test('a new player starts at the lectures; a lecture pays once and counts for the streak', async () => {
  store.clear();
  let g = await load();
  assert.equal(g.S.page, 'learn');
  assert.deepEqual([g.finishLecture(1), g.finishLecture(1), g.S.xp, g.streak()], [true, false, g.LECTURE_XP, 1]);
  g = await load();
  assert.deepEqual([g.S.watched[1], g.S.xp], [true, g.LECTURE_XP]);
});
test('a save from before the lectures keeps its missions and XP', async () => {
  const g = await load({ xp: 570, cur: 304, done: { 301: true, 302: true, 303: true }, seen: { 304: true }, days: [], labs: {} });
  assert.deepEqual([g.S.xp, g.S.cur, g.S.done[303], g.S.watched], [570, 304, true, {}]);
});
test('damaged lecture data is dropped', async () => {
  const g = await load({ page: 'x', rate: 99, place: { 1: 'a', 2: -4, 3: 12 }, watched: [] });
  assert.deepEqual([g.S.page, g.S.rate, g.S.place, g.S.watched], ['learn', 1, { 3: 12 }, {}]);
});
