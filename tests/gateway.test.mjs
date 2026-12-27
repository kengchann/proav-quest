// Chapter 5: routing between VLANs, DHCP and multicast routing. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mission, begin, play, goals, states, errorOf, check, CONF, PORT, VLAN } from './helpers.mjs';
import { makeLab, usableLab } from '../src/engine/state.js';
import { runLine } from '../src/engine/cli.js';
import { rangeOf, sameNet, isHost, maskOf, maskBits, ipText } from '../src/engine/ip.js';

const see = (id, lines) => play(begin(mission(id)), lines);
const FACE = (v, ...l) => CONF('interface vlan ' + v, ...l, 'exit'), POOL = (...l) => CONF('ip dhcp pool CONF', ...l, 'exit');
const ip = (lab, name) => lab.endpoints.find(e => e.name === name).ip;
const CORE = 'connect CORE-SW1', WING = 'connect CONF-SW2', M = '255.255.255.0';

test('address maths', () => {
  assert.deepEqual(rangeOf('10.40.0.200', '255.255.255.128').map(ipText), ['10.40.0.128', '10.40.0.255']);
  assert.deepEqual([sameNet('10.40.0.5', '10.40.1.5', M), sameNet('10.40.0.5', '10.40.1.5', '255.255.254.0'), sameNet('', '10.40.0.1', M)], [false, true, false]);
  assert.deepEqual([isHost('10.40.0.0', M), isHost('10.40.0.255', M), isHost('10.40.0.254', M)], [false, false, true]);
  assert.deepEqual([maskOf(24), maskBits(M), maskOf(31), maskBits('255.255.254.0')], [M, 24, '255.255.255.254', 23]);
});

const V40 = [...VLAN('vlan routing 40'), ...FACE(40, 'ip address 10.40.0.1 ' + M)], ON = CONF('ip routing');
check(501, { 'routing and an address': [...ON, ...V40], 'the interface made with routing, and /24': [...FACE(40, 'routing', 'ip address 10.40.0.1 /24'), ...ON] }, {
  'an address but no routing': V40, 'routing only': ON, 'the interface without an address': [...ON, ...VLAN('vlan routing 40')], 'an address without the interface': [...ON, ...FACE(40, 'ip address 10.40.0.1 ' + M)],
  'the wrong address': [...ON, ...VLAN('vlan routing 40'), ...FACE(40, 'ip address 10.40.0.2 ' + M)], 'the projector moved into VLAN 30': [...PORT('0/5', 'vlan pvid 30', 'vlan participation include 30'), 'setip PROJ-1 10.30.0.21 ' + M + ' 10.30.0.1', ...ON],
  'the door open for guests too': [...ON, ...V40, ...VLAN('vlan routing 50'), ...FACE(50, 'ip address 10.50.0.1 ' + M)]
});
test('501: what the switch shows before and after', () => {
  assert.match(see(501, ['show ip interface brief']).out, /^vlan 30 +Down +10\.30\.0\.1 +255\.255\.255\.0 +Manual$/m);
  assert.equal(see(501, ['show ip route']).out, 'Route Codes: R - RIP Derived, C - Connected, S - Static');
  assert.match(see(501, [...ON, ...V40, 'show ip route']).out, /\nC 10\.30\.0\.0\/24 \[0\/1\] directly connected, vlan 30\nC 10\.40\.0\.0\/24 \[0\/1\] directly connected, vlan 40$/);
  assert.match(see(501, ['streams']).out, /PANEL-1 .*cannot reach PROJ-1/);
  assert.match(see(501, [...ON, ...V40, 'streams']).out, /PANEL-1 .*working normally/);
  assert.match(see(501, [...ON, ...V40, 'test PANEL-1 10.40.0.1']).out, /4 received/);
});

