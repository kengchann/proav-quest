// Chapter 8: stream sums, link speed, NDI and the PoE budget. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, errorOf, check, CONF, PORT, VLAN, states } from './helpers.mjs';
import { makeLab, usableLab } from '../src/engine/state.js';
import { evaluate, rates } from '../src/engine/traffic.js';
import { fed } from '../src/engine/reach.js';
import { missionProblems } from '../scripts/validate.mjs';

const F = 'connect FOH-SW1', W = 'connect WALL-SW2', see = (id, lines) => play(begin(mission(id)), lines);
const looks = lab => Object.fromEntries(evaluate(lab).streams.map(s => [s.receiver, s.status]));
const answer = id => mission(id).goals.find(g => g.type === 'answer').value;
const total = id => mission(id).setup.endpoints;

const UP = 'patch 0/10 0/11';
check(801, { 'the 10G ports at both ends': [UP, W, UP, 'wait 5m'], 'port 0/12 at one end': [W, 'patch 0/10 0/12', F, UP, 'wait 5m'] }, {
  'one end only': [UP, 'wait 5m'], 'the wall on one picture': [...[2, 3, 4].map(i => `tune DEC-${i} ENC-1`), 'wait 5m'], 'a free 1G port': ['patch 0/10 0/9', W, 'patch 0/10 0/9', 'wait 5m'], 'one display off': [W, ...PORT('0/4', 'shutdown'), 'wait 5m'],
  'the speed set back to 1G': [UP, W, UP, ...PORT('0/11', 'speed 1000 full-duplex'), 'wait 5m']
});
test('801: two streams fit, three do not, and the answer is the sum', () => {
  assert.deepEqual(states(begin(mission(801))), Array(4).fill('degraded'));
  const off = n => states(see(801, [W, ...PORT(n, 'shutdown'), 'wait 5m']).lab).filter(s => s === 'ok').length;
  assert.deepEqual([off('0/4'), off('0/3-0/4')], [0, 2]);
  assert.equal(answer(801), String(total(801).flatMap(e => e.sends || []).reduce((n, s) => n + s.mbps, 0)));
});
test('patch explains what it cannot do', () => {
  const lab = begin(mission(801));
  assert.match(errorOf(lab, 'patch 0/9 0/11'), /No cable to another switch/); assert.match(errorOf(lab, 'patch 0/10 0/1'), /already in use/);
  assert.match(errorOf(lab, 'patch 0/10 0/99'), /no port 0\/99/); assert.match(errorOf(begin(mission(306)), 'patch 0/10 0/9'), /stay where they are/);
});

const AUTO = PORT('0/11', 'speed auto'), TEN = PORT('0/11', 'speed 10G full-duplex');
check(802, { 'auto-negotiation at both ends': [...AUTO, W, ...AUTO, 'wait 5m'], '10G by hand at both ends': [...TEN, W, ...TEN, 'wait 5m'] }, {
  'one end only': [...AUTO, 'wait 5m'], 'the other end only': [W, ...AUTO, 'wait 5m'], 'the port off and on': [...PORT('0/11', 'shutdown', 'no shutdown'), 'wait 5m'], 'the wrong port': [...PORT('0/12', 'speed auto'), W, ...PORT('0/12', 'speed auto'), 'wait 5m']
});
test('802: the port list shows the setting and the real speed', () => {
  const line = lines => play(see(802, lines).lab, ['enable', 'show port all']).out.split('\n').find(l => l.startsWith('0/11 '));
  assert.match(line([]), /1000 Full +1000 Full +Up/); assert.match(line(AUTO), /Auto +1000 Full +Up/); assert.match(line([...AUTO, W, ...AUTO, F]), /Auto +10G Full +Up/);
  assert.match(errorOf(see(802, ['enable', 'configure', 'interface 0/1']).lab, 'speed 10G full-duplex'), /highest speed is 1000/);
});

const SRV = 'server 10.50.0.5', use = (...n) => n.map(x => `setndi ${x} ${SRV}`), ALL = ['CAM-1', 'CAM-2', 'MON-1', 'MIX-1', 'MIX-2'];
check(803, { 'the server on every device': [...use(...ALL), 'wait 5m'], 'another order': [...use(...ALL.toReversed()), 'wait 5m'] }, {
  'only the cameras': [...use('CAM-1', 'CAM-2'), 'wait 5m'], 'only the receivers': [...use('MON-1', 'MIX-1', 'MIX-2'), 'wait 5m'], 'the monitor forgotten': [...use('CAM-1', 'CAM-2', 'MIX-1', 'MIX-2'), 'wait 5m'],
  'a wrong address': [...ALL.map(n => `setndi ${n} server 10.50.0.6`), 'wait 5m'], 'the cameras moved to the other VLAN': [...PORT('0/1-0/3', 'vlan participation include 50', 'vlan pvid 50'), 'wait 5m'], 'multicast': ['setndi CAM-1 mode multicast', 'setndi CAM-2 mode multicast', 'wait 5m']
});
test('803: the ping works, but only the monitor finds the camera', () => {
  assert.match(see(803, ['test MIX-1 CAM-1']).out, /It works/);
  assert.deepEqual(looks(begin(mission(803))), { 'MON-1': 'ok', 'MIX-1': 'none', 'MIX-2': 'none' });
  assert.equal(looks(see(803, use('CAM-1')).lab)['MON-1'], 'none');
  assert.equal(looks(see(803, [...use('CAM-1'), 'setndi CAM-1 server none']).lab)['MON-1'], 'ok');
});

