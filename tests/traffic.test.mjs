import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, evaluate, changeSource, moveEndpoint } from '../src/engine/traffic.js';
import { net, sender, viewer, statusOf, states } from './helpers.mjs';

const G = '239.1.1.1', H = '239.1.1.2';
const after = (lab, sec) => simulate(lab, sec).lab;
const basic = extra => net({ endpoints: [sender('ENC', '0/1', G), viewer('D1', '0/2', G), { name: 'PC', sw: 'A', port: '0/3', mac: 'pc' }], ...extra });

test('simulate is pure, and many small steps equal one big step', () => {
  const lab = basic({ querier: false }), copy = JSON.stringify(lab);
  let small = lab;
  for (let i = 0; i < 700; i++) small = after(small, 1);
  assert.deepEqual(small, after(lab, 700));
  assert.equal(JSON.stringify(lab), copy);
});
test('snooping on: only the port that asked carries the stream', () => assert.deepEqual(evaluate(basic()).load, { 'A|0/2': 100 }));
test('snooping off: every port in the VLAN carries it, and no port outside', () => {
  const lab = basic({ snooping: false }), { load } = evaluate(lab);
  assert.deepEqual(load, { 'A|0/2': 100, 'A|0/3': 100 });
  assert.equal(statusOf(lab, 'D1'), 'flooding');
});
test('a membership ends at its interval without a querier, and never with one', () => {
  const lone = basic({ querier: false });
  assert.deepEqual([599, 600].map(t => statusOf(after(lone, t), 'D1')), ['ok', 'none']);
  assert.equal(statusOf(after(basic(), 86400), 'D1'), 'ok');
});
test('a querier that asks more slowly than memberships end does not help', () => {
  const lab = after(basic({ change: l => { l.switches.A.igmp.querier.interval = 900; } }), 700);
  assert.equal(statusOf(lab, 'D1'), 'none');
  assert.equal(statusOf(after(lab, 200), 'D1'), 'ok');
});
test('VLANs keep devices apart', () => {
  const lab = net({ endpoints: [sender('ENC', '0/1', G), viewer('D1', '0/9', G)] });
  assert.equal(statusOf(lab, 'D1'), 'none');
  lab.switches.A.ports['0/9'].pvid = 20;
  assert.equal(statusOf(after(lab, 60), 'D1'), 'none', 'PVID without membership');
  lab.switches.A.ports['0/9'].member.push(20);
  assert.equal(statusOf(after(lab, 60), 'D1'), 'ok');
});
test('a member port with the wrong PVID gets nothing', () => {
  const lab = basic({ change: l => Object.assign(l.switches.A.ports['0/2'], { member: [1, 20], pvid: 1 }) });
  assert.deepEqual([statusOf(lab, 'D1'), evaluate(lab).streams[0].reason], ['none', 'not-forwarded']);
});
test('a port that is shut down stops its device, and the sender stops everyone', () => {
  const off = p => basic({ change: l => { l.switches.A.ports[p].admin = false; } });
  assert.equal(statusOf(off('0/2'), 'D1'), 'none');
  assert.equal(statusOf(off('0/1'), 'D1'), 'none');
});
test('load: exactly full is fine, one more is not', () => {
  const pair = mbps => net({ snooping: false, endpoints: [sender('E1', '0/1', G, 500), sender('E2', '0/3', H, mbps), viewer('D1', '0/2', G)] });
  assert.equal(statusOf(pair(500), 'D1'), 'flooding');
  assert.equal(statusOf(pair(501), 'D1'), 'degraded');
});

