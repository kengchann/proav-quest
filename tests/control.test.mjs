// Chapter 9: saved settings, backups, profiles, logs and SNMP. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, errorOf, check, CONF, PORT, states } from './helpers.mjs';
import { runLine } from '../src/engine/cli.js';
import { makeLab, usableLab } from '../src/engine/state.js';
import { evaluate, simulate } from '../src/engine/traffic.js';
import { hasLink } from '../src/engine/reach.js';
import { profileOf, unsaved } from '../src/engine/control.js';
import { missionProblems } from '../scripts/validate.mjs';

const W = 'connect WALL-SW2', F = 'connect FOH-SW1', see = (id, lines) => play(begin(mission(id)), lines);
const SAVE = ['enable', 'write memory', 'exit'], LOAD = ['enable', 'reload'], INTO = (p, vlan, old) => PORT(p, 'vlan participation include ' + vlan, 'vlan pvid ' + vlan, 'vlan participation exclude ' + old).concat('wait 1m');
const COPY = ['enable', 'copy nvram:startup-config nvram:backup-config', 'exit'], BACK = ['enable', 'copy nvram:backup-config nvram:startup-config', 'exit'];
const LONG = ['enable', 'copy system:running-config nvram:startup-config', 'exit'];

const FIX1 = INTO('0/6', 20, 10);
check(901, { 'change, save, restart': [...FIX1, ...SAVE, ...LOAD], 'the long form of saving': [...FIX1, ...LONG, ...LOAD], 'a restart too early, then again': [...FIX1, ...LOAD, ...FIX1, ...SAVE, ...LOAD] }, {
  'no save': [...FIX1, ...LOAD], 'no restart': [...FIX1, ...SAVE], 'saving before the fix': [...SAVE, ...FIX1, ...LOAD], 'a restart alone': LOAD, 'the PVID alone': [...PORT('0/6', 'vlan pvid 20'), ...SAVE, ...LOAD],
  'another change after the save': [...FIX1, ...SAVE, ...LOAD, ...PORT('0/7', 'description Test')]
});
test('901: a restart brings back the saved settings, and everything is dark until then', () => {
  const lab = see(901, FIX1).lab;
  assert.deepEqual(states(lab), ['ok', 'ok']);
  const r = play(lab, LOAD);
  assert.deepEqual(states(r.lab), ['ok', 'none']); assert.equal(r.waited, 90);
  assert.deepEqual(r.events.filter(e => e.receiver === 'DEC-1').map(e => [e.at, e.to]), [[60, 'none'], [150, 'ok']]);
  assert.equal(r.lab.console.mode, 'user');
  assert.match(play(r.lab, ['enable', 'show logging buffered']).out, /Count\.+ 1\n\n<5> 07:32:30 +notice +The switch has started\.$/);
});
test('running-config, startup-config and changes agree', () => {
  const at = (lines, l) => play(see(901, lines).lab, ['enable', l]).out;
  assert.equal(at([], 'show running-config'), at([], 'show startup-config'));
  assert.match(at([], 'changes'), /No difference/);
  assert.match(at(FIX1, 'show running-config'), /interface 0\/6\nvlan pvid 20\nvlan participation exclude 1\nvlan participation include 20\nexit\n/);
  assert.match(at(FIX1, 'show startup-config'), /interface 0\/6\nvlan pvid 10\n/);
  assert.equal(at(FIX1, 'changes'), 'Only in running-config (a restart loses this):\n  interface 0/6: vlan pvid 20\n  interface 0/6: vlan participation include 20\nOnly in startup-config (a restart brings this back):\n  interface 0/6: vlan pvid 10\n  interface 0/6: vlan participation include 10');
  assert.equal(at([], 'show running-config interface 0/9'), 'interface 0/9\nexit');
  assert.match(errorOf(see(901, ['enable']).lab, 'show backup-config'), /no backup-config/); assert.match(errorOf(see(901, ['enable']).lab, 'copy nvram:backup-config nvram:startup-config'), /no backup-config/);
});
test('typing the running configuration into an empty switch gives the same settings', () => {
  for (const id of [901, 903, 905, 906]) {
    const m = mission(id), from = begin(m), name = from.console.sw, text = play(from, ['enable', 'show running-config']).out;
    const empty = structuredClone(m); empty.setup.switches[0] = { ...empty.setup.switches[0], vlans: {}, access: {}, portConfig: {}, mon: {}, igmp: { global: false, vlans: {}, querier: { global: false, address: '0.0.0.0', interval: 60, vlans: [] } } };
    const lines = text.split('\n').filter(l => l[0] !== '!').flatMap(l => /^vlan [\d,]+$/.test(l) ? l.slice(5).split(',').map(v => 'vlan ' + v) : [l]);
    assert.equal(play(simulate(makeLab(empty)).lab, ['enable', ...lines, 'show running-config']).out, text, id + ' ' + name);
  }
});

