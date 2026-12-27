// Chapters 1 and 2: the right fixes pass, near misses and shortcuts do not, and the evidence is there to find.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mission, begin, play, goals, states, errorOf, check, VLAN, CONF, PORT } from './helpers.mjs';
import { runLine } from '../src/engine/cli.js';

const see = (id, lines) => play(begin(mission(id)), lines);
const line = (id, lines, text) => see(id, lines).out.split('\n').filter(l => l.includes(text)).map(l => l.trim().split(/ {2,}/));
const host = (port, vlan, ...old) => PORT(port, 'vlan participation include ' + vlan, 'vlan pvid ' + vlan, ...old.map(v => 'vlan participation exclude ' + v));
const trunk = vlan => PORT('0/10', 'vlan participation include ' + vlan, 'vlan tagging ' + vlan);

check(101, { 'enable': ['enable'], 'a deeper mode': ['enable', 'configure'] }, { 'going back out': ['enable', 'exit'] });
test('101: both answers are on the screen', () => {
  const [, name, version] = mission(101).goals.map(g => g.value), { out } = see(101, ['enable', 'show version']);
  assert.equal(begin(mission(101)).console.sw, name);
  assert.ok(out.includes(version));
  errorOf(begin(mission(101)), 'show version');       // not at the > prompt
});

check(102, { 'a description': PORT('0/9', 'description Projector'), 'a description in quotes': PORT('0/9', 'description "Ballroom projector"') }, {
  'the port of the other projector': PORT('0/7', 'description Projector'), 'a word that says nothing': PORT('0/9', 'description cable')
});
test('102: the MAC table gives the port, and only the full address does', () => {
  assert.deepEqual(line(102, ['enable', 'show mac-addr-table'], '4A:C7')[0].slice(0, 3), ['1', '02:10:00:00:4A:C7', '0/9']);
  assert.equal(line(102, ['enable', 'show mac-addr-table'], '4A').length, 6);
  assert.match(see(102, [...PORT('0/9', 'description "Ballroom projector"'), 'enable', 'show port description 0/9']).out, /Description\.+ Ballroom projector$/);
});

check(103, { 'no shutdown': PORT('0/7', 'no shutdown') }, {
  'opening every port': PORT('0/1-0/12', 'no shutdown'), 'opening one lobby socket too': [...PORT('0/7', 'no shutdown'), ...PORT('0/9', 'no shutdown')],
  'another port': PORT('0/8', 'no shutdown'), 'moving the cable': ['move STAGEBOX-1 0/8'], 'plugging it in again': ['move STAGEBOX-1 0/7'],
  'only a VLAN setting': PORT('0/7', 'vlan pvid 1'), 'turning it off again': PORT('0/7', 'no shutdown', 'shutdown')
});
test('103: the port list tells off from empty', () => {
  assert.deepEqual(line(103, ['enable', 'show port all'], '0/7')[0].slice(0, 4), ['0/7', 'Disable', 'Auto', 'Down']);
  assert.deepEqual(line(103, ['enable', 'show port all'], '0/8')[0].slice(0, 4), ['0/8', 'Enable', 'Auto', 'Down']);
  assert.match(see(103, ['ping 10.10.0.32']).out, /100% packet loss/);
});

