// Chapter 6: PTP. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, errorOf, check, CONF, PORT, VLAN } from './helpers.mjs';
import { makeLab, usableLab } from '../src/engine/state.js';
import { evaluate } from '../src/engine/traffic.js';
import { missionProblems } from '../scripts/validate.mjs';
import { runLine } from '../src/engine/cli.js';

const F = 'connect FOH-SW1', S = 'connect STAGE-SW2', B = 'connect BAL-SW3', H = 'connect HALL-SW3';
const TC = 'ptp clock e2e-transparent', SHOW = 'show ' + TC, QUERIER = VLAN('set igmp querier 30');
const see = (id, lines) => play(begin(mission(id)), lines);
const rows = lab => Object.fromEntries(evaluate(lab).clocks.map(c => [c.name, c]));
const leaders = lab => [...new Set(evaluate(lab).clocks.map(c => c.leader))];
const sounds = lab => evaluate(lab).clocks.filter(c => c.sound).map(c => c.sound);

check(601, {
  'the normal priority for the laptop': ['setclock REC-1 priority 128', 'wait 5m'], 'a better priority for the reference clock': ['setclock CLOCK-1 priority 0', 'wait 5m'],
  'the same priority 1 for both': ['setclock clock-1 PRIORITY 1', 'wait 5m']
}, {
  'a priority that still wins': ['setclock REC-1 priority 100', 'wait 5m'], 'another leader': ['setclock MIXER-1 priority 0', 'wait 5m'], 'unplugging the laptop': [...PORT('0/6', 'shutdown'), 'wait 5m'],
  'a domain of its own for the laptop': ['setclock REC-1 domain 5', 'wait 5m'], 'the cure without the wait': ['setclock REC-1 priority 128'], 'the transparent clock': [...CONF(TC), 'wait 5m']
});
test('601: everybody follows the laptop, itself included, and hears clicks', () => {
  const lab = begin(mission(601));
  assert.deepEqual(leaders(lab), ['REC-1']);
  assert.match(see(601, ['streams']).out, /AMP-1 .*CLICKING\nAMP-2 .*CLICKING\nREC-1 .*CLICKING$/);
  assert.equal(mission(601).goals[0].value, 'REC-1');
  assert.match(see(601, ['clocks']).out, /REC-1 +itself +leader +0 +1 +248\n/);
});

check(602, { 'the transparent clock on the first switch': [...CONF(TC), 'wait 10m'] }, {
  'the other switch only': [S, ...CONF(TC), 'wait 10m'], 'the port only': [...PORT('0/10', TC), 'wait 10m'], 'no video': [...PORT('0/7', 'shutdown'), 'wait 10m'], 'another leader': ['setclock MIXER-1 priority 1', 'wait 10m'],
  'the stage as leader': ['setclock AMP-2 priority 1', 'wait 10m']
});
test('602: only the stage clicks, and only while the video runs', () => {
  assert.deepEqual(sounds(begin(mission(602))), ['clean', 'clicks']);
  const before = rows(begin(mission(602))), quiet = rows(see(602, PORT('0/7', 'shutdown')).lab);
  assert.ok(before['AMP-1'].off < 1 && before['AMP-2'].off > 5 && quiet['AMP-2'].off < 1);
  const r = runLine(play(begin(mission(602)), ['enable', 'configure']).lab, TC, {});
  assert.deepEqual(r.events.map(e => [e.receiver, e.to]), [['AMP-2', 'clean']]);
});

check(603, { 'the port to the balcony': [S, ...PORT('0/9', TC), 'wait 10m'] }, {
  'the wrong port': [S, ...PORT('0/10', TC), 'wait 10m'], 'the whole switch': [S, ...CONF(TC), 'wait 10m'], 'the balcony switch': [B, ...PORT('0/9', TC), 'wait 10m'], 'the first switch': [...PORT('0/10', TC), 'wait 10m'],
  'a new fault on the way': [S, ...PORT('0/9', TC), F, ...PORT('0/10', 'no ' + TC), 'wait 10m']
});
test('603: the stage is good and the balcony is not; the port list shows why', () => {
  assert.deepEqual(sounds(begin(mission(603))), ['clean', 'clicks', 'clicks']);
  const out = see(603, [S, 'enable', SHOW]).out;
  assert.match(out, /^PTP TC mode\.{36} Enabled\n\nInterface +Configured Mode +Operational Mode\n/);
  assert.deepEqual(out.split('\n').filter(l => / Disabled +Disabled$/.test(l)).map(l => l.split(/ +/)[0]), ['0/9']);
});