const FIX2 = INTO('0/8', 20, 10);
check(902, { 'save, copy, change, save': [...SAVE, ...COPY, ...FIX2, ...SAVE] }, {
  'a copy without a save': [...COPY, ...FIX2, ...SAVE], 'a copy after the change': [...FIX2, ...SAVE, ...COPY], 'no backup': [...FIX2, ...SAVE], 'no save at the end': [...SAVE, ...COPY, ...FIX2],
  'a second copy at the end': [...SAVE, ...COPY, ...FIX2, ...SAVE, ...COPY], 'the change taken back': [...SAVE, ...COPY, ...FIX2, ...BACK, ...LOAD]
});
test('902: the backup brings the old state back', () => {
  const lab = see(902, [...SAVE, ...COPY, ...FIX2, ...SAVE]).lab;
  assert.deepEqual(states(lab), ['ok', 'ok', 'ok']);
  assert.deepEqual(states(play(lab, [...BACK, ...LOAD]).lab), ['ok', 'ok', 'none']);
});

const FIX3 = INTO('0/3', 20, 10);
check(903, { 'only the wrong change': [...FIX3, ...SAVE], 'a restart, then the panel again': [...LOAD, ...INTO('0/9', 10, 1), ...SAVE] }, {
  'a restart alone': LOAD, 'no save': FIX3, 'the panel in the video VLAN': [...FIX3, ...INTO('0/9', 20, 10), ...SAVE], 'the screen on another port': ['move DEC-1 0/6', ...SAVE], 'only saving': SAVE
});
test('903: the answer is the port of the dark screen, and three ports are different', () => {
  const m = mission(903), lab = begin(m), dark = evaluate(lab).streams.filter(s => s.status !== 'ok').map(s => s.receiver);
  assert.deepEqual(dark, ['DEC-1']);
  assert.equal(m.goals.find(g => g.type === 'answer').value, lab.endpoints.find(e => e.name === dark[0]).port);
  assert.deepEqual([...new Set(play(lab, ['changes']).out.match(/0\/\d+/g))].sort(), ['0/3', '0/4', '0/9']);
});