check(104, {
  'a higher limit': [...PORT('0/4', 'poe power limit user-defined 20000'), 'wait 30m'], 'exactly enough': [...PORT('0/4', 'poe power limit user-defined 19500'), 'wait 30m'],
  'the default limit': [...PORT('0/4', 'no poe power limit'), 'wait 30m'], 'a class-based limit': [...PORT('0/4', 'poe power limit class-based'), 'wait 1h'],
  'a fix after the fault': ['wait 1h', ...PORT('0/4', 'poe power limit user-defined 25000')]
}, {
  'one milliwatt too little': [...PORT('0/4', 'poe power limit user-defined 19499'), 'wait 30m'], 'the fix without the test': PORT('0/4', 'poe power limit user-defined 25000'),
  'the other camera': [...PORT('0/5', 'poe power limit user-defined 25000'), 'wait 30m'], 'a restart of the power': ['wait 30m', ...PORT('0/4', 'poe reset')],
  'power off and on': ['wait 30m', ...PORT('0/4', 'no poe', 'poe')], 'the port off and on': ['wait 30m', ...PORT('0/4', 'shutdown', 'no shutdown')]
});
test('104: the camera goes off at eight sharp, and the switch says why', () => {
  const lab = begin(mission(104)), r = runLine(lab, 'wait 2h', {});
  assert.deepEqual(r.events, [{ at: 1800, receiver: 'CAM-1', from: 'on', to: 'off' }]);
  assert.deepEqual(line(104, ['enable', 'show poe port info 0/4'], '0/4')[0], ['0/4', 'Yes', '15000', '4', '9000', '167', '54', 'Delivering Power', 'No Error']);
  assert.deepEqual(line(104, ['wait 30m', 'enable', 'show poe port info all'], '0/4')[0], ['0/4', 'Yes', '15000', 'Unknown', '0', '0', '0', 'Other Fault', 'Overload']);
  assert.deepEqual(line(104, ['wait 30m', 'enable', 'show poe port info all'], '0/5')[0].slice(4, 8), ['19500', '361', '54', 'Delivering Power']);
  assert.match(see(104, ['wait 30m', 'streams']).out, /CAM-1 .*no link\nCAM-2 .*working normally/);
  for (const bad of ['2999', '32001']) errorOf(play(lab, ['enable', 'configure', 'interface 0/4']).lab, 'poe power limit user-defined ' + bad);
});

const LABELS = [...PORT('0/8', 'description server'), ...PORT('0/3', 'description projector'), ...PORT('0/6', 'description panel'), ...PORT('0/10', 'description STAGE-SW2')];
check(105, { 'power and labels': [...PORT('0/6', 'poe'), ...LABELS] }, {
  'labels without the repair': LABELS, 'the repair without labels': PORT('0/6', 'poe'), 'no shutdown instead of power': [...PORT('0/6', 'no shutdown'), ...LABELS],
  'one label with every word on every port': [...PORT('0/6', 'poe'), ...PORT('0/1-0/12', 'description "server projector panel stage-sw2"')],
  'server and projector mixed up': [...PORT('0/6', 'poe'), ...LABELS, ...PORT('0/8', 'description projector'), ...PORT('0/3', 'description server')],
  'the panel in another port': ['move PANEL-1 0/1', ...LABELS, ...PORT('0/1', 'description panel')]
});
test('105: four lists, four answers', () => {
  const table = text => line(105, ['enable', 'show mac-addr-table'], text);
  assert.deepEqual([table('5E:0B')[0][2], table('5E:B0')[0][2], table('E5:0B').length], ['0/8', '0/3', 0]);
  assert.deepEqual(line(105, ['enable', 'show poe port info all'], 'Disabled').map(r => r[0]), ['0/6']);
  assert.deepEqual(line(105, ['enable', 'show lldp remote-device all'], 'STAGE-SW2'), [['0/10', '1', '02:10:00:00:AA:02', '0/1', 'STAGE-SW2']]);
  assert.equal(see(105, [...PORT('0/6', 'poe'), 'enable', 'show mac-addr-table | include E5:0B']).out.split('\n').length, 1);
});

