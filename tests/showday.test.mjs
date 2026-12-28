// Chapter 10: damaged cables, stacks and silent faults. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, errorOf, check, statusOf, states, PORT, CONF, VLAN } from './helpers.mjs';
import { runLine } from '../src/engine/cli.js';
import { makeLab, usableLab, expandPorts } from '../src/engine/state.js';
import { simulate } from '../src/engine/traffic.js';
import { missionProblems } from '../scripts/validate.mjs';
import { unitsFrom, isRing } from '../src/engine/stack.js';

const W = 'connect WALL-SW2', F = 'connect FOH-SW1', S = 'connect HALL-STK', see = (id, lines) => play(begin(mission(id)), lines);
const SAVE = ['enable', 'write memory', 'exit'], ON = p => PORT(p, 'no shutdown'), STACK = lab => lab.switches['HALL-STK'].stack;

check(1001, { 'the port of the source': [...ON('0/2'), 'wait 5m'], 'moving the source to a free port': ['move ENC-2 0/6', 'wait 5m'] }, {
  'no waiting': ON('0/2'), 'other cables for the screens': ['move DEC-3 0/5', 'move DEC-5 0/6', 'wait 5m'], 'one screen on another source': ['tune DEC-2 ENC-1', 'wait 5m'] });

const CLEAR = p => ['enable', 'clear counters ' + p, 'exit'];
check(1002, { 'new cable, clear, wait': [W, 'newcable 0/10', ...CLEAR('0/10'), 'wait 5m'], 'the cable from the other end': ['newcable 0/10', W, ...CLEAR('all'), 'wait 5m'] }, {
  'clearing alone': [W, ...CLEAR('all'), 'wait 5m'], 'the cable alone': [W, 'newcable 0/10', 'wait 5m'], 'clearing before the repair': [W, ...CLEAR('0/10'), 'wait 2m', 'newcable 0/10', 'wait 5m'],
  'the other port with errors': [W, 'newcable 0/3', ...CLEAR('all'), 'wait 5m'], 'turning the link off': [W, ...CLEAR('all'), ...PORT('0/10', 'shutdown'), 'wait 5m'], 'too short': [W, 'newcable 0/10', ...CLEAR('0/10'), 'wait 4m'] });
test('1002: only the damaged cable makes the counter grow, at the end where the video arrives', () => {
  const count = (lab, sw, p) => Number(play(lab, ['connect ' + sw, 'enable', 'show interface ethernet ' + p]).out.match(/FCS Errors\.+ (\d+)/)[1]);
  const lab = see(1002, [W, ...CLEAR('all'), F, ...CLEAR('all'), 'wait 1m']).lab;
  assert.deepEqual([count(lab, 'WALL-SW2', '0/10'), count(lab, 'WALL-SW2', '0/3'), count(lab, 'FOH-SW1', '0/10')], [420, 0, 0]);
  assert.equal(count(play(lab, ['newcable 0/10', 'wait 10m']).lab, 'WALL-SW2', '0/10'), 420);
  assert.deepEqual(states(lab), ['ok', 'degraded', 'degraded', 'degraded']);
  assert.match(play(lab, [W, 'enable', 'show interface 0/10']).out, /^Received Rate \(Mbps\)\.+ 400\nTransmitted Rate \(Mbps\)\.+ 0\nPackets Received With Error\.+ 420\nTime Since Counters Last Cleared\.+ 0 day 0 hr 1 min 0 sec$/);
  assert.match(play(lab, [W, 'enable', 'cablestatus 0/10']).out, /Cable Status\.+ Normal\n/); assert.match(play(lab, [W, 'enable', 'cablestatus 0/7']).out, /Open\n/);
  errorOf(lab, 'newcable 0/7'); errorOf(lab, 'newcable 0/77'); errorOf(lab, 'unit off 1');
});

const Q = VLAN('set igmp querier 20'), UP = [W, ...ON('0/9')];
check(1003, { 'querier, LAG and saving': [...Q, ...SAVE, ...UP, ...SAVE, 'wait 30m'] }, {
  'no querier': [...UP, ...SAVE, F, ...SAVE, 'wait 30m'], 'no LAG member': [...Q, ...SAVE, W, ...SAVE, 'wait 30m'], 'the first switch not saved': [...Q, ...UP, ...SAVE, 'wait 30m'], 'WALL-SW2 not saved': [...Q, ...SAVE, ...UP, 'wait 30m'], 'the querier too late': ['wait 5m', ...Q, ...SAVE, ...UP, ...SAVE, 'wait 20m'] });