const MULTI = 'setndi CAM-1 mode multicast', ASK = [...CONF('set igmp querier'), ...VLAN('set igmp querier 40')];
check(804, { 'multicast and a querier': [MULTI, ...ASK, 'wait 10m'], 'the querier on the other switch': [W, ...ASK, MULTI, 'wait 10m'], 'the querier too late, then more time': [MULTI, 'wait 10m', ...ASK, 'wait 12m'] }, {
  'multicast alone': [MULTI, 'wait 10m'], 'the querier alone': [...ASK, 'wait 10m'], 'a querier without the VLAN': [MULTI, ...CONF('set igmp querier'), 'wait 10m'], 'back to unicast': [MULTI, ...ASK, 'setndi CAM-1 mode unicast', 'wait 10m'], 'no snooping': [MULTI, ...CONF('no set igmp'), 'wait 10m']
});
test('804: four copies fit, five do not, and multicast is one stream', () => {
  assert.deepEqual([...new Set(Object.values(looks(begin(mission(804)))))], ['degraded']);
  const four = see(804, [W, ...PORT('0/3', 'shutdown'), F]).lab;
  assert.deepEqual([rates(four, 'FOH-SW1', '0/1').rx, rates(four, 'FOH-SW1', '0/11').tx, looks(four)['ROOM-1']], [1000, 500, 'ok']);
  const multi = see(804, [MULTI]).lab;
  assert.deepEqual([rates(multi, 'FOH-SW1', '0/1').rx, rates(multi, 'FOH-SW1', '0/11').tx], [250, 250]);
  assert.deepEqual([...new Set(Object.values(looks(play(multi, ['wait 10m']).lab)))], ['none']);
  assert.equal(answer(804), '1250');
});
test('setndi explains wrong input', () => {
  const lab = begin(mission(804));
  assert.match(errorOf(lab, 'setndi CAM-9 mode multicast'), /CAM-1/); assert.match(errorOf(lab, 'setndi ROOM-1 mode multicast'), /belongs to the source/);
  assert.match(errorOf(lab, 'setndi CAM-1 mode fast'), /Use it like this/); assert.match(errorOf(lab, 'setndi CAM-1 server abc'), /IP address/);
  for (const l of ['ndi', 'setndi CAM-1 mode multicast']) assert.match(errorOf(begin(mission(302)), l), /no NDI/);
});

const CAMS = PORT('0/5-0/7', 'poe priority crit'), CREW = PORT('0/3', 'poe priority high');
check(805, { 'priorities': [...CAMS, ...CREW, 'wait 30m'], 'high for all four': [...PORT('0/3', 'poe priority high'), ...PORT('0/5-0/7', 'poe priority high'), 'wait 30m'], 'after the fault': ['wait 1h', ...CAMS, ...CREW], 'power off for the others': [...PORT('0/1-0/2', 'no poe'), ...PORT('0/4', 'no poe'), 'wait 30m'] }, {
  'the cameras only': [...CAMS, 'wait 30m'], 'the crew only': [...CREW, 'wait 30m'], 'the same priority everywhere': [...PORT('0/1-0/8', 'poe priority crit'), 'wait 30m'], 'a higher threshold': [...CONF('poe usagethreshold 100'), 'wait 30m'], 'no waiting': [...CAMS, ...CREW], 'undone again': [...CAMS, ...CREW, ...PORT('0/5', 'no poe priority'), 'wait 30m'],
  'a higher limit for the ports': [...PORT('0/5-0/7', 'poe power limit user-defined 32000'), 'wait 30m']
});
test('805: enough before eight, two cameras dark after it, and the answer is the sum', () => {
  assert.equal(fed(begin(mission(805)), 'RACK-SW1').length, 7);
  assert.deepEqual(fed(see(805, ['wait 30m']).lab, 'RACK-SW1'), ['PANEL-1', 'PANEL-2', 'AP-1', 'AP-2', 'CAM-1']);
  assert.equal(answer(805), String(total(805).reduce((n, e) => n + (e.power.later || e.power.mw), 0) / 1000));
  const out = l => see(805, ['wait 30m', 'enable', l]).out;
  assert.match(out('show poe'), /Total Power Available\.+ 110\.0 Watts\nThreshold Power\.+ 99\.0 Watts\nTotal Power Consumed\.+ 89\.0 Watts\nUsage Threshold\.+ 90\n/);
  assert.match(out('show poe port info 0/6'), /Power Denied/);
});
test('the threshold stops the next device, and only an M4250 mission with a budget has it', () => {
  assert.equal(fed(see(805, CONF('poe usagethreshold 50')).lab, 'RACK-SW1').length, 5);
  assert.match(errorOf(see(805, ['enable', 'configure']).lab, 'poe usagethreshold 101'), /1 to 100/);
  assert.match(errorOf(see(104, ['enable']).lab, 'show poe'), /does not simulate the PoE budget/);
});

