// Chapter 7: Dante, AES67, AVB and QoS. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, errorOf, check, CONF, PORT } from './helpers.mjs';
import { makeLab, usableLab } from '../src/engine/state.js';
import { evaluate, rates } from '../src/engine/traffic.js';
import { missionProblems } from '../scripts/validate.mjs';

const F = 'connect FOH-SW1', S = 'connect STAGE-SW2', B = 'connect BAL-SW3', H = 'connect HALL-SW3';
const see = (id, lines) => play(begin(mission(id)), lines);
const sounds = lab => evaluate(lab).sounds.map(s => s.sound);
const on = (list, ...l) => list.flatMap(sw => [sw, ...l]);
const DANTE = CONF('dante', 'dante vlan 30'), AWAKE = 'no green-mode eee', VAN = 'classofservice ip-dscp-mapping 34 5';
const cell = (out, first) => out.split('\n').find(l => l.startsWith(first + ' ')).trim().split(/ {2,}/);

check(701, { 'all four ports': [...PORT('0/1-0/4', AWAKE), 'wait 5m'], 'one port after the other': [...['0/1', '0/2', '0/3', '0/4'].flatMap(p => PORT(p, AWAKE)), 'wait 5m'] }, {
  'the speakers but not the mixer': [...PORT('0/2-0/4', AWAKE), 'wait 5m'], 'the wrong ports': [...PORT('0/7-0/8', AWAKE), 'wait 5m'], 'QoS': [...DANTE, 'wait 5m'], 'unplugging the speakers': [...PORT('0/2-0/4', AWAKE, 'shutdown'), 'wait 5m'], 'no wait': PORT('0/1-0/4', AWAKE)
});
test('701: the table shows which ports save energy', () => {
  const { out } = see(701, ['enable', 'show green-mode']);
  assert.deepEqual([cell(out, '0/4').at(-1), cell(out, '0/5').at(-1)], ['Enabled', 'Disabled']);
});

const BY_HAND = [...CONF('classofservice trust ip-dscp', 'classofservice ip-dscp-mapping ef 5', 'classofservice ip-dscp-mapping cs7 6', 'cos-queue strict 5 6')];
check(702, { 'the two Dante commands on both switches': [...DANTE, S, ...DANTE, 'wait 10m'], 'the same by hand': [...BY_HAND, S, ...BY_HAND, 'wait 10m'], 'the other order': [S, ...CONF('dante vlan 30', 'dante'), F, ...CONF('dante vlan 30', 'dante'), 'wait 10m'] }, {
  'one switch only': [...DANTE, 'wait 10m'], 'only the queues': [...CONF('dante'), S, ...CONF('dante'), 'wait 10m'], 'only trust and strict': [...CONF('dante vlan 30'), S, ...CONF('dante vlan 30'), 'wait 10m'], 'the office VLAN': [...CONF('dante', 'dante vlan 10'), S, ...DANTE, 'wait 10m'],
  'no backup': [...DANTE, S, ...DANTE, F, ...PORT('0/7', 'shutdown'), 'wait 10m'], 'the sound without the clock': [...on([F, S], ...CONF('classofservice trust ip-dscp', 'classofservice ip-dscp-mapping 46 5', 'cos-queue strict 5')), 'wait 10m'],
  'everything in one queue': [...on([F, S], ...DANTE, ...CONF('classofservice ip-dscp-mapping 0 6')), 'wait 10m'], 'undone again': [...DANTE, S, ...DANTE, ...CONF('no dante vlan 30'), 'wait 10m']
});
test('702: only the stage clicks, and only while the backup runs', () => {
  const lab = begin(mission(702));
  assert.deepEqual([sounds(lab), rates(lab, 'FOH-SW1', '0/10').tx], [['clean', 'clicks', 'clicks'], 940]);
  const quiet = see(702, PORT('0/7', 'shutdown')).lab;
  assert.deepEqual([sounds(quiet), evaluate(quiet).copies[0].ok, quiet.okSince], [['clean', 'clean', 'clean'], false, null]);
  assert.match(see(702, ['streams']).out, /AMP-2 .*CLICKING[\s\S]*PC-1 +copy job +running/);
});
test('manual p. 1288 and 1289: what dante and dante vlan change, and what their no forms give back', () => {
  const at = lab => { const s = lab.switches['FOH-SW1']; return [s.qos.queues[46], s.qos.queues[48], s.qos.queues[56], s.igmp.querier.interval, s.ports['0/1'].trust, s.ports['0/1'].strict, s.ports['0/10'].strict, s.ports['0/7'].trust, s.ports['0/7'].strict]; };
  assert.deepEqual(at(see(702, DANTE).lab), [5, 5, 6, 30, 'ip-dscp', [5, 6], [5, 6], 'dot1p', []]);
  assert.deepEqual(at(see(702, [...DANTE, ...CONF('no dante', 'no dante vlan 30')]).lab), at(begin(mission(702))));
});
test('the QoS tables follow the settings of the switch and of one port', () => {
  const { lab } = see(702, DANTE), out = l => play(lab, ['enable', l]).out;
  assert.match(out('show classofservice trust 0/1'), /^Class of Service Trust Mode\.+ IP DSCP$/);
  assert.match(out('show classofservice trust'), / Dot1P$/);
  assert.deepEqual([cell(out('show interfaces cos-queue 0/10'), '5')[3], cell(out('show interfaces cos-queue 0/10'), '4')[3], cell(out('show interfaces cos-queue 0/7'), '5')[3]], ['Strict', 'Weighted', 'Weighted']);
  assert.deepEqual(cell(out('show classofservice ip-dscp-mapping'), '46'), ['46', '5']);
});

