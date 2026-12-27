// Chapter 4: loops, spanning tree and LAGs. The right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, states, errorOf, check, CONF, PORT, VLAN } from './helpers.mjs';
import { runLine } from '../src/engine/cli.js';
import { makeLab, usableLab } from '../src/engine/state.js';

const see = (id, lines) => play(begin(mission(id)), lines);
const cells = (id, lines, text) => see(id, lines).out.split('\n').filter(l => l.trim().startsWith(text)).map(l => l.trim().split(/ {2,}/));
const R = 'connect RACK-SW1', S = 'connect STAGE-SW2', C = 'connect CONF-SW3';
const ROLES = 'show spanning-tree mst port summary 0 all', ON = CONF('spanning-tree'), PRIO = v => CONF('spanning-tree mst priority 0 ' + v);

check(401, {
  'spanning tree on both': [...ON, S, ...ON, 'wait 6m'], 'a pulled cable first, then the cure': ['pull 0/10', ...ON, S, ...ON, 'plug 0/10', 'wait 6m']
}, {
  'one switch only': [...ON, 'wait 6m'], 'only pulling the cable': ['pull 0/10', 'wait 6m'], 'shutting a port': [...PORT('0/10', 'shutdown'), 'wait 6m'],
  'spanning tree with the cable left out': ['pull 0/10', ...ON, S, ...ON, 'wait 6m'], 'the cure without the wait': [...ON, S, ...ON], 'plugging it in again': ['pull 0/10', 'plug 0/10', 'wait 6m']
});
test('401: the storm fills everything, and stops with the loop', () => {
  assert.match(see(401, ['enable', 'show interface 0/9']).out, /Received Rate \(Mbps\)\.+ 1000\nTransmitted Rate \(Mbps\)\.+ 1000$/);
  assert.match(see(401, ['streams']).out, /DEC-1 .*breaking up\nDEC-2 .*breaking up\nPANEL-1 .*crawling/);
  assert.match(see(401, ['ping 10.10.0.41']).out, /100% packet loss/);
  const calm = see(401, ['pull 0/10']).lab;
  assert.deepEqual(states(calm), ['ok', 'ok']);
  assert.match(play(calm, ['ping 10.10.0.41']).out, / 0% packet loss/);
  assert.match(play(calm, ['enable', 'show interface 0/9']).out, /Received Rate \(Mbps\)\.+ 0\nTransmitted Rate \(Mbps\)\.+ 300$/);
});
test('401: afterwards one port waits, and takes over when the other cable goes', () => {
  const cured = [...ON, S, ...ON, 'wait 5m'];
  assert.deepEqual([cells(401, [...cured, ROLES], '0/9')[0].slice(2, 4), cells(401, [...cured, ROLES], '0/10')[0].slice(2, 4)], [['Forwarding', 'Root'], ['Discarding', 'Alternate']]);
  const cut = see(401, [...cured, 'pull 0/9']).lab;
  assert.equal(states(cut)[1], 'none');
  assert.equal(states(play(cut, ['wait 2s']).lab)[1], 'ok');
});

check(402, {
  'a low priority on the rack': [...PRIO(4096), 'wait 6m'], 'the lowest priority': [...PRIO(0), 'wait 6m'], 'a high priority on the old switch': [C, ...PRIO(61440), 'wait 6m'],
  'a number between two steps': [...PRIO(5000), 'wait 6m']
}, {
  'the stage as the root': [S, ...PRIO(4096), 'wait 6m'], 'the old switch even lower': [C, ...PRIO(4096), 'wait 6m'], 'the default priority again': [...PRIO(32768), 'wait 6m'],
  'pulling the slow cable': ['pull 0/9', 'wait 6m'], 'the fix without the wait': PRIO(4096), 'spanning tree off': [...CONF('no spanning-tree'), 'wait 6m'], 'a priority rounded down to nothing new': [...PRIO(36000), 'wait 6m']
});
test('402: the video takes the slow way, and LLDP gives the root a name', () => {
  assert.match(see(402, ['show spanning-tree']).out, /Bridge Identifier\.+ 80:00:02:10:00:00:B1:01\nDesignated Root\.+ 80:00:02:10:00:00:0A:03\nRoot Path Cost\.+ 200000\n/);
  assert.match(see(402, ['enable', 'show lldp remote-device all | include 0A:03']).out, /^0\/9 .*CONF-SW3$/);
  assert.match(see(402, ['enable', 'show interface 0/9']).out, /Transmitted Rate \(Mbps\)\.+ 100$/);
  assert.match(see(402, ['enable', 'show interface 0/10']).out, /Transmitted Rate \(Mbps\)\.+ 0$/);
  assert.equal(states(see(402, []).lab)[1], 'degraded');
  assert.match(see(402, [...PRIO(4096), 'show spanning-tree']).out, /Priority\.+ 4096\nBridge Identifier\.+ 10:00:02:10:00:00:B1:01\nDesignated Root\.+ 10:00:02:10:00:00:B1:01\nRoot Path Cost\.+ 0\nRoot Port Identifier\.+ 00:00\n/);
});