check(201, {
  'membership and PVID': [...VLAN('vlan 20'), ...host('0/1', 20), ...host('0/5', 20)], 'the same, and out of VLAN 1': [...VLAN('vlan 20'), ...host('0/1', 20, 1), ...host('0/5', 20, 1)]
}, {
  'an empty VLAN': VLAN('vlan 20'), 'membership only': [...VLAN('vlan 20'), ...PORT('0/1', 'vlan participation include 20'), ...PORT('0/5', 'vlan participation include 20')],
  'PVID only': [...VLAN('vlan 20'), ...PORT('0/1', 'vlan pvid 20'), ...PORT('0/5', 'vlan pvid 20')], 'the encoder only': [...VLAN('vlan 20'), ...host('0/1', 20)],
  'the whole switch': [...VLAN('vlan 20'), ...host('0/1-0/10', 20)], 'another number': [...VLAN('vlan 30'), ...host('0/1', 30), ...host('0/5', 30)],
  'tags for a device': [...VLAN('vlan 20'), ...host('0/1', 20), ...host('0/5', 20), ...PORT('0/5', 'vlan tagging 20')], 'the office unplugged': [...VLAN('vlan 20'), ...PORT('0/7-0/8', 'shutdown')]
});
test('201: the office suffers before, and not after', () => {
  assert.match(see(201, ['streams']).out, /OFFICE-1 .*crawling/);
  assert.match(see(201, [...VLAN('vlan 20'), ...host('0/1', 20), ...host('0/5', 20), 'streams']).out, /DEC-1 .*playing\nOFFICE-1 .*working normally/);
});

check(202, { 'the PVID': [...PORT('0/6', 'vlan pvid 20'), 'wait 6m'], 'a working port': ['move DEC-2 0/4', 'wait 6m'] }, {
  'only waiting': ['wait 1h'], 'the PVID without the wait': PORT('0/6', 'vlan pvid 20'), 'the membership again': [...PORT('0/6', 'vlan participation include 20'), 'wait 6m'],
  'a tag': [...PORT('0/6', 'vlan tagging 20'), 'wait 6m'], 'the PVID and a tag': [...PORT('0/6', 'vlan pvid 20', 'vlan tagging 20'), 'wait 6m'], 'the PVID of another port': [...PORT('0/7', 'vlan pvid 20'), 'wait 6m'],
  'leaving VLAN 1 without the PVID': [...PORT('0/6', 'vlan participation exclude 1'), 'wait 6m'], 'the office in the video VLAN too': [...host('0/6', 20), ...host('0/8', 20), 'wait 6m']
});
test('202: show vlan looks right, the PVID and the MAC table do not', () => {
  assert.deepEqual(line(202, ['show vlan 20'], '0/6')[0].slice(1, 3), ['Include', 'Include']);
  assert.deepEqual(line(202, ['show vlan port all'], '0/6')[0].slice(1, 3), ['1', '1']);
  assert.equal(line(202, ['enable', 'show mac-addr-table'], '00:22')[0][0], '1');
  assert.deepEqual(states(see(202, []).lab), ['ok', 'none']);
  assert.deepEqual(states(see(202, [...PORT('0/6', 'vlan pvid 20'), 'wait 1m']).lab), ['ok', 'ok']);
});

const FAR = 'connect STAGE-SW2';
check(203, { 'both ends': [...trunk(20), FAR, ...trunk(20), 'wait 6m'], 'the other order': [FAR, ...trunk(20), 'connect RACK-SW1', ...PORT('0/10', 'vlan tagging 20'), 'wait 6m'] }, {
  'one end only': [...trunk(20), 'wait 6m'], 'the far end only': [FAR, ...trunk(20), 'wait 6m'], 'no tag on one side': [...trunk(20), FAR, ...PORT('0/10', 'vlan participation include 20'), 'wait 6m'],
  'the uplink in VLAN 20 without a tag': [...PORT('0/10', 'vlan pvid 20'), FAR, ...PORT('0/10', 'vlan participation include 20', 'vlan pvid 20'), 'wait 6m'],
  'the panel cut off': [...trunk(20), ...PORT('0/10', 'vlan participation exclude 1'), FAR, ...trunk(20), 'wait 6m'], 'the fix without the wait': [...trunk(20), FAR, ...trunk(20)]
});
test('203: the panel answers, the decoder shows nothing', () => {
  assert.match(see(203, ['ping 10.10.0.41']).out, / 0% packet loss/);
  assert.deepEqual(states(see(203, ['wait 10m']).lab), ['ok', 'none']);
  assert.equal(line(203, ['show vlan 20'], '0/10')[0].at(-1), 'Untagged');
  assert.equal(line(203, [FAR, 'show vlan 20'], '0/10')[0][1], 'Exclude');
});

