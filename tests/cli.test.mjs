import test from 'node:test';
import assert from 'node:assert/strict';
import { runLine, complete, promptOf } from '../src/engine/cli.js';
import { mission, begin, play, errorOf } from './helpers.mjs';

const start = () => begin(mission(302));
const at = (...lines) => play(start(), lines).lab;
const sw = lab => lab.switches['FOH-SW1'];

test('modes and prompts', () => {
  const steps = [
    ['enable', '(FOH-SW1) #'], ['vlan database', '(FOH-SW1) (Vlan)#'], ['exit', '(FOH-SW1) #'], ['configure', '(FOH-SW1) (Config)#'],
    ['interface 0/3', '(FOH-SW1) (Interface 0/3)#'], ['exit', '(FOH-SW1) (Config)#'], ['interface 0/1-0/4', '(FOH-SW1) (Interface 0/1-0/4)#'],
    ['^z', '(FOH-SW1) #'], ['configure', '(FOH-SW1) (Config)#'], ['end', '(FOH-SW1) #'], ['^z', '(FOH-SW1) >'], ['enable', '(FOH-SW1) #'], ['exit', '(FOH-SW1) >'], ['exit', '(FOH-SW1) >']
  ];
  let lab = start();
  assert.equal(promptOf(lab), '(FOH-SW1) >');
  for (const [line, prompt] of steps) { lab = play(lab, [line]).lab; assert.equal(promptOf(lab), prompt, line); }
});
test('short forms give the same output as the full command, in any case', () => {
  const lab = at('enable'), full = play(lab, ['show igmpsnooping querier']).out;
  for (const l of ['sh ig q', 'SHOW IGMP QUER', '  show   igmpsnooping  querier  ']) assert.equal(play(lab, [l]).out, full, l);
});
test('an unclear short form lists the choices and changes nothing', () => {
  const lab = at('enable', 'configure', 'interface 0/1');
  assert.match(errorOf(lab, 'vlan p 20'), /could be: participation, pvid/);
  assert.deepEqual(runLine(lab, 'vlan p 20', {}).lab, lab);
});
test('a full word wins over a longer word that starts the same way', () => {
  assert.match(play(at('enable'), ['show igmpsnooping']).out, /^Admin Mode/);
  assert.match(play(start(), ['show vlan 20']).out, /^VLAN ID: 20\n/);
});
test('incomplete, unknown and wrong-mode commands each say what is going on', () => {
  assert.match(errorOf(start(), 'show'), /needs more/);
  assert.match(errorOf(start(), 'show running-config'), /not in this simulator.*may still have it/);
  assert.match(errorOf(start(), 'configure'), /works in privileged mode/);
  assert.match(errorOf(at('enable'), 'set igmp querier'), /works in Config mode/);
  assert.match(errorOf(at('enable'), 'set igmp querier 20'), /works in VLAN mode/);
  assert.match(errorOf(start(), 'show igmpsnooping'), /# prompt.*enable/);
  errorOf(at('enable', 'configure'), 'interface range 0/1-0/4');
});
test('bad values are refused', () => {
  const vlan = at('enable', 'vlan database'), conf = at('enable', 'configure');
  for (const l of ['vlan 0', 'vlan 4094', 'vlan abc', 'vlan 1.5', 'vlan -3']) errorOf(vlan, l);
  for (const l of ['set igmp querier address 10.20.0.256', 'set igmp querier address 10.20.0', 'interface 0/99', 'interface 1/0/1', 'interface 0/4-0/1', 'interface 0/9-0/12']) errorOf(conf, l);
  assert.match(errorOf(vlan, 'set igmp querier 99'), /VLAN 99 does not exist/);
});
test('a range changes every port in it and no other', () => {
  const s = sw(at('enable', 'configure', 'interface 0/9-0/10', 'vlan participation include 20', 'vlan pvid 20', 'vlan tagging 20'));
  for (const p of ['0/9', '0/10']) assert.deepEqual([s.ports[p].member, s.ports[p].pvid, s.ports[p].tagged], [[1, 20], 20, [20]], p);
  assert.deepEqual(s.ports['0/8'], sw(start()).ports['0/8']);
});
test('typing a command twice is the same as once', () => {
  const lines = ['enable', 'vlan database', 'set igmp querier 20'];
  assert.deepEqual(at(...lines, 'set igmp querier 20'), at(...lines));
});
test('no-forms undo a setting', () => {
  assert.deepEqual(sw(at('enable', 'vlan database', 'set igmp querier 20', 'no set igmp querier 20')).igmp, sw(start()).igmp);
  assert.equal(sw(at('enable', 'configure', 'set igmp querier', 'no set igmp querier')).igmp.querier.global, false);
  assert.equal(sw(at('enable', 'configure', 'interface 0/5', 'shutdown', 'no shutdown')).ports['0/5'].admin, true);
});
test('? lists what fits here', () => {
  assert.match(play(start(), ['?']).out, /enable/);
  assert.doesNotMatch(play(start(), ['?']).out, /configure/);
  assert.match(play(at('enable'), ['show igmpsnooping ?']).out, /<enter>[^]*<vlan>[^]*querier/);
  assert.equal(play(at('enable'), ['show ig?']).out.trim().split('\n').length, 1);
  errorOf(start(), 'zzz ?');
});
test('| include filters lines, ignoring case', () => {
  assert.match(play(at('enable'), ['show igmpsnooping 20 | include "membership"']).out, /^Group Membership Interval \(secs\)\.+ 600$/);
  assert.equal(play(start(), ['show vlan | inc "av-video" | i 20']).out.split('\n').length, 1);
  errorOf(start(), 'show vlan | sort');
  errorOf(start(), 'show vlan |');
});
test('Tab completes a word, or as far as it is certain', () => {
  const tab = (line, lab = start()) => complete(lab, line);
  assert.equal(tab('sh').line, 'show ');
  assert.equal(tab('show ig', at('enable')).line, 'show igmpsnooping ');
  assert.equal(tab('str').line, 'streams ');
  const two = tab('vlan p', at('enable', 'configure', 'interface 0/1'));
  assert.deepEqual([two.line, two.words], ['vlan p', ['participation', 'pvid']]);
  assert.equal(tab('zzz').line, 'zzz');
  assert.equal(tab('show zzz ').line, 'show zzz ');
});
test('wait understands seconds, minutes and hours, within limits', () => {
  assert.deepEqual(['wait 90s', 'wait 5m', 'wait 1h', 'WAIT 2M'].map(l => play(start(), [l]).lab.now), [90, 300, 3600, 120]);
  for (const l of ['wait', 'wait 10', 'wait 0m', 'wait -5m', 'wait 5h', 'wait 1.5m', 'wait 5 m']) errorOf(start(), l);
});
test('move re-patches a device and refuses bad ones', () => {
  assert.equal(at('move dec-1 0/3').endpoints.find(e => e.name === 'DEC-1').port, '0/3');
  assert.match(errorOf(start(), 'move DEC-1 0/6'), /already in use by DEC-2/);
  assert.match(errorOf(start(), 'move DEC-9 0/3'), /No device/);
  assert.match(errorOf(start(), 'move DEC-1 0/44'), /no port/);
});
test('game commands work in every mode; connect starts at the > prompt', () => {
  for (const lines of [[], ['enable'], ['enable', 'configure'], ['enable', 'vlan database'], ['enable', 'configure', 'interface 0/1']]) play(at(...lines), ['streams', 'wait 1s']);
  assert.equal(promptOf(at('enable', 'connect foh-sw1')), '(FOH-SW1) >');
  assert.match(errorOf(start(), 'connect nowhere'), /FOH-SW1/);
});
test('submit passes the whole answer on, spaces included', () => {
  let got; runLine(start(), 'submit two words', { submit: a => { got = a; return {}; } });
  assert.equal(got, 'two words');
});
test('man and help describe commands', () => {
  assert.match(play(start(), ['man set igmp querier']).out, /VLAN mode/);
  assert.match(play(start(), ['help']).out, /wait <time>/);
  errorOf(start(), 'man'); errorOf(start(), 'man nothing');
});
test('show output follows the state', () => {
  assert.match(play(at('enable', 'configure', 'set igmp querier', 'end'), ['show igmpsnooping querier']).out, /^Admin Mode\.+ Enable$/m);
  assert.match(play(at('enable'), ['wait 100s', 'show igmpsnooping group']).out, /0\/5 +IGMPv2 +500/);
  assert.match(play(at('enable', 'configure', 'interface 0/5', 'shutdown', 'end'), ['show port all']).out, /0\/5 +Disable +Auto +Down/);
  assert.doesNotMatch(play(at('enable'), ['show mac-addr-table vlan 20']).out, /0\/10/);
});
test('strange input never throws and never changes the lab it was given', () => {
  const lab = start(), copy = JSON.stringify(lab);
  for (const l of ['', '   ', '|', '| include x', '?', '??', 'constructor', '__proto__', 'show __proto__', 'connect __proto__', 'connect constructor', 'move __proto__ 0/1', 'move DEC-1 constructor',
    'show vlan 0020', '<script>alert(1)</script>', 'é ñ 你好', 'show '.repeat(500), 'x'.repeat(20000), 'enable', 'wait 1h', 'move DEC-1 0/9']) {
    const r = runLine(lab, l, {});
    assert.equal(typeof r.out + typeof r.err, 'stringstring', l.slice(0, 40));
    promptOf(r.lab);
    complete(lab, l);
  }
  assert.equal(JSON.stringify(lab), copy);
});