const EDGE = [...PORT('0/7-0/8', 'spanning-tree edgeport'), ...CONF('spanning-tree bpduguard')];
check(403, { 'edge ports and guard': [C, ...EDGE, 'wait 30m'], 'the same after the damage': ['wait 30m', C, ...EDGE, 'wait 1m'] }, {
  'edge ports only': [C, ...PORT('0/7-0/8', 'spanning-tree edgeport'), 'wait 30m'], 'guard only': [C, ...CONF('spanning-tree bpduguard'), 'wait 30m'],
  'one socket only': [C, ...PORT('0/7', 'spanning-tree edgeport'), ...CONF('spanning-tree bpduguard'), 'wait 30m'], 'the wrong switch': [...EDGE, 'wait 30m'],
  'the fix without the test': [C, ...EDGE, 'wait 10m'], 'every port as an edge port': [C, ...PORT('0/1-0/10', 'spanning-tree edgeport'), ...CONF('spanning-tree bpduguard'), 'wait 30m', S, 'pull 0/10', 'wait 5m'],
  'turning the sockets off': [C, ...PORT('0/7-0/8', 'shutdown'), 'wait 30m']
});
test('403: the visitor takes the root, or loses the port', () => {
  const r = runLine(begin(mission(403)), 'wait 25m', {}), says = x => x.events.map(e => [e.at, e.receiver.slice(0, 17), e.to]);
  assert.deepEqual(says(r)[0], [1200, 'Somebody plugs a ', 'note']);
  assert.equal(states(r.lab)[1], 'degraded');
  assert.match(play(r.lab, ['show spanning-tree']).out, /Designated Root\.+ 00:00:02:10:00:00:01:99/);
  const safe = runLine(see(403, [C, ...EDGE]).lab, 'wait 25m', {});
  assert.deepEqual(says(safe).map(e => e[2]), ['note', 'guarded']);
  assert.match(play(safe.lab, ['enable', 'show interfaces status err-disabled']).out, /0\/7 +bpduguard$/);
  assert.deepEqual(states(safe.lab), ['ok', 'ok']);
});
test('403: the port stays off until somebody turns it on, and goes off again while the switch is there', () => {
  const off = lab => Object.entries(lab.switches['CONF-SW3'].ports).filter(([, p]) => p.guarded).map(([n]) => n), lab = see(403, [C, ...EDGE, 'wait 25m']).lab;
  assert.deepEqual(off(play(lab, ['wait 1h']).lab), ['0/7']);
  assert.deepEqual(off(play(lab, PORT('0/7', 'no shutdown')).lab), ['0/7']);
  assert.deepEqual(off(play(lab, [...CONF('no spanning-tree bpduguard'), 'wait 5m']).lab), ['0/7']);
  assert.deepEqual(off(play(lab, [...CONF('no spanning-tree bpduguard'), ...PORT('0/7', 'no shutdown')]).lab), []);
  errorOf(lab, 'connect VISITOR-SW');
});