const surf = fastLeave => net({ fastLeave, endpoints: [sender('E1', '0/1', G, 800), sender('E2', '0/3', H, 800), viewer('D1', '0/2', G)] });
test('source change with fast leave is clean', () => {
  const lab = surf(true); changeSource(lab, 'D1', H);
  assert.equal(statusOf(after(lab, 0), 'D1'), 'ok');
});
test('source change without fast leave breaks up until the old stream ends', () => {
  const lab = surf(false); changeSource(lab, 'D1', H);
  assert.deepEqual([0, 119, 120].map(t => statusOf(after(lab, t), 'D1')), ['degraded', 'degraded', 'ok']);
});
test('fast leave can be set on one port only', () => {
  const lab = surf(false); lab.switches.A.ports['0/2'].fastLeave = true; changeSource(lab, 'D1', H);
  assert.equal(statusOf(after(lab, 0), 'D1'), 'ok');
});
const pair = fastLeave => { const lab = after(net({ fastLeave, endpoints: [sender('E1', '0/1', G), sender('E2', '0/3', H), viewer('D1', '0/2', G), viewer('D2', '0/2', G)] }), 30); changeSource(lab, 'D1', H); return lab; };
test('two receivers on one port: fast leave darkens the other until the next roll call', () => {
  const lab = pair(true);
  assert.deepEqual([0, 29, 30].map(t => statusOf(after(lab, t), 'D2')), ['none', 'none', 'ok']);
});
test('two receivers on one port: without fast leave the other keeps playing', () => {
  const lab = pair(false);
  assert.deepEqual([0, 120, 600].map(t => statusOf(after(lab, t), 'D2')), ['ok', 'ok', 'ok']);
});
test('two receivers on their own ports do not affect each other', () => {
  const lab = net({ fastLeave: true, endpoints: [sender('E1', '0/1', G), sender('E2', '0/3', H), viewer('D1', '0/2', G), viewer('D2', '0/4', G)] });
  changeSource(lab, 'D1', H);
  assert.deepEqual(states(after(lab, 0)), ['ok', 'ok']);
});
test('moving a device: it plays from the new port and the old port goes quiet', () => {
  const lab = basic(); moveEndpoint(lab, 'D1', '0/5');
  assert.deepEqual(evaluate(after(lab, 0)).load, { 'A|0/5': 100 });
});
test('moving one of two devices on a port leaves the other playing', () => {
  const lab = net({ endpoints: [sender('E1', '0/1', G), viewer('D1', '0/2', G), viewer('D2', '0/2', G)] });
  moveEndpoint(lab, 'D1', '0/5');
  assert.deepEqual(states(after(lab, 0)), ['ok', 'ok']);
});

// Two switches. The querier is on A.
const TRUNK = { member: [1, 20], tagged: [20] };
const two = (a, b, extra = {}) => net({ switches: ['A', 'B'], links: [{ a: ['A', '0/9'], b: ['B', '0/9'] }],
  endpoints: [sender('ENC', '0/1', G), viewer('D1', '0/2', G), viewer('D2', '0/2', G, 'B')],
  change: l => { Object.assign(l.switches.A.ports['0/9'], structuredClone(a)); Object.assign(l.switches.B.ports['0/9'], structuredClone(b)); }, ...extra });
test('two switches: the stream and the roll call cross a tagged link', () => {
  const lab = after(two(TRUNK, TRUNK), 3600);
  assert.deepEqual(states(lab), ['ok', 'ok']);
  assert.equal(evaluate(lab).load['A|0/9'], 100);
});
test('two switches: the VLAN missing on either end cuts off the far display only', () => {
  for (const [a, b] of [[{}, {}], [TRUNK, {}], [{}, TRUNK]]) assert.deepEqual(states(after(two(a, b), 3600)), ['ok', 'none']);
});
test('two switches: a link in the wrong VLAN leaves B without a roll call', () => {
  const lab = two({}, {}, { endpoints: [sender('ENC', '0/1', G, 100, 'B'), viewer('D2', '0/2', G, 'B')] });
  assert.deepEqual([0, 600].map(t => statusOf(after(lab, t), 'D2')), ['ok', 'none']);
});
test('two switches: a slow link breaks up the far display only', () => {
  const lab = two({ ...TRUNK, speed: 50 }, TRUNK);
  assert.deepEqual(states(lab), ['ok', 'degraded']);
});
test('a ring of switches does not hang', () => {
  const link = (a, b) => ({ a: [a, '0/9'], b: [b, '0/10'] });
  const lab = net({ switches: ['A', 'B', 'C'], links: [link('A', 'B'), link('B', 'C'), link('C', 'A')], endpoints: [sender('ENC', '0/1', G), viewer('D2', '0/2', G, 'C')],
    change: l => { for (const s of Object.values(l.switches)) for (const p of ['0/9', '0/10']) Object.assign(s.ports[p], structuredClone(TRUNK)); } });
  assert.equal(statusOf(after(lab, 3600), 'D2'), 'ok');
});
test('without fast leave, the switch keeps a shared port even when no querier is running', () => {
  const lab = net({ querier: false, endpoints: [sender('E1', '0/1', G), sender('E2', '0/3', H), viewer('D1', '0/2', G), viewer('D2', '0/2', G)] });
  changeSource(lab, 'D1', H);
  assert.deepEqual([120, 599, 600].map(t => statusOf(after(lab, t), 'D2')), ['ok', 'ok', 'none']);
});