test('1003: everything plays at first, and stops after the membership interval', () => {
  assert.deepEqual([states(begin(mission(1003))), states(see(1003, ['wait 259s']).lab), states(see(1003, ['wait 260s']).lab)], [['ok', 'ok', 'ok'], ['ok', 'ok', 'ok'], ['none', 'none', 'none']]);
  // A restart of the switch that nobody saved brings the old VLAN back.
  assert.equal(statusOf(see(1003, [...Q, ...SAVE, W, 'enable', 'reload', 'wait 1m']).lab, 'DEC-3'), 'none');
});
test('spanning tree and LAG settings are part of the configuration, and survive a restart', () => {
  const lab = see(1003, [...Q, W, ...ON('0/9'), ...CONF('spanning-tree bpduguard', 'interface 0/4', 'spanning-tree edgeport', 'exit'), 'enable']).lab;
  assert.match(play(lab, ['show running-config']).out, /spanning-tree bpduguard\n[^]*interface 0\/4\n[^]*spanning-tree edgeport\nexit\n[^]*interface 0\/10\naddport lag 1\nexit\ninterface lag 1\n/);
  const back = play(lab, ['write memory', 'reload', 'wait 1m']).lab;
  assert.deepEqual([states(back), back.switches['WALL-SW2'].ports['0/4'].edge, back.tree.edges.length], [['ok', 'ok', 'ok'], true, 1]);
  assert.equal(play(lab, ['write memory', 'changes']).out, 'No difference. Everything on WALL-SW2 is saved.');
});

const FIX4 = ['newcable 2/0/10', 'plug 3/0/10'], DRILL = p => ['pull ' + p, 'wait 2m', 'plug ' + p];
check(1004, { 'new cable, ring, test': [...FIX4, ...DRILL('1/0/10')], 'the ring first': ['plug 3/0/10', 'newcable 2/0/10', ...DRILL('2/0/10')], 'the cable by its other end': ['newcable 3/0/9', 'plug 1/0/9', ...DRILL('1/0/9')] }, {
  'no test': [...FIX4, 'wait 5m'], 'a test of half a minute': [...FIX4, 'pull 1/0/10', 'wait 30s', 'plug 1/0/10', 'wait 5m'], 'the cable is still out': [...FIX4, 'pull 1/0/10', 'wait 2m'], 'only the ring cable': ['plug 3/0/10', 'wait 5m'], 'testing a chain': ['newcable 2/0/10', ...DRILL('1/0/10'), 'plug 3/0/10'] });
test('1004: units find each other through stack cables that work, and a unit alone keeps its own traffic', () => {
  const lab = begin(mission(1004)), all = l => [1, 2, 3].map(u => unitsFrom(STACK(l), u).join(''));
  assert.deepEqual([all(lab), isRing(lab.switches['HALL-STK'])], [['12', '12', '3'], false]);
  const ring = play(lab, FIX4).lab; assert.deepEqual([all(ring), isRing(ring.switches['HALL-STK'])], [['123', '123', '123'], true]);
  assert.deepEqual(all(play(ring, ['pull 1/0/10', 'pull 2/0/10']).lab), ['13', '2', '13']);
  assert.deepEqual([states(lab), states(play(lab, ['move ENC-1 3/0/1']).lab)], [['ok', 'ok', 'none', 'none'], ['none', 'ok', 'ok', 'none']]);
  assert.match(play(lab, ['enable', 'show switch']).out, /\n1 +Mgmt Sw +M4350[^\n]+OK[^\n]+\n2 +Stack Mbr +Oper Stby[^\n]+\n3 +Unassigned[^\n]+Not Present/);
  assert.match(play(lab, ['enable', 'show stack-port']).out, /\n2 +0\/10 +Stack +Stack +Link Down +0$/);
  for (const l of ['pull 3/0/10', 'plug 1/0/10', 'pull 1/0/3', 'unit off 4', 'unit half 1', 'unit on 1', 'interface 1/0/10']) errorOf(lab, l);
  errorOf(play(lab, ['unit off 1', 'unit off 2']).lab, 'unit off 3');
});

const MOVE = ['patch 1/0/8 2/0/8', ...PORT('2/0/8', 'addport lag 1')], SWAP = ['unit off 1', 'wait 2m', 'unit on 1'];
check(1005, { 'one LAG cable on unit 2': [S, ...MOVE, ...SWAP, ...SAVE], 'one LAG cable on unit 3': [S, 'patch 1/0/7 3/0/8', ...PORT('3/0/8', 'addport lag 1'), ...SWAP, ...SAVE], 'saving first': [S, ...MOVE, ...SAVE, ...SWAP] }, {
  'turning it off at once': [S, ...SWAP, ...SAVE, 'wait 5m'], 'the cable without the LAG': [S, 'patch 1/0/8 2/0/8', ...SWAP, ...SAVE], 'unit 1 stays off': [S, ...MOVE, 'unit off 1', 'wait 2m', ...SAVE], 'nothing saved': [S, ...MOVE, ...SWAP], 'the wrong unit': [S, ...MOVE, 'unit off 3', 'wait 2m', 'unit on 3', ...SAVE], 'too short': [S, ...MOVE, 'unit off 1', 'wait 30s', 'unit on 1', ...SAVE] });