const VIDEO = 'profile Video 0/1-0/4', CTRL = 'profile Control 0/5-0/6';
const HAND = [...CONF('interface 0/1-0/4', 'vlan participation include 20', 'vlan pvid 20', 'vlan participation exclude 1', 'exit', 'interface 0/5-0/6', 'vlan participation include 10', 'vlan pvid 10', 'vlan participation exclude 1', 'exit', 'set igmp'), 'enable', 'vlan database', 'set igmp 20', 'exit', 'exit', 'wait 1m'];
check(904, { 'the two profiles': [W, VIDEO, CTRL, ...SAVE], 'a list of ports': [W, 'profile video 0/1,0/2,0/3-0/4', 'profile control 0/5,0/6', ...SAVE], 'the same settings by hand': [W, ...HAND, ...SAVE] }, {
  'no save': [W, VIDEO, CTRL], 'the wrong switch': [VIDEO, CTRL, ...SAVE], 'the link too': [W, 'profile Video 0/1-0/4,0/10', CTRL, ...SAVE], 'Video everywhere': [W, 'profile Video 0/1-0/6', ...SAVE], 'only the displays': [W, VIDEO, ...SAVE]
});
test('904: a profile writes normal settings, and explains what it cannot do', () => {
  const lab = see(904, [W, VIDEO]).lab, sw = lab.switches['WALL-SW2'];
  assert.equal(profileOf(lab, 'WALL-SW2', '0/1').name, 'Video'); assert.equal(profileOf(lab, 'WALL-SW2', '0/5'), null); assert.equal(unsaved(sw), true);
  assert.match(play(lab, ['enable', 'show running-config']).out, /set igmp 20\nset igmp fast-leave 20\nset igmp querier 20/);
  assert.match(errorOf(lab, 'profile Dante 0/1'), /Here: Video, Control/); assert.match(errorOf(lab, 'profile Video 0/99'), /no port 0\/99/); assert.match(errorOf(begin(mission(901)), VIDEO), /no control page/);
});

const LOGS = ['logging host 10.10.0.50 ipv4 514 5', 'logging syslog'], SNMP = ['snmp-server community meridian-ro ro', 'no snmp-server community public', 'snmp-server host 10.10.0.50 traps version 2 meridian-ro'];
check(905, { 'everything': [...CONF(...LOGS, ...SNMP), ...SAVE], 'names for the severity': [...CONF('logging host 10.10.0.50 ipv4 514 notice', 'logging syslog', ...SNMP), ...SAVE], 'more messages than needed': [...CONF('logging host 10.10.0.50 ipv4 514 7', 'logging syslog', ...SNMP), ...SAVE] }, {
  'the default severity': [...CONF('logging host 10.10.0.50 ipv4', 'logging syslog', ...SNMP), ...SAVE], 'no syslog': [...CONF(LOGS[0], ...SNMP), ...SAVE], 'public still there': [...CONF(...LOGS, SNMP[0], SNMP[2]), ...SAVE], 'no traps': [...CONF(...LOGS, SNMP[0], SNMP[1]), ...SAVE],
  'public may only read': [...CONF(...LOGS, ...SNMP, 'snmp-server community public ro'), ...SAVE], 'write access': [...CONF(...LOGS, ...SNMP, 'snmp-server community meridian-ro rw'), ...SAVE], 'no save': CONF(...LOGS, ...SNMP), 'a wrong port': [...CONF('logging host 10.10.0.50 ipv4 162 5', 'logging syslog', ...SNMP), ...SAVE], 'the server unplugged': [...CONF(...LOGS, ...SNMP), ...PORT('0/9', 'shutdown'), ...SAVE]
});
test('905: the log names the port that the answer wants', () => {
  const m = mission(905), down = play(begin(m), ['enable', 'show logging buffered | include Down']).out.split('\n');
  assert.equal(down.length, 3); assert.ok(down.every(l => l.endsWith(' ' + m.goals[0].value)));
});
test('905: the lists of hosts and communities', () => {
  const lab = play(see(905, ['enable', 'configure', ...LOGS, ...SNMP]).lab, ['exit']).lab;
  assert.match(play(lab, ['show logging hosts']).out, /^1 +10\.10\.0\.50 +notice +514 +Active +udp$/m);
  assert.match(play(lab, ['show snmp']).out, /^meridian-ro +Read only/m); assert.doesNotMatch(play(lab, ['show snmp']).out, /public/);
  const conf = play(lab, ['configure']).lab;
  assert.match(errorOf(conf, 'no snmp-server community public'), /no community public/); assert.match(errorOf(conf, 'logging host remove 2'), /no logging host 2/); errorOf(conf, 'logging host 10.10.0.50 ipv4 514 9');
  assert.equal(play(conf, ['logging host remove 1', 'exit', 'show logging hosts']).out.split('\n').length, 2);
});

