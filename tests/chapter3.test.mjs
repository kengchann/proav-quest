// Chapter 3 except 302, which has its own file: the right fixes pass, near misses and shortcuts do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, mission, begin, play, goals, states, errorOf } from './helpers.mjs';
import { runLine } from '../src/engine/cli.js';
import { goalMet } from '../src/engine/checks.js';
import { net, sender, viewer } from './helpers.mjs';

const VLAN = (...l) => ['enable', 'vlan database', ...l, 'exit', 'exit'];                       // starts and ends at the > prompt
const CONF = (...l) => ['enable', 'configure', ...l, 'exit', 'exit'];
const PORT = (p, ...l) => CONF('interface ' + p, ...l, 'exit');
const NOTHING = { 'doing nothing': ['wait 30m'], 'an unrelated VLAN': [...VLAN('vlan 30'), 'wait 30m'], 'a new querier address': [...CONF('set igmp querier address 10.20.0.9'), 'wait 30m'] };
function check(id, right, wrong) {
  const m = mission(id), after = lines => goals(m, play(begin(m), lines).lab);
  for (const [name, lines] of Object.entries(right)) test(id + ': solved by ' + name, () => assert.ok(after(lines).every(Boolean), JSON.stringify(after(lines))));
  for (const [name, lines] of Object.entries({ ...NOTHING, ...wrong })) test(id + ': not solved by ' + name, () => assert.ok(!after(lines).every(Boolean)));
}
const see = (id, lines) => play(begin(mission(id)), lines);

check(301, { 'snooping on VLAN 20': VLAN('set igmp 20') }, {
  'snooping on the wrong VLAN': VLAN('set igmp 1'), 'snooping for the whole switch only': CONF('set igmp'),
  'shutting the victims off': PORT('0/7-0/8', 'shutdown'), 'shutting the displays off': [...VLAN('set igmp 20'), ...PORT('0/5', 'shutdown')]
});
test('301: the evidence is there, and goes away', () => {
  assert.match(see(301, ['enable', 'show interface 0/8']).out, /Transmitted Rate \(Mbps\)\.+ 900$/);
  assert.match(see(301, ['streams']).out, /LAPTOP-1 .*crawling/);
  const fixed = see(301, VLAN('set igmp 20')).lab;
  assert.match(play(fixed, ['streams']).out, /LAPTOP-1 .*working normally/);
  assert.match(play(fixed, ['enable', 'show interface 0/8']).out, /Transmitted Rate \(Mbps\)\.+ 0$/);
  assert.deepEqual(states(play(fixed, ['wait 1h']).lab), ['ok', 'ok']);
});

check(303, {
  'fast leave on the VLAN': [...VLAN('set igmp fast-leave 20'), 'tune DEC-1 ENC-2'],
  'fast leave on each port': [...PORT('0/5-0/6', 'set igmp fast-leave'), 'tune DEC-2 ENC-2'],
  'a second change after a bad one': ['tune DEC-1 ENC-2', ...VLAN('set igmp fast-leave 20'), 'wait 2m', 'tune DEC-1 ENC-1']
}, {
  'changing source without a fix': ['tune DEC-1 ENC-2'], 'waiting for the picture to clear': ['tune DEC-1 ENC-2', 'wait 5m'],
  'the fix without a source change': VLAN('set igmp fast-leave 20'), 'the fix after the source change': ['tune DEC-1 ENC-2', ...VLAN('set igmp fast-leave 20'), 'wait 5m'],
  'fast leave on one port only': [...PORT('0/5', 'set igmp fast-leave'), 'tune DEC-1 ENC-2'], 'fast leave on another VLAN': [...VLAN('set igmp fast-leave 1'), 'tune DEC-1 ENC-2']
});
test('303: the picture breaks up for exactly the max response time', () => {
  const lab = see(303, ['tune DEC-1 ENC-2']).lab;
  assert.deepEqual([states(lab)[0], states(play(lab, ['wait 119s']).lab)[0], states(play(lab, ['wait 120s']).lab)[0]], ['degraded', 'degraded', 'ok']);
  assert.match(play(lab, ['enable', 'show interface 0/5']).out, /Transmitted Rate \(Mbps\)\.+ 1000$/);
  assert.equal(play(lab, ['enable', 'show igmpsnooping group | include 0/5']).out.split('\n').length, 2);
});