test('1005: another unit becomes the manager, and stays it', () => {
  const start = play(begin(mission(1005)), [S, ...MOVE]).lab, off = play(start, ['unit off 1']).lab, on = play(off, ['unit on 1']).lab;
  assert.deepEqual([start, off, on].map(l => STACK(l).manager), [1, 2, 2]);
  assert.deepEqual([states(off), states(see(1005, [S, 'unit off 1']).lab)], [['ok', 'ok', 'ok', 'ok'], ['none', 'none', 'none', 'none']]);
  assert.match(play(on, ['enable', 'show switch']).out, /\n1 +Stack Mbr +Oper Stby[^\n]+\n2 +Mgmt Sw/);
});

const LOCAL = ['newcable 0/3', ...ON('0/9'), ...CONF('set igmp querier'), ...SAVE], HALL = [S, 'plug 3/0/10', ...SAVE], LONG = 'wait 30m';
check(1006, { 'the visible fault, then the list': [...LOCAL, ...HALL, LONG], 'the other way round': [...HALL, F, ...LOCAL, LONG] }, {
  'only what people see': ['newcable 0/3', LONG], 'no querier': ['newcable 0/3', ...ON('0/9'), ...SAVE, ...HALL, LONG], 'no ring': [...LOCAL, S, ...SAVE, LONG], 'no LAG member': ['newcable 0/3', ...CONF('set igmp querier'), ...SAVE, ...HALL, LONG], 'the damaged cable stays': [...LOCAL.slice(1), ...HALL, LONG], 'nothing saved': [...LOCAL.slice(0, -3), S, 'plug 3/0/10', LONG], 'no waiting': [...LOCAL, ...HALL] });

test('a saved lab with a stack and counters can go on, and a damaged one is refused', () => {
  for (const id of [1002, 1004, 1005, 1006]) {
    const m = mission(id), copy = f => { const l = JSON.parse(JSON.stringify(see(id, m.hints[2].match(/`[^`]+`/g).map(x => x.slice(1, -1)).filter(l => !l.startsWith('submit'))).lab)); f(l); return usableLab(l, makeLab(m)); };
    assert.equal(copy(() => {}), true, id + '');
    if (id !== 1002) { assert.equal(copy(l => { delete STACK(l).units[2]; }), false); assert.equal(copy(l => { STACK(l).cables = 3; }), false); assert.equal(copy(l => { STACK(l).manager = 'x'; }), false); assert.equal(copy(l => { delete l.stackDrill; }), false); }
    if (id === 1002) assert.equal(copy(l => { l.errors['WALL-SW2|0/10'].n = null; }), false);
  }
});
test('missions without these parts say so', () => {
  const lab = play(begin(mission(302)), ['enable']).lab;
  for (const l of ['show interface ethernet 0/1', 'cablestatus 0/1', 'clear counters all', 'clear counters 0/1', 'newcable 0/1']) assert.match(errorOf(lab, l), /damaged cables/);
  for (const l of ['show switch', 'show stack-port']) assert.match(errorOf(lab, l), /M4250 switches cannot/);
  assert.equal(play(lab, ['show interface 0/1']).out.split('\n').length, 2);
  assert.deepEqual(expandPorts('1/0/1-1/0/2,2/0/1'), ['1/0/1', '1/0/2', '2/0/1']);
});
test('mistakes in a stack or a damaged cable stop the build', () => {
  const bad = (id, f) => { const m = mission(id); f(m); return missionProblems(m, data.chapters).join('; '); };
  assert.match(bad(1004, m => { m.setup.switches[0].stack.cables[0].b = '2/0/3'; }), /stack cable uses/); assert.match(bad(1004, m => { m.setup.switches[0].stack.cables[0].b = '4/0/9'; }), /unit that does not exist/);
  assert.match(bad(1004, m => { m.setup.switches[0].stack.units = [1, 2]; }), /a stack needs/); assert.match(bad(1005, m => { m.goals[0].what = 'unit 7'; }), /outlived goal needs a stack/);
  assert.match(bad(1002, m => { delete m.setup.errors; }), /damaged cable needs/); assert.match(bad(1002, m => { m.setup.errors['X|0/1'] = 3; }), /errors names X/); assert.match(bad(1002, m => { m.goals[2].port = '0/99'; }), /errorfree/);
});