check(604, { 'a querier for the sound': [...QUERIER, 'wait 15m'], 'the querier on the other switch': [S, ...CONF('set igmp querier'), ...QUERIER, 'wait 15m'], 'the cure after the clicks began': ['wait 10m', ...QUERIER, 'wait 15m'] }, {
  'the global querier alone, on the other switch': [S, ...CONF('set igmp querier'), 'wait 15m'], 'restarting the devices': ['wait 5m', 'move CLOCK-1 0/1', 'move MIXER-1 0/2', 'move AMP-1 0/3', 'wait 15m'],
  'no snooping for the sound': [...VLAN('no set igmp 30'), S, ...VLAN('no set igmp 30'), 'wait 15m'], 'a new priority': ['setclock CLOCK-1 priority 1', 'wait 15m']
});
test('604: after 260 seconds everybody leads, and the video does not care', () => {
  const calm = see(604, ['wait 259s']).lab, broken = see(604, ['wait 260s']);
  assert.deepEqual([leaders(calm), sounds(calm)], [['CLOCK-1'], ['clean', 'clean', 'clean']]);
  assert.deepEqual([leaders(broken.lab).length, sounds(broken.lab)], [5, ['clicks', 'clicks', 'clicks']]);
  assert.equal(broken.lab.endpoints.find(e => e.name === 'DEC-1').status, 'ok');
  assert.ok(broken.events.every(e => e.at === 260 && e.to === 'clicks') && broken.events.length === 3);
});
test('604: the group table shows the PTP group, and who asked for it', () => {
  const line = see(604, ['enable', 'show igmpsnooping group']).out.split('\n').find(l => l.includes('224.0.1.129') && l.includes('0/3'));
  assert.deepEqual(line.split(/ {2,}/), ['30', '10.30.0.21/02:60:00:00:30:21', '224.0.1.129/01:00:5E:00:01:81', '0/3', 'IGMPv2', '260']);
  assert.equal(mission(604).goals[0].value, '224.0.1.129');
});

const RENT = ['CLOCK-R', 'AMP-R1', 'AMP-R2'], INTO = (list, d) => list.map(n => 'setclock ' + n + ' domain ' + d);
check(605, {
  'domain 0 for all, and a high number for the rented clock': [...INTO(RENT, 0), 'setclock CLOCK-R priority 200', 'wait 10m'], 'the other way round': [...INTO(['CLOCK-1', 'MIXER-1', 'AMP-1', 'AMP-2'], 10), 'setclock CLOCK-1 priority 1', 'wait 10m']
}, {
  'only the domain: now the rented clock leads': [...INTO(RENT, 0), 'wait 10m'], 'only the speakers': [...INTO(RENT.slice(1), 0), 'wait 10m'], 'only the priority': ['setclock CLOCK-1 priority 0', 'setclock CLOCK-R priority 255', 'wait 10m']
});
test('605: two groups, each one exact, and only the rented speakers click', () => {
  const lab = begin(mission(605));
  assert.deepEqual([leaders(lab), sounds(lab)], [['CLOCK-1', 'CLOCK-R'], ['clean', 'clean', 'clicks', 'clicks']]);
  assert.ok(evaluate(lab).clocks.every(c => c.off < 1));
});

