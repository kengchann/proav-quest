// Mission 302: the right fix passes, near misses do not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mission, begin, play, goals, states } from './helpers.mjs';

const m = mission(302), start = () => begin(m);
const GLOBAL = ['enable', 'configure', 'set igmp querier', 'exit'], VLAN = ['vlan database', 'set igmp querier 20', 'exit'];
const ALL_OK = ['ok', 'ok', 'ok', 'ok'], ALL_GONE = ['none', 'none', 'none', 'none'];
const after = lines => goals(m, play(start(), lines).lab);

test('302: displays play at first and all freeze at exactly 10 minutes', () => {
  assert.deepEqual(states(play(start(), ['wait 599s']).lab), ALL_OK);
  const r = play(start(), ['wait 10m']);
  assert.deepEqual(states(r.lab), ALL_GONE);
  assert.deepEqual(r.events.map(e => [e.at, e.to]), Array(4).fill([600, 'none']));
  assert.match(play(r.lab, ['enable', 'show igmpsnooping group']).out, /No groups/);
  assert.match(play(r.lab, ['streams']).out, /DEC-1 .*FROZEN/);
});
test('302: the fix passes, before the freeze', () => assert.deepEqual(after([...GLOBAL, ...VLAN, 'wait 30m']), [true, true]));
test('302: the fix passes in the other order', () => assert.deepEqual(after(['enable', ...VLAN, 'configure', 'set igmp querier', 'end', 'wait 30m']), [true, true]));
test('302: the fix passes with short forms', () => assert.deepEqual(after(['en', 'conf', 'set ig q', 'ex', 'vl d', 'set ig q 20', 'end', 'wait 30m']), [true, true]));
test('302: after a freeze the pictures return, and the 30 minutes start again', () => {
  const late = play(start(), ['wait 12m', ...GLOBAL, ...VLAN]).lab;
  assert.deepEqual(states(late), ALL_OK);
  assert.deepEqual(goals(m, play(late, ['wait 1799s']).lab), [true, false]);
  assert.deepEqual(goals(m, play(late, ['wait 1799s', 'wait 1s']).lab), [true, true]);
});
test('302: turning the querier off again takes the goals away', () => {
  const lab = play(start(), [...GLOBAL, ...VLAN, 'wait 30m', 'configure', 'no set igmp querier', 'end', 'wait 11m']).lab;
  assert.deepEqual(goals(m, lab), [false, false]);
});
for (const [name, lines] of Object.entries({
  'doing nothing': ['wait 30m'],
  'the whole-switch half only': [...GLOBAL, 'wait 30m'],
  'the VLAN half only': ['enable', ...VLAN, 'wait 30m'],
  'the wrong VLAN': [...GLOBAL, 'vlan database', 'set igmp querier 1', 'end', 'wait 30m'],
  'turning snooping off': ['enable', 'vlan database', 'no set igmp 20', 'end', 'wait 30m'],
  'a new querier address': ['enable', 'configure', 'set igmp querier address 10.20.0.9', 'end', 'wait 30m'],
  'restarting the displays': ['wait 10m', 'move DEC-1 0/5', 'move DEC-2 0/6', 'move DEC-3 0/7', 'move DEC-4 0/8', 'wait 30m'],
  'an unrelated VLAN': ['enable', 'vlan database', 'vlan 30', 'end', 'wait 30m']
})) test('302: not solved by ' + name, () => assert.deepEqual(after(lines), [false, false]));
test('302: the fix does not count while a display is switched off', () =>
  assert.deepEqual(after([...GLOBAL, ...VLAN, 'configure', 'interface 0/8', 'shutdown', 'end', 'wait 30m']), [true, false]));