const JOIN = (p = '0/9-0/10') => PORT(p, 'addport lag 1'), VID = PORT('lag 1', 'vlan participation include 20', 'vlan tagging 20');
check(404, {
  'a LAG on both ends': [...JOIN(), ...VID, S, ...JOIN(), ...VID, 'wait 6m'], 'the other name of the LAG': [...PORT('0/9-0/10', 'addport 3/1'), ...VID, S, ...JOIN(), ...VID, 'wait 6m'],
  'another LAG number at one end': [...PORT('0/9-0/10', 'addport lag 2'), ...PORT('lag 2', 'vlan participation include 20', 'vlan tagging 20'), S, ...JOIN(), ...VID, 'wait 6m'],
  'static at both ends': [...JOIN(), ...VID, ...PORT('lag 1', 'port-channel static'), S, ...JOIN(), ...VID, ...PORT('lag 1', 'port-channel static'), 'wait 6m']
}, {
  'one end only': [...JOIN(), ...VID, 'wait 6m'], 'a LAG without the VLAN': [...JOIN(), S, ...JOIN(), 'wait 6m'], 'the VLAN at one end': [...JOIN(), ...VID, S, ...JOIN(), 'wait 6m'],
  'one cable in the LAG': [...JOIN('0/9'), ...VID, S, ...JOIN('0/9'), ...VID, 'wait 6m'], 'the VLAN without a tag at one end': [...JOIN(), ...VID, S, ...JOIN(), ...PORT('lag 1', 'vlan participation include 20'), 'wait 6m'],
  'spanning tree off': [...CONF('no spanning-tree'), S, ...CONF('no spanning-tree'), 'wait 6m'], 'the VLAN on the member ports': [...JOIN(), ...PORT('0/9-0/10', 'vlan participation include 20'), S, ...JOIN(), ...VID, 'wait 6m']
});
test('404: one cable for two videos before, one cable each after', () => {
  const tx = (lines, p) => Number(see(404, [...lines, 'enable', 'show interface ' + p]).out.match(/Transmitted.* (\d+)$/)[1]), done = [S, ...JOIN(), ...VID, R, ...JOIN(), ...VID, 'wait 1m'];
  assert.deepEqual([tx([], '0/9'), tx([], '0/10'), tx(done, '0/9'), tx(done, '0/10')], [1000, 0, 700, 700]);
  assert.deepEqual(states(see(404, []).lab), ['degraded', 'degraded']);
  assert.deepEqual(cells(404, [...done, 'enable', 'show port-channel all'], 'lag 1')[0], ['lag 1', 'ch1', '1', 'Up', 'En.', 'Dyn.', '0/9', '1000 Full', 'True']);
  assert.equal(cells(404, [...done, 'enable', 'show port all'], '0/9')[0][1], 'PC Mbr');
  assert.deepEqual(cells(404, [...done, ROLES], '3/1')[0].slice(2, 4), ['Forwarding', 'Designated']);
  assert.match(see(404, [...done, 'enable', 'show igmpsnooping group']).out, /lag 1/);
});

const LACP = PORT('lag 1', 'no port-channel static');
check(405, { 'LACP on the stage': [S, ...LACP, 'wait 6m'] }, {
  'both static': [...PORT('lag 1', 'port-channel static'), 'wait 6m'], 'LACP on the wrong switch': [...LACP, 'wait 6m'], 'other cables': ['pull 0/9', 'plug 0/9', 'wait 6m'],
  'no LAG at all': [...PORT('0/9-0/10', 'deleteport lag 1'), S, ...PORT('0/9-0/10', 'deleteport lag 1'), 'wait 6m'], 'one cable pulled': [S, ...LACP, 'pull 0/9', 'wait 6m']
});
test('405: every cable has a link, and the LAG is down', () => {
  assert.equal(cells(405, ['enable', 'show port all'], '0/9')[0].includes('Up'), true);
  assert.deepEqual(cells(405, ['enable', 'show port-channel all'], 'lag 1')[0].slice(3, 6), ['Down', 'En.', 'Dyn.']);
  assert.equal(cells(405, [S, 'enable', 'show port-channel all'], 'lag 1')[0][5], 'Static');
});