check(703, { 'the command again': [S, ...CONF('dante vlan 30'), 'wait 10m'], 'only the port that was missing': [S, ...PORT('0/9', 'classofservice trust ip-dscp', 'cos-queue strict 5 6'), 'wait 10m'] }, {
  'the command dante alone': [S, ...CONF('dante'), 'wait 10m'], 'the other switches': [...DANTE, B, ...DANTE, 'wait 10m'], 'the wrong port': [S, ...PORT('0/10', 'cos-queue strict 5 6'), 'wait 10m'], 'trust only': [S, ...PORT('0/9', 'classofservice trust ip-dscp'), 'wait 10m']
});
test('703: the stage is clear, the balcony clicks, and port 0/9 shows why', () => {
  assert.deepEqual(sounds(begin(mission(703))), ['clean', 'clicks', 'clicks']);
  const kind = p => cell(see(703, [S, 'enable', 'show interfaces cos-queue ' + p]).out, '5')[3];
  assert.deepEqual([kind('0/9'), kind('0/10')], ['Weighted', 'Strict']);
});

check(704, { 'queue 5 for the mark, by number and by name': [...CONF(VAN), S, ...CONF('classofservice ip-dscp-mapping af41 5'), 'wait 10m'], 'a queue of its own': [...on([F, S], ...CONF('classofservice ip-dscp-mapping 34 4', 'cos-queue strict 4')), 'wait 10m'] }, {
  'one switch only': [...CONF(VAN), 'wait 10m'], 'a queue that is not first': [...on([F, S], ...CONF('classofservice ip-dscp-mapping 34 4')), 'wait 10m'], 'the Dante commands again': [...on([F, S], ...DANTE), 'wait 10m'], 'dante off': [...on([F, S], ...CONF(VAN, 'no dante')), 'wait 10m']
});
test('704: only the sound of the van clicks, and its mark is in the table', () => {
  assert.deepEqual(sounds(begin(mission(704))), ['clean', 'clean', 'clicks']);
  assert.deepEqual(cell(see(704, ['sounds']).out, 'AMP-V'), ['AMP-V', 'CLICKING', 'VAN-1', 'AES67', '34', '46']);
  assert.equal(mission(704).goals[0].value, '34');
});