const LOG6 = CONF(...LOGS), P7 = 'profile Control 0/7';
check(906, { 'the backup, then what is newer': [W, ...BACK, ...LOAD, P7, ...LOG6, ...SAVE, 'wait 5m'], 'repairing by hand': [W, 'profile Video 0/1-0/4', P7, ...PORT('0/10', 'vlan participation include 20', 'vlan tagging 20'), ...LOG6, ...SAVE, 'wait 7m'] }, {
  'only the backup': [W, ...BACK, ...LOAD, 'wait 5m'], 'a restart without the backup': [W, ...LOAD, P7, ...LOG6, ...SAVE, 'wait 5m'], 'the backup without a restart': [W, ...BACK, P7, ...LOG6, ...SAVE, 'wait 5m'], 'the panel forgotten': [W, ...BACK, ...LOAD, ...LOG6, ...SAVE, 'wait 5m'],
  'the log only on the other switch': [W, ...BACK, ...LOAD, P7, ...SAVE, F, ...LOG6, 'wait 5m'], 'the additions before the restart': [W, P7, ...LOG6, ...BACK, ...LOAD, 'wait 5m'], 'no save': [W, ...BACK, ...LOAD, P7, ...LOG6, 'wait 5m'], 'the link forgotten': [W, 'profile Video 0/1-0/4', P7, ...LOG6, ...SAVE, 'wait 5m']
});
test('906: while the other switch restarts, the link is down on both sides', () => {
  const lab = see(906, [W, ...BACK, 'enable']).lab, mid = simulate({ ...runLine(lab, 'reload', {}).lab }).lab;
  assert.ok(mid.endpoints.every(e => hasLink(mid, e)));
  const half = structuredClone(mid); half.switches['WALL-SW2'].back = half.now + 60;
  assert.ok(!hasLink(half, half.endpoints.find(e => e.name === 'DEC-1')));
  assert.match(play(half, [F, 'enable', 'show port all']).out, /^0\/10 .* Down /m);
});

test('chapter 9: a saved lab is used again, and a damaged one is not', () => {
  for (const m of data.missions.filter(x => x.chapter === 'control-room')) {
    const lab = play(begin(m), m.setup.profiles ? [W, VIDEO, ...SAVE] : [...SAVE, ...COPY, ...CONF(...LOGS)]).lab;
    assert.ok(usableLab(lab, makeLab(m)), m.id);
    for (const hurt of [l => { delete l.switches['FOH-SW1'].files; }, l => { l.switches['FOH-SW1'].files.startup = {}; }, l => { l.switches['FOH-SW1'].files.startup.ports = {}; }, l => { l.switches['FOH-SW1'].files.startup.ports['0/1'] = null; }, l => { l.switches['FOH-SW1'].files.backup = { ports: 5 }; }, l => { l.switches['FOH-SW1'].back = 'x'; }, l => { delete l.switches['FOH-SW1'].mon; }]) {
      const bad = structuredClone(lab); hurt(bad);
      assert.ok(!usableLab(bad, makeLab(m)), m.id + ' ' + hurt);
    }
  }
});
test('the older missions say that they have no files and no control page', () => {
  const lab = play(begin(mission(302)), ['enable']).lab;
  for (const l of ['write memory', 'reload', 'show running-config', 'show snmp', 'changes']) assert.match(errorOf(lab, l), /does not simulate configuration files/);
});
test('the content check finds mistakes in files, profiles and monitoring', () => {
  const broken = (id, change) => { const m = mission(id); change(m); return missionProblems(m, data.chapters).join(' '); };
  assert.match(broken(904, m => { m.goals[0].profile = 'Sound'; }), /profile Sound, which does not exist/);
  assert.match(broken(904, m => { m.setup.profiles[0].vlan = 77; }), /a VLAN that every switch has/);
  assert.match(broken(905, m => { m.goals[1].ip = '10.10.0.51'; }), /a server with the address 10\.10\.0\.51/);
  assert.match(broken(901, m => { delete m.setup.switches[0].files; }), /needs a switch with "files"/);
});
