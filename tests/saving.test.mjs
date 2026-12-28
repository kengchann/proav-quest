// Progress: what is stored, what survives a refresh, and what happens when the stored data is damaged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { promptOf } from '../src/engine/cli.js';

const KEY = 'proav-quest-v1', FIX = ['enable', 'configure', 'set igmp querier', 'exit', 'vlan database', 'set igmp querier 20', 'exit'];
const ON_302 = { cur: 302, seen: { 302: true } };   // most of these tests play mission 302
const store = new Map();
let full = false;
globalThis.DATA = data;
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('full'); store.set(k, String(v)); } };

// Loading the module again is what a refresh does.
let n = 0;
const refresh = () => import('../src/ui/game.js?load=' + ++n);
const fresh = saved => { store.clear(); full = false; store.set(KEY, typeof saved === 'string' ? saved : JSON.stringify(saved ?? ON_302)); return refresh(); };
const type = (g, lines) => lines.map(l => g.run(l)).at(-1);

test('a refresh in the middle of a mission keeps the switch, the clock and the answers', async () => {
  let g = await fresh();
  type(g, ['submit 600', ...FIX, 'wait 7m']);
  const before = structuredClone(g.lab());
  g = await refresh();
  assert.deepEqual(g.lab(), before);
  assert.deepEqual(g.goalStates(), [true, true, false]);
  assert.equal(g.heldMinutes(), 7);
  assert.equal(type(g, ['wait 23m']).won, 80);
});
test('every state a player can reach survives a refresh', async () => {
  for (const lines of [['wait 10m'], [...FIX, 'wait 1h'], ['enable', 'configure', 'interface 0/1-0/4', 'shutdown'], ['enable', 'vlan database', 'vlan 30', 'set igmp 30', 'no set igmp 20'],
    ['enable', 'configure', 'interface 0/9', 'vlan participation include 20', 'vlan tagging 20', 'vlan pvid 20'], ['move DEC-1 0/9', 'wait 11m', 'move DEC-1 0/5']]) {
    let g = await fresh();
    type(g, lines);
    const before = structuredClone(g.lab());
    g = await refresh();
    assert.deepEqual(g.lab(), before, lines.join(', '));
  }
});
test('XP is given once, and survives a refresh', async () => {
  let g = await fresh();
  assert.equal(type(g, ['submit 600', ...FIX, 'wait 30m']).won, 80);
  assert.deepEqual([g.S.xp, g.streak()], [80, 1]);
  g = await refresh();
  assert.equal(g.S.xp, 80);
  g.resetMission();
  assert.equal(type(g, ['submit 600', ...FIX, 'wait 30m']).won, 0);
  assert.equal(g.S.xp, 80);
});
test('the mission is not won without the answer, or with a wrong one', async () => {
  const g = await fresh();
  assert.equal(type(g, [...FIX, 'wait 30m']).won, 0);
  assert.match(type(g, ['submit 260']).err, /Not that/);
  assert.equal(type(g, ['submit 600']).won, 80);
});
test('the quiz pays once', async () => {
  const g = await fresh();
  assert.deepEqual([g.passQuiz(302), g.passQuiz(302), g.S.xp], [true, false, 10]);
});
test('hints come one at a time, three in all', async () => {
  const g = await fresh();
  assert.deepEqual([1, 2, 3, 4].map(() => (g.nextHint() || 'none').slice(0, 6)), ['Hint 1', 'Hint 2', 'Hint 3', 'none']);
});
test('reset puts the mission back and keeps XP', async () => {
  const g = await fresh(), start = structuredClone(g.lab());
  g.passQuiz(302); type(g, ['submit 600', ...FIX, 'wait 5m']);
  g.resetMission();
  assert.deepEqual([g.lab(), g.goalStates(), g.S.xp], [start, [false, false, false], 10]);
});
test('ranks follow XP', async () => {
  const g = await fresh(), name = xp => { g.S.xp = xp; return g.rank().name; };
  assert.deepEqual([0, 149, 150, 400, 99999].map(name), ['Cable Runner', 'Cable Runner', 'Patch Tech', 'Stream Tech', 'AV Architect']);
  assert.equal(g.rank().part, 1);
});
test('a changed mission starts again instead of using old state', async () => {
  let g = await fresh();
  type(g, ['submit 600', 'wait 5m']);
  const saved = JSON.parse(store.get(KEY)); saved.labs[302].rev = 0;
  g = await fresh(saved);
  assert.deepEqual([g.lab().now, g.goalStates()[0]], [0, false]);
});
test('only our own storage key is ever written', async () => {
  const g = await fresh();
  store.set('port-nimbus-v1', 'untouched');
  type(g, ['submit 600', ...FIX, 'wait 30m']); g.resetMission();
  assert.deepEqual([...store.keys()].sort(), ['port-nimbus-v1', KEY]);
  assert.equal(store.get('port-nimbus-v1'), 'untouched');
});
test('full storage does not stop the game, and is noticed', async () => {
  const g = await fresh(); full = true;
  assert.equal(type(g, ['submit 600', ...FIX, 'wait 30m']).won, 80);
  assert.equal(g.saveWorks, false);
  full = false;
});
test('damaged progress never breaks the game', async () => {
  const good = await fresh(); type(good, ['wait 5m', 'submit 600']);
  const saved = JSON.parse(store.get(KEY));
  const spoil = fn => { const s = structuredClone(saved); fn(s, s.labs[302]); return s; };
  const bad = {
    'not JSON': '{oops', 'null': 'null', 'a list': '[]', 'a number': '7', 'wrong types': { xp: 'lots', done: [], hist: {}, labs: 4, cur: '302', sound: 'yes' },
    'negative XP': spoil(s => { s.xp = -5; }), 'an unknown mission': spoil(s => { s.cur = 999; }), 'numbers as history': spoil(s => { s.hist = [1, 2]; }),
    'a hint count that is text': spoil(s => { s.hint[302] = 'many'; }), 'a huge hint count': spoil(s => { s.hint[302] = 1e9; }), 'an answer list that is a number': spoil(s => { s.answers[302] = 5; }),
    'an empty lab': spoil(s => { s.labs[302] = { rev: 1 }; }), 'no switch': spoil((s, l) => { l.switches = {}; }), 'an unknown console switch': spoil((s, l) => { l.console.sw = 'X'; }),
    'an unknown mode': spoil((s, l) => { l.console.mode = 'boss'; }), 'no console': spoil((s, l) => { delete l.console; }), 'missing ports': spoil((s, l) => { delete l.switches['FOH-SW1'].ports['0/9']; }),
    'time as text': spoil((s, l) => { l.now = 'soon'; }), 'no devices': spoil((s, l) => { l.endpoints = []; }), 'no clock': spoil((s, l) => { delete l.startClock; }),
    'a port that does not exist': spoil((s, l) => { l.console.mode = 'if'; l.console.ports = ['9/9']; }), 'a zero query interval': spoil((s, l) => { Object.assign(l.switches['FOH-SW1'].igmp.querier, { global: true, vlans: [20], interval: -1 }); })
  };
  for (const [name, text] of Object.entries(bad)) {
    const g = await fresh(text);
    try {
      g.S.seen[302] = true; g.chooseMission(302);
      assert.match(promptOf(g.lab()), /^\(FOH-SW1\) (>|#|\()/, 'prompt');
      assert.ok(g.S.xp >= 0 && Number.isInteger(g.S.hint[302] || 0) && (g.S.hint[302] || 0) <= 3, 'numbers');
      g.nextHint(); g.rank(); g.streak(); g.resetMission();
      assert.equal(type(g, ['submit 600', ...FIX, 'wait 30m']).won, 80);
    } catch (e) { assert.fail('with ' + name + ': ' + e.message); }
  }
});
test('missions open in order in each chapter, and a new player starts at the first', async () => {
  const g = await fresh({}), open = () => g.missionList().filter(m => m.open).map(m => m.id);
  assert.deepEqual([g.mission().id, open(), g.chooseMission(102), g.chooseMission(999)], [101, [101], false, false]);
  assert.deepEqual(g.chapterList().map(c => [c.number, c.done, c.all, c.here]), [[1, 0, 5, true], [2, 0, 5, false], [3, 0, 6, false], [4, 0, 6, false], [5, 0, 6, false], [6, 0, 6, false], [7, 0, 6, false], [8, 0, 6, false], [9, 0, 6, false], [10, 0, 6, false]]);
  assert.deepEqual(['rack-room', 'zones', 'stream-hall'].map(g.chapterStart), [101, 201, 301]);
  assert.equal(g.chooseMission(301), true);
  assert.equal(type(g, ['enable', 'vlan database', 'set igmp 20']).won, 60);
  assert.deepEqual([open(), g.nextMission().id, g.chooseMission(302), g.mission().id], [[301, 302], 302, true, 302]);
  assert.deepEqual([g.chapterStart('stream-hall'), g.chapterList()[2].done], [302, 1]);
});
test('after the last mission of a chapter comes the next chapter', async () => {
  for (const [id, next] of [[105, 201], [205, 301], [306, 401], [406, 501], [506, 601], [606, 701], [706, 801], [806, 901], [906, 1001], [1006, undefined]]) assert.equal((await fresh({ cur: id, seen: { [id]: true } })).nextMission()?.id, next);
});
test('a camera that lost its power is still off after a refresh', async () => {
  let g = await fresh({ cur: 104, seen: { 104: true } });
  assert.deepEqual(type(g, ['wait 30m']).events.map(e => e.to), ['off']);
  g = await refresh();
  assert.deepEqual([g.lab().now, type(g, ['enable', 'show poe port info 0/4']).out.includes('Overload')], [1800, true]);
});
test('somebody who played 302 before 301 existed keeps it open, and their old lab still works', async () => {
  let g = await fresh();
  type(g, ['submit 600', ...FIX, 'wait 5m']);
  const saved = JSON.parse(store.get(KEY)); delete saved.labs[302].change;
  g = await fresh(saved);
  assert.deepEqual([g.mission().id, g.lab().now, g.goalStates()], [302, 300, [true, true, false]]);
  assert.equal(type(g, ['wait 25m']).won, 80);
  assert.equal(g.chooseMission(303), true);
});
test('a saved mission that is still locked is not opened', async () => assert.equal((await fresh({ cur: 305 })).mission().id, 101));
test('switching missions keeps the state of each', async () => {
  const g = await fresh();
  type(g, ['wait 7m']); g.chooseMission(301); type(g, ['enable']); g.chooseMission(302);
  assert.equal(g.lab().now, 420);
});
