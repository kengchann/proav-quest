// Mission 302: the right fix passes, near misses do not. The wider test set comes in stage 3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../scripts/build.mjs';
import { makeLab } from '../src/engine/state.js';
import { simulate, changeSource } from '../src/engine/traffic.js';
import { runLine } from '../src/engine/cli.js';
import { goalMet } from '../src/engine/checks.js';

const { data, problems } = loadContent();
const m = data.missions.find(x => x.id === 302);
const start = () => simulate(makeLab(m)).lab;
const play = (lines, lab = start()) => { let r; for (const l of lines) { r = runLine(lab, l, {}); assert.equal(r.err, '', l + ': ' + r.err); lab = r.lab; } return { lab, out: r.out, events: r.events }; };
const goals = lab => m.goals.filter(g => g.type !== 'answer').map(g => goalMet(g, lab));
const states = lab => lab.endpoints.filter(e => e.wants).map(e => e.status);
const GLOBAL = ['enable', 'configure', 'set igmp querier', 'exit'], VLAN = ['vlan database', 'set igmp querier 20', 'end'];

test('content has no problems', () => assert.deepEqual(problems, []));

test('displays play at first and all freeze at exactly 10 minutes', () => {
  assert.deepEqual(states(play(['wait 599s']).lab), ['ok', 'ok', 'ok', 'ok']);
  const r = play(['wait 10m']);
  assert.deepEqual(states(r.lab), ['none', 'none', 'none', 'none']);
  assert.deepEqual(r.events.map(e => e.at), [600, 600, 600, 600]);
  assert.match(play(['show igmpsnooping group'], r.lab).out, /No groups/);
});
test('the fix passes, before or after the freeze, with short forms too', () => {
  assert.deepEqual(goals(play([...GLOBAL, ...VLAN, 'wait 30m']).lab), [true, true]);
  const late = play(['wait 12m', ...GLOBAL, ...VLAN]).lab;
  assert.deepEqual(states(late), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual(goals(late), [true, false]);
  assert.deepEqual(goals(play(['wait 29m'], late).lab), [true, false]);
  assert.deepEqual(goals(play(['wait 30m'], late).lab), [true, true]);
  assert.deepEqual(goals(play(['en', 'conf', 'set ig q', 'ex', 'vl d', 'set ig q 20', 'end', 'wait 30m']).lab), [true, true]);
});
test('near misses do not pass', () => {
  assert.deepEqual(goals(play([...GLOBAL, 'wait 30m']).lab), [false, false], 'global only');
  assert.deepEqual(goals(play(['enable', ...VLAN, 'wait 30m']).lab), [false, false], 'VLAN only');
  assert.deepEqual(goals(play(['enable', 'vlan database', 'no set igmp 20', 'end', 'wait 30m']).lab), [false, false], 'snooping off');
  assert.deepEqual(goals(play([...GLOBAL, 'vlan database', 'set igmp querier 1', 'end', 'wait 30m']).lab), [false, false], 'wrong VLAN');
  assert.deepEqual(goals(play(['wait 10m', 'move DEC-1 0/5', 'move DEC-2 0/6', 'move DEC-3 0/7', 'move DEC-4 0/8', 'wait 30m']).lab), [false, false], 'restarting displays');
  assert.deepEqual(goals(play([...GLOBAL, ...VLAN, 'configure', 'interface 0/8', 'shutdown', 'end', 'wait 30m']).lab), [true, false], 'one display switched off');
});
test('the lab given to runLine is never changed', () => {
  const lab = start(), copy = JSON.stringify(lab);
  runLine(lab, 'enable', {}); runLine(lab, 'wait 30m', {}); runLine(lab, 'move DEC-1 0/9', {});
  assert.equal(JSON.stringify(lab), copy);
});
test('CLI: help, pipes, unknown and wrong-mode commands', () => {
  const lab = start(), err = l => runLine(lab, l, {}).err;
  assert.match(play(['show ?']).out, /igmpsnooping/);
  assert.equal(play(['show igmpsnooping 20 | include Membership']).out.split('\n').length, 1);
  assert.match(err('show running-config'), /not in this simulator/);
  assert.match(err('set igmp querier'), /Config mode/);
  assert.match(err('show'), /needs more/);
  assert.match(err('wait 10'), /Use it like this/);
  assert.match(err('show vlan 99'), /does not exist/);
});

// The rest of the traffic model, which chapter 3 builds on.
const at = (lab, name) => lab.endpoints.find(e => e.name === name).status;
test('snooping off floods; two 800 Mbps streams overload a shared 1G port', () => {
  assert.deepEqual(states(play(['enable', 'vlan database', 'no set igmp 20']).lab), ['degraded', 'degraded', 'degraded', 'degraded']);
  const one = start(); one.endpoints.find(e => e.name === 'ENC-2').sends = [];
  one.switches['FOH-SW1'].igmp.vlans[20].snooping = false;
  assert.equal(at(simulate(one).lab, 'DEC-1'), 'flooding');
});
test('a source change is clean with fast leave and breaks up without it', () => {
  for (const [fast, want] of [[true, 'ok'], [false, 'degraded']]) {
    const lab = start(); lab.switches['FOH-SW1'].igmp.vlans[20].fastLeave = fast;
    changeSource(lab, 'DEC-1', '239.1.1.2');
    assert.equal(at(simulate(lab).lab, 'DEC-1'), want);
    assert.equal(at(simulate(lab, 121).lab, 'DEC-1'), 'ok');
  }
});
test('fast leave cuts off a second receiver on the same port until the next roll call', () => {
  for (const [fast, want] of [[true, 'none'], [false, 'ok']]) {
    const lab = start(), sw = lab.switches['FOH-SW1'];
    sw.igmp.vlans[20].fastLeave = fast; sw.ports['0/5'].speed = 10000;
    Object.assign(sw.igmp.querier, { global: true, vlans: [20] });
    lab.endpoints.find(e => e.name === 'DEC-2').port = '0/5';
    const on = simulate(lab, 30).lab; changeSource(on, 'DEC-1', '239.1.1.2');
    assert.equal(at(simulate(on).lab, 'DEC-2'), want);
    assert.equal(at(simulate(on, 60).lab, 'DEC-2'), 'ok');
  }
});
test('two switches: video and roll call cross the link only when it is tagged for the VLAN', () => {
  const two = tagged => {
    const x = structuredClone(m), a = x.setup.switches[0], b = structuredClone(a);
    b.name = 'B'; b.igmp.querier = { global: true, address: '10.20.0.2', interval: 60, vlans: [20] };
    if (tagged) a.portConfig = b.portConfig = { '0/9': { member: [1, 20], tagged: [20] } };
    x.setup.switches.push(b); x.setup.links = [{ a: ['FOH-SW1', '0/9'], b: ['B', '0/9'] }];
    x.setup.endpoints.find(e => e.name === 'DEC-4').sw = 'B';
    return simulate(makeLab(x), 1800).lab;
  };
  assert.deepEqual(states(two(true)), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual(states(two(false)), ['none', 'none', 'none', 'none']);
});
