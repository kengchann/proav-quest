import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../scripts/build.mjs';
import { makeLab } from '../src/engine/state.js';
import { simulate } from '../src/engine/traffic.js';
import { runLine } from '../src/engine/cli.js';
import { goalMet } from '../src/engine/checks.js';

export const { data, problems } = loadContent();
export const mission = id => structuredClone(data.missions.find(m => m.id === id));
export const begin = m => simulate(makeLab(m)).lab;

// Types lines one after the other. Any error fails the test.
export function play(lab, lines) {
  let r = { lab, out: '', events: [] };
  for (const l of lines) { r = runLine(r.lab, l, {}); assert.equal(r.err, '', l + ': ' + r.err); }
  return r;
}
export const errorOf = (lab, line) => { const r = runLine(lab, line, {}); assert.notEqual(r.err, '', line + ' should give an error'); return r.err; };
export const statusOf = (lab, name) => lab.endpoints.find(e => e.name === name).status;
export const states = lab => lab.endpoints.filter(e => e.wants).map(e => e.status);
// The network goals only. Answers are checked in saving.test.mjs.
export const goals = (m, lab) => m.goals.filter(g => g.type !== 'answer').map(g => goalMet(g, lab));

// A small network for traffic tests. VLAN 20 on ports 1 to 8, with a querier unless told otherwise.
export function net({ querier = true, snooping = true, fastLeave = false, switches = ['A'], links = [], endpoints, change = () => {} }) {
  const lab = makeLab({ rev: 1, setup: {
    switches: switches.map((name, i) => ({
      name, ports: '0/1-0/10', vlans: { 20: 'AV' }, access: { 20: ['0/1-0/8'] },
      igmp: { global: true, vlans: { 20: { snooping, fastLeave, membership: 600, maxResponse: 120 } },
        querier: { global: querier && i === 0, address: '10.20.0.1', interval: 60, vlans: [20] } }
    })),
    links, endpoints
  } });
  change(lab);
  return simulate(lab).lab;
}
export const sender = (name, port, group, mbps = 100, sw = 'A') => ({ name, sw, port, mac: name, sends: [{ group, mbps }] });
export const viewer = (name, port, wants, sw = 'A') => ({ name, sw, port, mac: name, wants });

// Typing helpers. They start and end at the > prompt.
export const VLAN = (...l) => ['enable', 'vlan database', ...l, 'exit', 'exit'];
export const CONF = (...l) => ['enable', 'configure', ...l, 'exit', 'exit'];
export const PORT = (p, ...l) => CONF('interface ' + p, ...l, 'exit');
const NOTHING = { 'doing nothing': ['wait 30m'], 'an unrelated VLAN': [...VLAN('vlan 77'), 'wait 30m'], 'a new querier address': [...CONF('set igmp querier address 10.20.0.9'), 'wait 30m'] };
// The right fixes finish the network goals of a mission, and the wrong ones do not.
export function check(id, right, wrong) {
  const m = mission(id), after = lines => goals(m, play(begin(m), lines).lab);
  for (const [name, lines] of Object.entries(right)) test(id + ': solved by ' + name, () => assert.ok(after(lines).every(Boolean), JSON.stringify(after(lines))));
  for (const [name, lines] of Object.entries({ ...NOTHING, ...wrong })) test(id + ': not solved by ' + name, () => assert.ok(!after(lines).every(Boolean)));
}
