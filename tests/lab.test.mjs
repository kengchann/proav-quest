// The lab: healthy networks, random tickets, the check, and what is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { runLine } from '../src/engine/cli.js';
import { missionProblems, siteProblems } from '../scripts/validate.mjs';
import { healthy, makeTicket, checkUp, repairOf, stillThere, symptoms, reportOf, faultHint, faultName, mapLinks, FAULT_KINDS, HINTS_EACH, LEVELS } from '../src/engine/tickets.js';

const { sites } = data, site = id => sites.find(s => s.id === id), lectures = data.lectures.map(l => l.id);
const type = (lab, lines) => { for (const l of lines) { const r = runLine(lab, l, {}); assert.equal(r.err, '', l + ': ' + r.err); lab = r.lab; } return lab; };
const saveAll = lab => type(lab, Object.keys(lab.switches).flatMap(n => ['connect ' + n, 'enable', 'write memory']));
const loose = (lab, lines) => { for (const l of lines) lab = runLine(lab, l, {}).lab; return lab; };

for (const s of sites) {
  test(s.id + ': healthy, and every command works', () => {
    assert.deepEqual(checkUp(s, healthy(s)), { ok: true, step: 'done', lines: ['Everything works, now and in ten minutes, and it is saved.'] });
    let lab = healthy(s);
    for (const c of s.commands) { const r = runLine(lab, c, {}); assert.ok(!r.err || /not a stack/.test(r.err), c + ': ' + r.err); lab = r.lab; }
  });
  for (const level of [1, 2, 3]) test(s.id + ', ' + LEVELS[level].title + ': each ticket has a visible fault, and its repair works in any order', () => {
    for (let n = 1000; n < 1012; n++) {
      const t = makeTicket(s, level, n), about = n + ': ' + t.faults.map(faultName).join(', ');
      assert.equal(t.faults.length, LEVELS[level].faults, about);
      assert.ok(t.says.length > 0, about);
      assert.equal(new Set(t.faults.map(f => f.kind)).size, t.faults.length, about);
      if (level === 1) assert.equal(t.silent, 0, about);
      if (level === 3) assert.ok(t.silent >= 1, about);
      assert.equal(checkUp(s, t.lab, t.faults).ok, false, about);
      assert.ok(t.faults.every(f => stillThere(t.lab, f)), about);
      if (n < 1002) assert.deepEqual(makeTicket(s, level, n), t, 'the same number gives the same ticket');
      for (const order of [t.faults, [...t.faults].reverse()]) {
        const lab = saveAll(loose(t.lab, [...order.flatMap(repairOf), 'wait 2m'])), r = checkUp(s, lab, t.faults);
        assert.ok(r.ok, about + ' ' + r.lines.join(' '));
      }
    }
  });
}
// One ticket for each kind of fault, in a network that has a place for it.
const examples = new Map();
for (const s of sites) for (const level of [1, 3]) for (let n = 2000; n < 2040 && examples.size < FAULT_KINDS.length; n++) for (const f of makeTicket(s, level, n).faults) if (!examples.has(f.kind)) examples.set(f.kind, { s, f });
for (const kind of FAULT_KINDS) test('fault ' + kind + ': the report and the hints are complete, and every command in them works', () => {
  assert.ok(examples.has(kind));
  const { s, f } = examples.get(kind), r = reportOf(f), hints = Array.from({ length: HINTS_EACH }, (_, i) => faultHint(f, i));
  for (const text of [r.what, r.tip, ...hints]) assert.ok(text.length > 15 && !/undefined|null|NaN/.test(text), text);
  assert.ok(r.learn.length && r.learn.every(id => lectures.includes(id)));
  type(healthy(s), r.find);
  for (const [, c] of hints.join(' ').matchAll(/`([^`]+)`/g)) {
    const works = Object.keys(healthy(s).switches).some(sw => [[], ['enable'], ['enable', 'configure'], ['enable', 'vlan database'], ...(f.spot.port ? [['enable', 'configure', 'interface ' + f.spot.port]] : [])].some(way => !runLine(loose(healthy(s), ['connect ' + sw, ...way]), c, {}).err));
    assert.ok(works || /^(plug|unit on|tune)/.test(c), kind + ': ' + c);
  }
});
test('the check looks ahead: a missing querier is found while everything still plays', () => {
  const s = site('meeting'), lab = type(healthy(s), ['connect RACK-SW1', 'enable', 'configure', 'no set igmp querier']);
  assert.equal(symptoms(s, lab).length, 0);
  assert.equal(checkUp(s, lab).step, 'later');
});
test('the check wants a repair that is saved, and says which switch is not', () => {
  const s = site('meeting'), lab = type(healthy(s), ['connect ROOM-SW2', 'enable', 'configure', 'interface 0/9', 'description Spare']), r = checkUp(s, lab);
  assert.deepEqual([r.step, /ROOM-SW2 is not saved/.test(r.lines[0])], ['save', true]);
  assert.ok(checkUp(s, saveAll(lab)).ok);
});
test('nobody can hide a fault by showing another source, or by moving a device to another VLAN', () => {
  const s = site('meeting');
  assert.match(checkUp(s, type(healthy(s), ['tune DEC-3 ENC-1', 'wait 1m'])).lines[1], /wrong picture/);
  assert.equal(checkUp(s, type(healthy(s), ['connect ROOM-SW2', 'move PANEL-1 0/5', 'wait 1m'])).ok, false);
  assert.ok(checkUp(s, type(healthy(s), ['connect ROOM-SW2', 'move DEC-3 0/5', 'wait 1m'])).ok, 'another port in the same VLAN is a good repair');
});
test('what people do not see is found: a spare path, a LAG member, the ring of the stack, snooping, a damaged cable', () => {
  const step = (id, lines) => { const s = site(id); return checkUp(s, saveAll(type(healthy(s), [...lines, 'wait 2m']))).step; };
  assert.equal(step('theatre', ['connect STAGE-SW2', 'pull 0/10']), 'hidden');
  assert.equal(step('arena', ['connect FOH-SW1', 'pull 0/9']), 'hidden');
  assert.equal(step('arena', ['connect HALL-STK', 'pull 1/0/10']), 'hidden');
  assert.equal(step('meeting', ['connect ROOM-SW2', 'enable', 'vlan database', 'no set igmp 20']), 'hidden');
  const s = site('theatre'), lab = healthy(s); lab.links[2].bad = true;
  assert.equal(checkUp(s, lab).step, 'hidden');
});
test('in the lab, the cable of a device can be pulled. In a mission it cannot', () => {
  const s = site('meeting'), out = type(healthy(s), ['connect ROOM-SW2', 'pull 0/1', 'wait 1m']);
  assert.deepEqual(symptoms(s, out).map(x => x.name), ['DEC-2']);
  assert.equal(mapLinks(out).find(k => k.id === 'device DEC-2').state, 'down');
  assert.equal(symptoms(s, type(out, ['plug 0/1', 'wait 1m'])).length, 0);
  assert.match(runLine(out, 'pull 0/1', {}).err, /already out/);
  const m = { ...s, setup: s.setup }, lab = healthy(m); delete lab.bench;
  assert.match(runLine(type(lab, ['connect ROOM-SW2']), 'pull 0/1', {}).err, /No cable to another switch/);
});
test('the map shows the state of each cable', () => {
  const states = (id, lines) => mapLinks(type(healthy(site(id)), lines)).filter(k => k.type !== 'device').map(k => k.state);
  assert.deepEqual(states('theatre', []), ['up', 'up', 'spare']);
  assert.deepEqual(states('theatre', ['connect CORE-SW1', 'pull 0/9']), ['down', 'up', 'up']);
  assert.deepEqual(states('arena', ['connect HALL-STK', 'unit off 3']), ['up', 'up', 'up', 'down', 'up', 'down', 'down']);
  assert.deepEqual(states('arena', ['connect FOH-SW1', 'enable', 'configure', 'interface lag 1', 'port-channel static']).slice(0, 2), ['alone', 'alone']);
});
test('the running configuration shows PoE, green mode and QoS, so nothing can be lost without a word', () => {
  const show = (id, sw, port, line) => runLine(type(healthy(site(id)), ['connect ' + sw, 'enable', 'configure', 'interface ' + port, line, 'exit', 'exit']), 'show running-config interface ' + port, {}).out;
  assert.match(show('meeting', 'ROOM-SW2', '0/1', 'no poe'), /no poe/);
  assert.match(show('theatre', 'STAGE-SW2', '0/7', 'green-mode eee'), /green-mode eee[\s\S]*cos-queue strict 5 6/);
});
test('the build finds a lab network that is not complete', () => {
  const bad = f => { const s = structuredClone(site('meeting')); f(s); return siteProblems(s, lectures).join('; '); };
  assert.equal(bad(() => {}), '');
  assert.match(bad(s => { delete s.map['DEC-1']; }), /DEC-1 needs a place/);
  assert.match(bad(s => { s.learn = [999]; }), /lectures that exist/);
  assert.match(bad(s => { s.setup.switches[0].igmp.querier.global = false; }), /not healthy/);
  assert.ok(missionProblems);
});

// ---- saving
const KEY = 'proav-quest-v1', store = new Map();
globalThis.DATA = data;
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
let load = 0;
const refresh = () => import('../src/ui/game.js?lab=' + ++load);
const open = async saved => { store.clear(); store.set(KEY, JSON.stringify(saved)); return refresh(); };
const solve = g => { for (const f of g.ticket().faults) for (const l of repairOf(f)) g.run(l); g.run('wait 2m'); for (const n of Object.keys(g.lab().switches)) for (const l of ['connect ' + n, 'enable', 'write memory']) g.run(l); };

test('a ticket survives a refresh, pays once, and does not touch the missions', async () => {
  let g = await open({ page: 'lab', cur: 302, seen: { 302: true } });
  g.newTicket('theatre', 2, 1234);
  g.run('wait 1m'); g.labHint();
  const before = structuredClone(g.lab()), says = g.ticket().says;
  g = await refresh();
  assert.deepEqual(g.lab(), before);
  assert.deepEqual([g.ticket().says, g.S.bench.notes.length, g.S.bench.typed], [says, 1, 1]);
  assert.match(g.run('check').err, /./);
  solve(g);
  assert.match(g.run('check').out, /Everything works/);
  assert.deepEqual([g.S.xp, g.S.fixed, g.S.bench.state], [LEVELS[2].xp - g.HINT_COST, { 2: 1 }, 'done']);
  g.run('check');
  assert.equal(g.S.xp, LEVELS[2].xp - g.HINT_COST);
  g.resetBench(); solve(g); g.run('check');
  assert.deepEqual([g.S.xp, g.S.bench.won, g.S.bench.state], [LEVELS[2].xp - g.HINT_COST, 0, 'done']);
  assert.deepEqual([g.S.cur, Object.keys(g.S.done)], [302, []]);
});
test('after the answer there is no XP', async () => {
  const g = await open({ page: 'lab' });
  g.newTicket('meeting', 1, 1500); g.giveUp(); solve(g); g.run('check');
  assert.deepEqual([g.S.bench.state, g.S.xp, g.S.fixed], ['done', 0, {}]);
});
test('hints go from a direction to the answer, for each fault that is still there', async () => {
  const g = await open({ page: 'lab' });
  g.newTicket('arena', 3, 1600);
  const all = Array.from({ length: 9 }, () => g.labHint());
  assert.equal(new Set(all).size, 9);
  assert.match(all[2], /Type: `connect/);
  assert.match(g.labHint(), /all hints/);
  solve(g);
  assert.match(g.labHint(), /Type check/);
});
test('free practice has no faults, no hints and no XP', async () => {
  const g = await open({ page: 'lab' });
  assert.deepEqual([g.bench().level, g.ticket().faults], [0, []]);
  assert.match(g.labHint(), /nothing to repair/);
  assert.match(g.run('check').out, /Everything works/);
  assert.equal(g.S.xp, 0);
  assert.match(g.run('submit 5').err, /no questions/);
});
test('damaged lab data gives a new lab, and never stops the game', async () => {
  const good = await open({ page: 'lab' }); good.newTicket('arena', 2, 1700);
  const base = JSON.parse(store.get(KEY));
  for (const change of [b => { b.site = 'moon'; }, b => { b.level = 9; }, b => { b.seed = 'x'; }, b => { b.lab = null; }, b => { b.lab.switches = {}; }, b => { b.lab.endpoints[0].port = '9/9'; }, b => { delete b.lab.links; }, b => { b.notes = [1]; }, b => { b.hints = null; }, b => { b.state = 'rich'; }, b => { b.rev = 0; }]) {
    const saved = structuredClone(base); change(saved.bench);
    const g = await open(saved);
    assert.equal(g.run('streams').err, '', change.toString());
  }
  for (const bench of [null, 5, [], 'x']) assert.equal((await open({ page: 'lab', bench })).run('streams').err, '');
});