const HALL = [H, ...PORT('0/9', 'vlan participation include 30', 'vlan tagging 30')], STAGE = [S, ...CONF(TC)], ASK = [F, ...QUERIER], BOX = p => ['setclock BOX-1 priority ' + p];
const SPARE = [...PORT('0/1', 'shutdown'), 'wait 1m', ...PORT('0/1', 'no shutdown')];
check(606, {
  'all four faults': [...HALL, ...STAGE, ...ASK, ...BOX(128), 'wait 15m'], 'the other order, with clear priorities': ['setclock CLOCK-1 priority 10', 'setclock CLOCK-2 priority 20', ...ASK, ...STAGE, ...HALL, 'wait 16m'],
  'a test of the spare clock in between': [...HALL, ...STAGE, ...ASK, ...BOX(200), ...SPARE, 'wait 15m']
}, {
  'no VLAN for the hall': [...STAGE, ...ASK, ...BOX(128), 'wait 15m'], 'no transparent clock': [...HALL, ...ASK, ...BOX(128), 'wait 15m'], 'no querier': [...HALL, ...STAGE, ...BOX(128), 'wait 15m'],
  'the box still leads': [...HALL, ...STAGE, ...ASK, 'wait 15m'], 'the box is next in line': [...HALL, ...STAGE, ...ASK, 'setclock CLOCK-1 priority 1', 'wait 15m'], 'the box unplugged': [...HALL, ...STAGE, ...ASK, ...PORT('0/2', 'shutdown'), 'wait 15m'],
  'the first clock left off': [...HALL, ...STAGE, ...ASK, ...BOX(128), ...PORT('0/1', 'shutdown'), 'wait 15m']
});
test('606: when the first clock goes, the spare one takes over for all, without a click', () => {
  const lab = see(606, [...HALL, ...STAGE, ...ASK, ...BOX(128), 'wait 1m']).lab;
  assert.deepEqual(leaders(lab), ['CLOCK-1']);
  const gone = play(lab, PORT('0/1', 'shutdown')).lab;
  assert.ok(evaluate(gone).clocks.filter(c => c.name !== 'CLOCK-1').every(c => c.leader === 'CLOCK-2'));
  assert.deepEqual(sounds(gone), ['clean', 'clean', 'clean']);
});
test('606: at the start the hall is silent, the others click', () => assert.deepEqual(sounds(begin(mission(606))), ['clicks', 'clicks', 'silent']));

test('PTP stays in its VLAN, and a device without a link leads only itself', () => {
  const moved = see(601, PORT('0/3', 'vlan pvid 1', 'vlan participation include 1')).lab;
  assert.deepEqual([rows(moved)['AMP-1'].leader, rows(moved)['AMP-1'].sound], ['AMP-1', 'silent']);
  const off = see(601, PORT('0/3', 'shutdown')).lab;
  assert.deepEqual([rows(off)['AMP-1'].leader, rows(off)['AMP-1'].sound], ['AMP-1', 'silent']);
});
test('wrong input for the clock commands is explained', () => {
  const lab = begin(mission(601));
  assert.match(errorOf(lab, 'setclock NOPE priority 1'), /No PTP device called NOPE/);
  assert.match(errorOf(lab, 'setclock REC-1 colour 1'), /priority or domain/);
  assert.match(errorOf(lab, 'setclock REC-1 priority 256'), /0 to 255/);
  assert.match(errorOf(lab, 'setclock REC-1 domain 128'), /0 to 127/);
  assert.match(errorOf(lab, 'setclock REC-1'), /Use it like this/);
  for (const line of ['clocks', 'setclock DEC-1 priority 1']) assert.match(errorOf(begin(mission(302)), line), /no PTP clocks/);
  assert.match(errorOf(play(begin(mission(302)), ['enable']).lab, SHOW), /does not simulate PTP/);
});
test('a saved lab keeps its clocks, and a damaged one is refused', () => {
  const m = mission(606), lab = see(606, [...STAGE, ...BOX(77), 'wait 2m']).lab, copy = JSON.parse(JSON.stringify(lab));
  assert.ok(usableLab(copy, makeLab(m)));
  assert.deepEqual(goals(m, copy), goals(m, lab));
  copy.endpoints[0].ptp = 'x';
  assert.ok(!usableLab(copy, makeLab(m)));
});
test('mistakes in PTP content are reported', () => {
  const bad = change => { const m = mission(606); change(m); return missionProblems(m, data.chapters).join('; '); };
  assert.equal(bad(() => {}), '');
  assert.match(bad(m => { delete m.setup.switches[1].ptp; }), /every switch needs "ptp"/);
  assert.match(bad(m => { m.setup.endpoints[2].plays = 'ENC-1'; }), /must name a PTP device/);
  assert.match(bad(m => { m.goals[0].backup = 'DEC-1'; }), /has no PTP clock/);
});