const NO_TC = 'no ptp clock e2e-transparent', STAGE = (...l) => [S, ...CONF(...l)], UP = [F, ...PORT('0/10', 'msrp')], PORTS = [S, ...PORT('0/1-0/10', 'msrp')];
check(705, { 'all of it': [...STAGE(NO_TC, 'dot1as', 'msrp'), ...PORTS, ...UP, 'wait 10m'], 'only the ports in use': [...UP, S, ...PORT('0/1-0/2', 'msrp'), ...PORT('0/10', 'msrp'), ...STAGE('msrp', NO_TC, 'dot1as'), 'wait 10m'] }, {
  'the uplink of the first switch forgotten': [...STAGE(NO_TC, 'dot1as', 'msrp'), ...PORTS, 'wait 10m'], 'no clock': [...STAGE(NO_TC, 'msrp'), ...PORTS, ...UP, 'wait 10m'], 'no global msrp': [...STAGE(NO_TC, 'dot1as'), ...PORTS, ...UP, 'wait 10m'],
  'no ports': [...STAGE(NO_TC, 'dot1as', 'msrp'), ...UP, 'wait 10m'], 'no backup': [...STAGE(NO_TC, 'dot1as', 'msrp'), ...PORTS, ...UP, ...PORT('0/7', 'shutdown'), 'wait 10m']
});
test('705: AVB and the transparent clock refuse each other, and a full cable does not matter', () => {
  assert.deepEqual(sounds(begin(mission(705))), ['clean', 'silent', 'silent']);
  assert.match(errorOf(see(705, [S, 'enable', 'configure']).lab, 'dot1as'), /Turn the transparent clock off first/);
  assert.match(errorOf(see(705, ['enable', 'configure']).lab, 'ptp clock e2e-transparent'), /no dot1as/);
  const { lab } = see(705, [...STAGE(NO_TC, 'dot1as', 'msrp'), ...PORTS, ...UP]);
  assert.deepEqual([sounds(lab), rates(lab, 'FOH-SW1', '0/10').tx], [['clean', 'clean', 'clean'], 940]);
});
test('manual p. 892 and 915: the AVB tables', () => {
  assert.equal(see(705, [S, 'enable', 'show dot1as summary']).out, '802.1AS Global Admin Mode...................... Disabled\nGrandmaster Capable............................ No');
  assert.match(see(705, ['enable', 'show msrp summary']).out, /^MSRP Global Admin Mode\.+ Enabled\nMSRP Talker Pruning\.+ Disabled\nMSRP Maximum Fan-in Ports\.+ 10\n/);
  const { out } = see(705, ['enable', 'show msrp interface summary']);
  assert.deepEqual([cell(out, '0/1'), cell(out, '0/10')], [['0/1', 'Enabled', '2', '3', '1', '2', '1'], ['0/10', 'Disabled', '2', '3', '1', '2', '1']]);
});

const HALL = [H, ...PORT('0/1', 'vlan participation include 30', 'vlan pvid 30'), ...CONF('dante vlan 30')], TRUST = [S, ...CONF('dante vlan 30')], WAKE = [S, ...PORT('0/10', AWAKE)], GUEST = on([F, S, H], ...CONF(VAN));
check(706, { 'all four faults': [...HALL, ...TRUST, ...WAKE, ...GUEST, 'wait 15m'], 'the other order': [...GUEST, ...WAKE, ...TRUST, ...HALL, 'wait 15m'] }, {
  'the hall without the second Dante command': [...HALL.slice(0, -5), ...TRUST, ...WAKE, ...GUEST, 'wait 15m'], 'no hall': [...TRUST, ...WAKE, ...GUEST, 'wait 15m'], 'no trust on the stage': [...HALL, ...WAKE, ...GUEST, 'wait 15m'],
  'the port still sleeps': [...HALL, ...TRUST, ...GUEST, 'wait 15m'], 'no queue for the van': [...HALL, ...TRUST, ...WAKE, 'wait 15m'], 'the van forgotten on one switch': [...HALL, ...TRUST, ...WAKE, ...on([F, H], ...CONF(VAN)), 'wait 15m']
});
test('706: at the start the foyer is clear, the stage and the van click, the hall is silent', () => assert.deepEqual(sounds(begin(mission(706))), ['clean', 'clicks', 'silent', 'clicks']));