const POWER = [W, ...PORT('0/3-0/6', 'poe priority high')], FAST = [F, ...AUTO, W, ...AUTO], ROOM = [W, ...PORT('0/9', 'vlan participation include 40', 'vlan pvid 40')];
check(806, { 'all four faults': [...POWER, ...FAST, ...ROOM, MULTI, 'wait 15m'], 'the other order': [MULTI, ...ROOM, ...FAST, ...POWER, 'wait 16m'], 'no power for one sign': [W, ...PORT('0/1', 'no poe'), ...FAST, ...ROOM, MULTI, 'wait 16m'] }, {
  'no priority': [...FAST, ...ROOM, MULTI, 'wait 16m'], 'the slow uplink': [...POWER, ...ROOM, MULTI, 'wait 16m'], 'half of the uplink': [...POWER, F, ...AUTO, ...ROOM, MULTI, 'wait 16m'], 'the room in the wrong VLAN': [...POWER, ...FAST, MULTI, 'wait 16m'], 'still unicast': [...POWER, ...FAST, ...ROOM, 'wait 16m']
});
test('806: blocks, one black quarter and one room without a camera at the start', () => {
  const s = looks(begin(mission(806)));
  assert.deepEqual([s['DEC-1'], s['DEC-4'], s['ROOM-1'], s['ROOM-5']], ['degraded', 'none', 'degraded', 'none']);
  const { lab } = see(806, POWER);
  assert.deepEqual([fed(lab, 'WALL-SW2').includes('SIGN-2'), looks(lab)['DEC-4']], [false, 'degraded']);
  assert.match(errorOf(see(806, [W, 'enable', 'configure', 'interface 0/11']).lab, 'poe priority high'), /does not give power/);
  assert.doesNotMatch(see(806, [W, 'enable', 'show poe port info all']).out, /^0\/11/m);
});

const MODE = { user: [], priv: ['enable'], vlan: ['enable', 'vlan database'], config: ['enable', 'configure'], if: ['enable', 'configure', 'interface 0/1'] };
const works = (id, line) => Object.keys(MODE).filter(k => { try { return !!play(play(begin(mission(id)), MODE[k]).lab, [line]); } catch { return false; } });
for (const [page, id, line, modes] of [
  [485, 802, 'speed auto', ['if']], [485, 802, 'speed 1000 full-duplex', ['if']], [1477, 805, 'poe priority crit', ['if']], [1477, 805, 'poe priority medium', ['if']], [1477, 805, 'no poe priority', ['if']],
  [1479, 805, 'poe usagethreshold 80', ['config']], [1479, 805, 'no poe usagethreshold', ['config']], [1480, 805, 'show poe', Object.keys(MODE)], [1481, 805, 'show poe port configuration all', Object.keys(MODE)], [1481, 805, 'show poe port configuration 0/2', Object.keys(MODE)]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(works(id, line), modes));

test('a saved lab keeps moved cables, NDI and priorities, and a damaged one is refused', () => {
  const m = mission(806), { lab } = see(806, [...POWER, MULTI, F, 'patch 0/11 0/12', 'wait 2m']), copy = JSON.parse(JSON.stringify(lab));
  assert.ok(usableLab(copy, makeLab(m))); assert.deepEqual(goals(m, copy), goals(m, lab)); assert.deepEqual(copy.links[0].a, ['FOH-SW1', '0/12']);
  copy.links[0].a[1] = '0/99'; assert.ok(!usableLab(copy, makeLab(m)));
});
test('mistakes in the content are reported', () => {
  const bad = change => { const m = mission(806); change(m); return missionProblems(m, data.chapters).join('; '); };
  assert.equal(bad(() => {}), '');
  assert.match(bad(m => { m.setup.endpoints.find(e => e.views).views = 'NOPE'; }), /"views" must name an NDI source/);
  assert.match(bad(m => { m.setup.switches[0].fast = ['0/40']; }), /"fast" must list ports that exist/);
});