check(204, { 'both sockets': [...PORT('0/7-0/8', 'vlan pvid 50', 'vlan participation exclude 20'), 'wait 6m'], 'one after the other': [...host('0/8', 50, 20), ...host('0/7', 50, 20), 'wait 6m'] }, {
  'the PVID only': [...PORT('0/7-0/8', 'vlan pvid 50'), 'wait 6m'], 'the used socket only': [...host('0/8', 50, 20), 'wait 6m'], 'only taking VLAN 20 away': [...PORT('0/7-0/8', 'vlan participation exclude 20'), 'wait 6m'],
  'turning the lobby off': [...PORT('0/7-0/8', 'shutdown'), 'wait 6m'], 'every port to the guests': [...host('0/1-0/8', 50, 20), 'wait 6m'], 'VLAN 1 instead': [...host('0/7-0/8', 1, 20), 'wait 6m'],
  'the guest in the back': ['move GUEST-1 0/9', 'wait 6m']
});
test('204: the guest answers before, and not after', () => {
  assert.match(see(204, ['ping 10.20.0.88']).out, / 0% packet loss/);
  assert.match(see(204, [...host('0/7-0/8', 50, 20), 'ping 10.20.0.88']).out, /100% packet loss/);
});

const AUDIO = [...host('0/3', 30, 1), ...trunk(30)], CONTROL = [...host('0/5', 40, 1, 20), ...trunk(40)];
const ALL = ['connect RACK-SW1', ...VLAN('vlan 40'), ...AUDIO, ...CONTROL, FAR, ...VLAN('vlan 30'), ...AUDIO, ...CONTROL];
check(205, { 'the whole plan': [...ALL, 'wait 10m'] }, {
  'the plan without the wait': ALL, 'one switch only': [...VLAN('vlan 40'), ...AUDIO, ...CONTROL, 'wait 10m'], 'an uplink without control': [...ALL, ...PORT('0/10', 'no vlan tagging 40'), 'wait 10m'],
  'the mixer still in VLAN 1': [...ALL, 'connect RACK-SW1', ...PORT('0/3', 'vlan participation include 1'), 'wait 10m'], 'the panel still hears video': [...ALL, ...PORT('0/5', 'vlan participation include 20'), 'wait 10m'],
  'the video uplink lost': [...ALL, ...PORT('0/10', 'vlan participation exclude 20'), 'wait 10m']
});
test('205: each VLAN gets its own tick', () => {
  const m = mission(205), after = lines => goals(m, see(205, lines).lab);
  assert.deepEqual(after([]), [false, false, false, false]);
  assert.deepEqual(after([...AUDIO, FAR, ...VLAN('vlan 30'), ...AUDIO]), [false, true, false, false]);
  assert.deepEqual(after([FAR, ...PORT('0/5', 'vlan participation exclude 20', 'vlan pvid 1')]), [true, false, false, false]);
});

test('the last hint is enough to finish the mission', () => {
  for (const id of [102, 103, 104, 202, 204]) {            // the others describe a pattern to repeat
    const m = mission(id), typed = [...m.hints[2].matchAll(/`([^`]+)`/g)].map(x => x[1]).filter(x => !/^(submit|exit|show|ping|enable)/.test(x));
    assert.ok(goals(m, see(id, ['enable', ...typed]).lab).every(Boolean), id + ': ' + typed.join(', '));
  }
});