check(304, {
  'a port for each display': ['move LOBBY-2 0/7', 'tune LOBBY-1 ENC-2'],
  'fast leave off on the shared port': [...PORT('0/5', 'no set igmp fast-leave'), 'tune LOBBY-2 ENC-2'],
  'a fix after the fault was seen': ['tune LOBBY-1 ENC-2', 'move LOBBY-1 0/7', 'tune LOBBY-1 ENC-1', 'wait 2m', 'tune LOBBY-1 ENC-2']
}, {
  'changing source without a fix': ['tune LOBBY-1 ENC-2', 'wait 5m'], 'changing the bar instead': ['tune BAR ENC-2'],
  'changing when they already differ': ['tune LOBBY-1 ENC-2', 'wait 2m', 'tune LOBBY-1 ENC-1'],
  'the fix without a source change': ['move LOBBY-2 0/7'], 'fast leave off on another port': [...PORT('0/6', 'no set igmp fast-leave'), 'tune LOBBY-1 ENC-2'],
  'moving the bar': ['move BAR 0/7', 'tune LOBBY-1 ENC-2']
});
test('304: the neighbour goes dark until the next question, and two devices show on one port', () => {
  const lab = see(304, ['wait 30s', 'tune LOBBY-1 ENC-2']).lab, second = t => states(play(lab, [t]).lab)[1];
  assert.deepEqual([states(lab)[1], second('wait 89s'), second('wait 90s')], ['none', 'none', 'ok']);
  assert.equal(see(304, ['enable', 'show mac-addr-table | include 0/5']).out.split('\n').length, 2);
});

const UPLINK = ['connect BAL-SW2', ...PORT('0/10', 'vlan participation include 20', 'vlan tagging 20')];
check(305, { 'VLAN 20 tagged on the uplink': [...UPLINK, 'wait 16m'] }, {
  'membership without the tag': ['connect BAL-SW2', ...PORT('0/10', 'vlan participation include 20'), 'wait 30m'],
  'a tag without membership': ['connect BAL-SW2', ...PORT('0/10', 'vlan tagging 20'), 'wait 30m'],
  'only a PVID': ['connect BAL-SW2', ...PORT('0/10', 'vlan pvid 20'), 'wait 30m'],
  'the other switch': [...PORT('0/10', 'vlan tagging 20'), 'wait 30m'],
  'a querier on the balcony': ['connect BAL-SW2', ...CONF('set igmp querier'), ...VLAN('set igmp querier 20'), 'wait 30m'],
  'not waiting': UPLINK
});
test('305: ping and the querier tell the story', () => {
  const at = l => see(305, [...l, 'connect BAL-SW2']).lab, ping = lab => play(lab, ['ping 10.20.0.11']).out, heard = lab => play(lab, ['enable', 'show igmpsnooping querier vlan 20 | include Last']).out;
  assert.match(ping(at([])), /100% packet loss/); assert.match(heard(at([])), /None$/);
  assert.match(ping(at(UPLINK)), / 0% packet loss/); assert.match(heard(at(UPLINK)), /10\.20\.0\.1$/);
  assert.match(see(305, ['ping 10.20.0.11']).out, / 0% packet loss/, 'from the switch the encoder is on');
  assert.match(see(305, ['ping 10.20.0.99']).out, /100% packet loss/);
  assert.match(errorOf(begin(mission(302)), 'ping 10.20.0.11'), /no IP address/);
});