const AMP = 'setip AMP-1 10.40.0.11 ' + M + ' 10.40.0.1', CAM = 'setip CAM-1 10.40.0.200 ' + M + ' 10.40.0.1';
check(502, { 'both devices': [AMP, CAM], 'another free address for the camera': [AMP, 'setip CAM-1 10.40.0.50 ' + M + ' 10.40.0.1'] }, {
  'the amplifier only': [AMP], 'the camera only': [CAM], 'the switch takes the old address': [...FACE(40, 'ip address 10.40.0.254 ' + M), CAM], 'a mask that is too big': ['setip AMP-1 10.40.0.11 255.255.0.0 10.40.0.1', CAM, 'setip AMP-1 10.40.0.11 255.0.0.0 10.40.0.1'],
  'the amplifier in the server VLAN': [CAM, ...PORT('0/5', 'vlan pvid 30', 'vlan participation include 30'), 'setip AMP-1 10.30.0.11 ' + M + ' 10.30.0.1']
});
test('502: neighbours answer, others do not', () => {
  assert.match(see(502, ['test PROJ-1 AMP-1']).out, /4 received/);
  assert.match(see(502, ['test SRV-1 AMP-1']).out, /0 received/);
  assert.match(see(502, ['test CAM-1 10.40.0.1']).out, /0 received/);
  assert.match(errorOf(see(502, []).lab, 'setip AMP-1 10.40.0.10 ' + M + ' 10.40.0.1'), /already belongs to PROJ-1/);
  assert.match(errorOf(see(502, []).lab, 'setip AMP-1 10.40.0.255 ' + M + ' 10.40.0.1'), /first or the last/);
});

const KEEP = CONF('ip dhcp excluded-address 10.40.0.1 10.40.0.20'), NET = 'network 10.40.0.0 ' + M, GW = 'default-router 10.40.0.1', SRV = CONF('service dhcp'), AGAIN = ['renew SHARE-1', 'renew SHARE-2'];
check(503, { 'everything in order': [...KEEP, ...POOL(NET, GW), ...SRV], 'the server first, then a new try': [...POOL(NET), ...SRV, ...KEEP, ...POOL(GW), ...AGAIN] }, {
  'the server is off': [...KEEP, ...POOL(NET, GW)], 'no gateway in the pool': [...KEEP, ...POOL(NET), ...SRV], 'the fixed addresses not kept back': [...POOL(NET, GW), ...SRV], 'kept back too late': [...POOL(NET, GW), ...SRV, ...KEEP],
  'a pool for another network': [...KEEP, ...POOL('network 10.30.0.0 ' + M, GW), ...SRV], 'the wrong gateway': [...KEEP, ...POOL(NET, 'default-router 10.40.0.254'), ...SRV], 'addresses set by hand': ['setip SHARE-1 10.40.0.31 ' + M + ' 10.40.0.1', 'setip SHARE-2 10.40.0.32 ' + M + ' 10.40.0.1'],
  'every address kept back': [...CONF('ip dhcp excluded-address 10.40.0.1 10.40.0.254'), ...POOL(NET, GW), ...SRV]
});
test('503: addresses in order, never one that is in use', () => {
  const done = see(503, [...KEEP, ...POOL(NET, GW), ...SRV]);
  assert.deepEqual(['SHARE-1', 'SHARE-2'].map(n => ip(done.lab, n)), ['10.40.0.21', '10.40.0.22']);
  assert.match(play(done.lab, ['show ip dhcp binding']).out, /10\.40\.0\.21 .*Automatic\n10\.40\.0\.22/);
  const all = see(503, ['setip PROJ-1 10.40.0.2 ' + M + ' 10.40.0.1', ...POOL(NET, GW), ...SRV]).lab;
  assert.deepEqual(['SHARE-1', 'SHARE-2'].map(n => ip(all, n)), ['10.40.0.3', '10.40.0.4']);
  const r = runLine(play(see(503, [...KEEP, ...POOL(NET, GW)]).lab, ['enable', 'configure']).lab, 'service dhcp', {});
  assert.deepEqual(r.events.map(e => e.to), ['note', 'note']);
  assert.match(see(503, ['streams']).out, /SHARE-1 .*no IP address/);
});