const FIX = [...PRIO(4096), S, ...JOIN('0/10'), ...VID, 'wait 1m'], DRILL = ['pull 0/9', 'wait 2m', 'plug 0/9'];
check(406, { 'three repairs and a test': [...FIX, ...DRILL, 'wait 10m'], 'the other cable': [...FIX, 'pull 0/10', 'wait 2m', 'plug 0/10', 'wait 10m'], 'a second try after a bad first test': [...DRILL, R, ...FIX, ...DRILL, 'wait 10m'] }, {
  'no test': [...FIX, 'wait 20m'], 'a very short test': [...FIX, 'pull 0/9', 'wait 10s', 'plug 0/9', 'wait 10m'], 'the cable left out': [...FIX, 'pull 0/9', 'wait 20m'], 'the test before the repairs': [...DRILL, R, ...FIX, 'wait 20m'],
  'the spare way pulled instead': [...FIX, 'pull 0/8', 'wait 2m', 'plug 0/8', 'wait 10m'], 'a LAG with one cable': [...PRIO(4096), S, ...VID, 'wait 1m', ...DRILL, 'wait 10m'],
  'both cables pulled': [...FIX, 'pull 0/9', 'pull 0/10', 'wait 2m', 'plug 0/9', 'plug 0/10', 'wait 10m'], 'the root left alone': [S, ...JOIN('0/10'), ...VID, 'wait 1m', ...DRILL, 'wait 10m']
});
test('406: no event at all when one of two cables goes, a short gap when both go', () => {
  const ready = see(406, FIX).lab, one = runLine(play(ready, ['pull 0/9']).lab, 'wait 5m', {});
  assert.deepEqual([one.events, states(one.lab)], [[], ['ok', 'ok']]);
  const both = play(ready, ['pull 0/9', 'pull 0/10']).lab;
  assert.deepEqual([states(both), states(play(both, ['wait 5s']).lab)], [['none', 'none'], ['degraded', 'degraded']]);
});

test('the last hint is enough to finish the mission', () => {
  const typed = id => [...mission(id).hints[2].matchAll(/`([^`]+)`/g)].map(x => x[1]);
  const one = typed(405), two = typed(403), pri = typed(402);
  for (const [id, lines] of [[402, pri], [403, [...two.slice(0, -1), 'end', ...two.slice(-1)]], [405, [S, ...one.slice(0, -1), 'end', one.at(-1)]]]) {
    assert.ok(goals(mission(id), see(id, lines.flatMap(l => l.startsWith('wait') ? ['end', l] : [l]).filter((l, i, a) => l !== 'end' || a[i - 1] !== 'end')).lab).every(Boolean), id + ': ' + lines.join(', '));
  }
});
test('missions without spanning tree say so, and their cables stay in', () => {
  const lab = begin(mission(203)), conf = play(lab, ['enable', 'configure']).lab;
  for (const l of ['show spanning-tree', 'show spanning-tree summary']) assert.match(errorOf(lab, l), /does not simulate/);
  assert.match(errorOf(conf, 'spanning-tree'), /does not simulate/);
  assert.match(errorOf(lab, 'pull 0/10'), /stay where they are/);
});
test('mistakes with LAGs and priorities are explained', () => {
  const conf = see(404, ['enable', 'configure']).lab;
  assert.match(errorOf(conf, 'spanning-tree mst priority 0 65535'), /61440/);
  assert.match(errorOf(conf, 'spanning-tree mst priority 1 4096'), /number 0/);
  assert.match(errorOf(conf, 'interface lag 9'), /no port lag 9/);
  assert.match(errorOf(play(conf, ['interface 0/9']).lab, 'port-channel static'), /interface lag 1/);
  assert.match(errorOf(play(conf, ['interface lag 1']).lab, 'addport lag 1'), /not on the LAG itself/);
});
test('damaged Chapter 4 labs are refused, good ones are kept', () => {
  const m = mission(406), good = see(406, FIX).lab, spoil = fn => { const l = structuredClone(good); fn(l); return usableLab(l, makeLab(m)); };
  assert.equal(spoil(() => {}), true);
  for (const fn of [l => { l.links = []; }, l => { l.links[0].a = ['NOPE', '0/1']; }, l => { l.links[1].b = 4; }, l => { delete l.tree; }, l => { l.drill = 3; }, l => { l.switches['RACK-SW1'].ports['0/9'].lag = 'lag 7'; }]) assert.equal(spoil(fn), false);
  assert.equal(spoil(l => { l.tree = { edges: [1], blocked: [], roots: [], roles: [], storm: [], sig: 'x' }; }), true);   // worked out again
});