const PVID = ['connect BAL-SW2', ...PORT('0/6', 'vlan pvid 20'), 'connect FOH-SW1'], ROLL = [...CONF('set igmp querier'), ...VLAN('set igmp querier 20')];
const SPLIT = ['move LOBBY-2 0/7'], SLOW = PORT('0/6', 'no set igmp fast-leave'), END = ['wait 31m', 'tune LOBBY-1 ENC-1'];
check(306, {
  'all three fixes': [...PVID, ...ROLL, ...SPLIT, ...END], 'fast leave off instead of moving': [...ROLL, ...SLOW, ...PVID, ...END],
  'a querier on the balcony switch': ['connect BAL-SW2', ...ROLL, ...PORT('0/6', 'vlan pvid 20'), 'connect FOH-SW1', ...SPLIT, ...END]
}, {
  'leaving the PVID': [...ROLL, ...SPLIT, ...END], 'leaving out the querier': [...PVID, ...SPLIT, ...END], 'leaving the shared port': [...PVID, ...ROLL, ...END],
  'no source change': [...PVID, ...ROLL, ...SPLIT, 'wait 31m'], 'no waiting': [...PVID, ...ROLL, ...SPLIT, 'wait 1m', 'tune LOBBY-1 ENC-1']
});
test('306: each report from the crew can be seen', () => {
  assert.deepEqual(states(begin(mission(306))), ['ok', 'ok', 'ok', 'ok', 'none']);
  assert.deepEqual(states(see(306, ['wait 10m']).lab), Array(5).fill('none'));
  assert.deepEqual(states(see(306, ['tune LOBBY-1 ENC-1']).lab).slice(1, 3), ['ok', 'none']);
});

test('tune refuses what does not exist', () => {
  const lab = begin(mission(303));
  assert.match(errorOf(lab, 'tune DEC-9 ENC-1'), /DEC-1, DEC-2/); assert.match(errorOf(lab, 'tune DEC-1 ENC-9'), /ENC-1, ENC-2/);
  assert.match(errorOf(lab, 'tune DEC-1 ENC-1'), /already on/); assert.match(errorOf(lab, 'tune DEC-1'), /tune <display> <source>/);
});
test('every command offered in a mission can be typed in that order, and every command in a hint exists', () => {
  for (const m of data.missions) {
    let lab = begin(m);
    for (const l of m.commands) { const r = runLine(lab, l, {}); assert.equal(r.err, '', m.id + ' ' + l + ': ' + r.err); lab = r.lab; }
    for (const [, l] of m.hints.join(' ').matchAll(/`([^`]+)`/g)) {
      const ok = [[], ['enable'], ['enable', 'vlan database'], ['enable', 'configure'], ['enable', 'configure', 'interface 0/6']].some(at => ['', 'connect BAL-SW2'].some(c => {
        let x = begin(m); for (const s of [...(c && m.id > 304 ? [c] : []), ...at]) x = runLine(x, s, {}).lab;
        return !runLine(x, l, {}).err;
      }));
      assert.ok(ok || ['10.20.0.11', 'tune'].includes(l), m.id + ': the hint uses "' + l + '", which does not work');
    }
  }
});
test('goal "clean" also looks at devices that show no video', () => {
  const G = '239.1.1.1', lab = pc => net({ endpoints: [sender('ENC', '0/1', G), viewer('D1', '0/2', G), { name: 'PC', sw: 'A', port: pc, mac: 'pc' }] });
  assert.deepEqual(['0/3', '0/2'].map(p => goalMet({ type: 'clean' }, lab(p))), [true, false]);
});
test('goal "snooping" wants it on every switch that has the VLAN', () => {
  const lab = net({ switches: ['A', 'B'], endpoints: [] }), met = () => goalMet({ type: 'snooping', vlan: 20 }, lab);
  assert.equal(met(), true);
  lab.switches.B.igmp.vlans[20].snooping = false; assert.equal(met(), false);
  delete lab.switches.B.vlans[20]; assert.equal(met(), true);
});
test('a ping needs the way back too', () => {
  const lab = see(305, ['connect BAL-SW2', ...PORT('0/10', 'vlan participation include 20')]).lab;
  assert.match(play(lab, ['ping 10.20.0.11']).out, /100% packet loss/);
  assert.match(play(lab, ['connect FOH-SW1', 'ping 10.20.0.23']).out, /100% packet loss/);
});
test('a switch does not list itself as the last querier', () => assert.match(see(305, ['enable', 'show igmpsnooping querier vlan 20']).out, /State\.+ Querier\n.*None$/));