const HELP = FACE(40, 'ip helper-address 10.10.0.5 dhcp'), RELAY = CONF('ip helper enable');
check(504, { 'relay on, right server': [...RELAY, ...HELP], 'the server for all VLANs': [...RELAY, ...CONF('ip helper-address 10.10.0.5 dhcp')], 'the old server removed': [...HELP, ...FACE(40, 'no ip helper-address 10.10.0.50 dhcp'), ...RELAY] }, {
  'relay on only': RELAY, 'the right server, relay off': HELP, 'helper on the VLAN of the server': [...RELAY, ...FACE(10, 'ip helper-address 10.10.0.5 dhcp')], 'a second DHCP server': [...POOL(NET, GW), ...SRV],
  'addresses set by hand': ['setip PANEL-1 10.40.0.31 ' + M + ' 10.40.0.1', 'setip SHARE-1 10.40.0.32 ' + M + ' 10.40.0.1'], 'routing off again': [...RELAY, ...HELP, ...CONF('no ip routing')]
});
test('504: the server takes the range of the VLAN that asked', () => {
  const { lab } = see(504, [...RELAY, ...HELP]);
  assert.deepEqual(['PANEL-1', 'SHARE-1'].map(n => ip(lab, n)), ['10.40.0.100', '10.40.0.101']);
  assert.match(see(504, ['enable', 'show ip helper-address']).out, /^IP helper is disabled[^]*vlan 40 +dhcp +No +10\.10\.0\.50$/);
  assert.match(see(504, ['ping 10.10.0.5']).out, / 0% packet loss/);
  assert.match(see(504, ['ping 10.10.0.50']).out, /100% packet loss/);
});

const G3 = CONF('ip multicast', 'ip pim dense', 'ip igmp'), P20 = FACE(20, 'ip pim'), P40 = FACE(40, 'ip pim', 'ip igmp');
check(505, { 'PIM on both VLANs, IGMP at the display': [...G3, ...P20, ...P40, 'wait 6m'], 'IGMP on both too': [...P40, ...FACE(20, 'ip pim', 'ip igmp'), ...G3, 'wait 6m'] }, {
  'no PIM at the encoder': [...G3, ...P40, 'wait 6m'], 'no PIM at the display': [...G3, ...P20, ...FACE(40, 'ip igmp'), 'wait 6m'], 'no IGMP at the display': [...G3, ...P20, ...FACE(40, 'ip pim'), 'wait 6m'],
  'no multicast forwarding': [...CONF('ip pim dense', 'ip igmp'), ...P20, ...P40, 'wait 6m'], 'no PIM mode': [...CONF('ip multicast', 'ip igmp'), ...P20, ...P40, 'wait 6m'], 'no IGMP for the switch': [...CONF('ip multicast', 'ip pim dense'), ...P20, ...P40, 'wait 6m'],
  'the display in the video VLAN': [WING, ...PORT('0/2', 'vlan participation include 20', 'vlan pvid 20'), 'wait 6m'], 'the fix without the wait': [...G3, ...P20, ...P40],
  'routing off': [...G3, ...P20, ...P40, ...CONF('no ip routing'), 'wait 6m'], 'snooping off in the conference room': [...G3, ...P20, ...P40, WING, ...VLAN('no set igmp 40'), 'wait 6m']
});
test('505: a ping works, the video does not', () => {
  assert.match(see(505, ['test DEC-2 ENC-1']).out, /4 received/);
  assert.deepEqual(states(see(505, []).lab), ['ok', 'none']);
  assert.match(see(505, ['show ip pim']).out, /^PIM Mode None\n\nNone of the routing interfaces/);
  const done = [...G3, ...P20, ...P40, 'wait 20m'];
  assert.deepEqual(states(see(505, done).lab), ['ok', 'ok']);
  assert.match(see(505, [...done, 'show ip mroute summary']).out, /10\.20\.0\.11 +239\.1\.1\.1 +PIMDM +vlan 20 +vlan 40$/);
  assert.match(see(505, [...done, 'show ip pim']).out, /^PIM Mode Dense[^]*vlan 20 +Enabled +Operational\nvlan 40 +Enabled +Operational$/);
  assert.match(errorOf(see(505, ['enable', 'configure']).lab, 'ip pim sparse'), /rendezvous point/);
});
test('505: the stream crosses the uplink once, and only for somebody who asks', () => {
  const tx = lines => Number(see(505, [...lines, 'enable', 'show interface 0/10']).out.match(/Transmitted.* (\d+)$/)[1]), done = [...G3, ...P20, ...P40, 'wait 1m'];
  assert.deepEqual([tx([]), tx(done), tx([...done, WING, ...PORT('0/2', 'shutdown'), 'wait 6m', CORE])], [0, 300, 0]);
});