// The modes in the manual: Global Config, Interface Config, or show from privileged mode.
const MODE = { config: ['enable', 'configure'], if: ['enable', 'configure', 'interface 0/1'], priv: ['enable'], vlan: ['enable', 'vlan database'] };
const works = (id, line) => Object.keys(MODE).filter(k => { try { return !!play(play(begin(mission(id)), MODE[k]).lab, [line]); } catch { return false; } });
const G = ['config'], I = ['if'], GI = ['config', 'if'], SHOWN = Object.keys(MODE);
for (const [page, id, line, modes] of [
  [1288, 702, 'dante', G], [1288, 702, 'no dante', G], [1289, 702, 'dante vlan 30', G], [1289, 702, 'no dante vlan 30', G], [1287, 702, 'classofservice ip-dscp-mapping 46 5', G], [1288, 702, 'no classofservice ip-dscp-mapping', G],
  [1290, 702, 'classofservice trust ip-dscp', GI], [1290, 702, 'classofservice trust dot1p', GI], [1290, 702, 'classofservice trust untrusted', GI], [1290, 702, 'no classofservice trust', GI], [1292, 702, 'cos-queue strict 5 6', GI], [1292, 702, 'no cos-queue strict 5', GI],
  [445, 701, 'green-mode eee', I], [445, 701, 'no green-mode eee', I], [887, 705, 'no dot1as', G], [910, 705, 'msrp', GI], [910, 705, 'no msrp', GI],
  [1295, 702, 'show classofservice ip-dscp-mapping', SHOWN], [1296, 702, 'show classofservice trust', SHOWN], [1296, 702, 'show interfaces cos-queue', SHOWN], [448, 701, 'show green-mode', SHOWN], [892, 705, 'show dot1as summary', SHOWN], [914, 705, 'show msrp summary', SHOWN], [914, 705, 'show msrp interface summary', SHOWN]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(works(id, line).sort(), [...modes].sort()));

test('wrong input is explained', () => {
  const at = (id, m, line) => errorOf(play(begin(mission(id)), MODE[m]).lab, line);
  assert.match(at(702, 'config', 'cos-queue strict 8'), /0 to 7/);
  assert.match(at(702, 'config', 'classofservice ip-dscp-mapping 46 8'), /0 to 7/);
  at(702, 'config', 'classofservice ip-dscp-mapping 64 5');
  assert.match(at(702, 'config', 'dante vlan 99'), /does not exist/);
  assert.match(at(702, 'priv', 'show classofservice trust 0/99'), /no port 0\/99/);
  assert.match(at(302, 'config', 'dante'), /does not simulate QoS/);
  assert.match(at(302, 'config', 'msrp'), /does not simulate AVB/);
  assert.match(at(302, 'priv', 'show green-mode'), /does not simulate QoS/);
  assert.match(errorOf(begin(mission(302)), 'sounds'), /no Dante, AES67 or AVB/);
});
test('a saved lab keeps its QoS, and a damaged one is refused', () => {
  const m = mission(706), lab = see(706, [...TRUST, ...GUEST, 'wait 2m']).lab, copy = JSON.parse(JSON.stringify(lab));
  assert.ok(usableLab(copy, makeLab(m)));
  assert.deepEqual(goals(m, copy), goals(m, lab));
  copy.switches['FOH-SW1'].qos.queues = 'x';
  assert.ok(!usableLab(copy, makeLab(m)));
});
test('mistakes in sound content are reported', () => {
  const bad = change => { const m = mission(706); change(m); return missionProblems(m, data.chapters).join('; '); };
  assert.equal(bad(() => {}), '');
  assert.match(bad(m => { delete m.setup.switches[1].qos; }), /every switch needs "qos"/);
  assert.match(bad(m => { m.setup.endpoints[2].system = 'radio'; }), /"system" must be/);
  assert.match(bad(m => { m.setup.endpoints.find(e => e.copies).copies.to = 'NOPE'; }), /"copies" needs/);
});