const UP = PORT('0/10', 'vlan participation include 40', 'vlan tagging 40'), ADDR = 'ip address 10.40.0.1 ' + M, H = 'ip helper-address 10.10.0.5 dhcp', NEW = ['renew PANEL-1', 'renew DEC-2'];
check(506, { 'all four faults': [WING, ...UP, CORE, ...FACE(40, ADDR, H, 'ip igmp'), 'wait 11m'], 'from the top to the bottom': [...FACE(40, 'ip igmp', H, ADDR), WING, ...UP, 'wait 11m'] }, {
  'the uplink forgotten': [...FACE(40, ADDR, H, 'ip igmp'), 'wait 11m'], 'the address forgotten': [WING, ...UP, CORE, ...FACE(40, H, 'ip igmp'), 'wait 11m'], 'the relay forgotten': [WING, ...UP, CORE, ...FACE(40, ADDR, 'ip igmp'), 'wait 11m'],
  'IGMP forgotten': [WING, ...UP, CORE, ...FACE(40, ADDR, H), 'wait 11m'], 'the uplink without a tag': [WING, ...PORT('0/10', 'vlan participation include 40'), CORE, ...FACE(40, ADDR, H, 'ip igmp'), 'wait 11m'],
  'a second DHCP server': [WING, ...UP, CORE, ...FACE(40, ADDR, 'ip igmp'), ...POOL(NET, GW), ...SRV, ...NEW, 'wait 11m']
});

test('the last hint is enough to finish 501, 502, 503 and 504', () => {
  const typed = id => [...mission(id).hints[2].matchAll(/`([^`]+)`/g)].map(x => x[1]);
  for (const id of [501, 502, 503, 504]) assert.ok(goals(mission(id), see(id, typed(id)).lab).every(Boolean), String(id));
});
test('mistakes are explained', () => {
  const conf = see(503, ['enable', 'configure']).lab, face = play(conf, ['interface vlan 40']).lab, wing = see(503, [WING, 'enable', 'configure']).lab;
  assert.match(errorOf(face, 'ip address 10.30.0.9 ' + M), /VLAN 30 already uses this network/);
  assert.match(errorOf(face, 'ip address 10.40.0.0 ' + M), /first or the last/);
  assert.match(errorOf(face, 'ip helper-address 10.30.0.1 dhcp'), /belongs to this switch/);
  assert.match(errorOf(face, 'ip address 10.40.0.1 255.0.255.0'), /not in this simulator|needs more/);
  assert.match(errorOf(conf, 'interface vlan 99'), /does not exist/);
  assert.match(errorOf(wing, 'ip routing'), /does not route/);
  assert.match(errorOf(begin(mission(203)), 'ipconfig DEC-1'), /does not simulate the IP settings/);
  assert.match(errorOf(begin(mission(203)), 'show ip route'), /does not route/);
});
test('prompts and the way back', () => {
  const at = lines => see(503, lines).lab.console;
  assert.deepEqual([at(['enable', 'configure', 'interface vlan 40']).mode, at(['enable', 'configure', 'interface vlan 40', 'exit']).mode, at(['enable', 'configure', 'ip dhcp pool A', 'exit']).mode, at(['enable', 'configure', 'ip dhcp pool A', 'end']).mode], ['ifvlan', 'config', 'config', 'priv']);
});
test('damaged Chapter 5 labs are refused, good ones are kept', () => {
  const m = mission(503), good = see(503, [...KEEP, ...POOL(NET, GW), ...SRV, 'enable', 'configure', 'ip dhcp pool CONF']).lab, ok = fn => { const l = structuredClone(good); fn(l); return usableLab(l, makeLab(m)); };
  const l3 = l => l.switches['CORE-SW1'].l3;
  assert.equal(ok(() => {}), true);
  assert.equal(usableLab(see(503, ['enable', 'configure', 'interface vlan 40', 'no ip address']).lab, makeLab(m)), true);
  for (const fn of [l => { l.console.ports = ['NOPE']; }, l => { l.console.mode = 'ifvlan'; }, l => { delete l3(l).dhcp; }, l => { l3(l).vlans[40] = 7; }, l => { l3(l).dhcp.pools.CONF = null; }, l => { l.endpoints[2].ip = 5; }]) assert.equal(ok(fn), false);
});
