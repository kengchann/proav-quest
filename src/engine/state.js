// Builds the state of one mission: switches, cables, devices and a clock.
// Everything is plain data, so it can be copied, saved and compared.
import { newTree, newDrill, refreshTree } from './tree.js';
import { newL3, newFace, newPool } from './ip.js';
import { newQueues } from './audio.js';
import { configOf, newMonitor } from './control.js';
import { newStack, newStackDrill } from './stack.js';
import { newErrors } from './errors.js';

export const clone = x => JSON.parse(JSON.stringify(x));

// "0/1-0/10" -> ["0/1", ..., "0/10"]. A single port gives a list of one, and a comma joins several lists.
export function expandPorts(text) {
  if (String(text).includes(',')) return String(text).split(',').flatMap(expandPorts);
  const [a, b] = String(text).split('-');
  if (!b) return [a];
  const cut = p => [p.slice(0, p.lastIndexOf('/') + 1), Number(p.slice(p.lastIndexOf('/') + 1))];
  const [base, from] = cut(a), [base2, to] = cut(b);
  if (base !== base2 || to < from) return [];
  return Array.from({ length: to - from + 1 }, (_, i) => base + (from + i));
}

// The last source change somebody made: when, on which display, and who was still watching the old source.
export const noChange = () => ({ at: null, name: null, left: [] });

// The most power one port can give, in milliwatts.
export const MAX_POE = 32000;

function makeSwitch(spec) {
  const sw = buildSwitch(spec);
  if (!spec.files) return sw;
  // files: the saved configurations. "startup" and "backup" say what is different there; without "backup", that file is empty.
  const file = change => configOf(buildSwitch({ ...spec, ...change }));
  return { ...sw, back: 0, log: clone(spec.log || []), files: { startup: file(spec.files.startup), backup: spec.files.backup ? file(spec.files.backup) : {}, boots: 0 } };
}
function buildSwitch(spec) {
  const ports = {};
  for (const name of expandPorts(spec.ports)) {
    ports[name] = { admin: true, speed: spec.speed || 1000, desc: '', pvid: 1, member: [1], tagged: [], fastLeave: false,
      ...(spec.ptp && { ptp: !(spec.ptp.off || []).includes(name) }),
      ...(spec.qos && { trust: 'dot1p', strict: [], eee: (spec.qos.eee || []).flatMap(expandPorts).includes(name) }),
      ...(spec.avb && { msrp: (spec.avb.ports || []).flatMap(expandPorts).includes(name) }),
      ...(spec.stp && { edge: false, guarded: false, lag: null }),
      ...(spec.poe && !(spec.fast || []).flatMap(expandPorts).includes(name) && { poe: { on: true, limitType: 'class', limit: MAX_POE, ...(spec.poe.budget && { priority: 'low' }) } }),
      ...(spec.fast && { fixed: 0 }) };
  }
  // fast: the 10G ports. In these missions, the speed of a port can be set.
  for (const p of (spec.fast || []).flatMap(expandPorts)) ports[p].speed = 10000;
  // The LAGs. They are ports too: VLANs, joins and traffic belong to the LAG, not to its members.
  if (spec.stp && !spec.guest) for (const n of [1, 2]) {
    const { ports: members = [], ...conf } = spec.lags?.[n] || {};
    ports['lag ' + n] = { admin: true, speed: 1000, desc: '', pvid: 1, member: [1], tagged: [], fastLeave: false, edge: false, guarded: false, lag: null, static: false, ...clone(conf) };
    for (const p of members.flatMap(expandPorts)) ports[p].lag = 'lag ' + n;
  }
  const vlans = { 1: { name: 'default' } };
  for (const [id, name] of Object.entries(spec.vlans || {})) vlans[id] = { name };
  // access: ports that carry one VLAN, untagged
  for (const [id, list] of Object.entries(spec.access || {})) {
    for (const p of list.flatMap(expandPorts)) Object.assign(ports[p], { pvid: Number(id), member: [Number(id)] });
  }
  for (const [p, change] of Object.entries(spec.portConfig || {})) Object.assign(ports[p], clone(change));
  // ready: ports that already trust DSCP and serve queues 5 and 6 first
  for (const p of (spec.qos?.ready || []).flatMap(expandPorts)) Object.assign(ports[p], { trust: 'ip-dscp', strict: [5, 6] });
  return { name: spec.name, model: spec.model, ports, vlans, igmp: clone(spec.igmp), ...(spec.stack && { stack: newStack(spec.stack) }), ...(spec.files && { mon: { ...newMonitor(), ...clone(spec.mon || {}) } }), ...(spec.mgmt && { mgmt: clone(spec.mgmt) }),
    ...(spec.poe && spec.poe.budget && { power: { budget: spec.poe.budget, threshold: 90 } }), ...(spec.version && { version: spec.version }), ...(spec.mac && { mac: spec.mac }),
    ...(spec.stp && { stp: { on: true, priority: 32768, guard: false, ...clone(spec.stp) } }), ...(spec.guest && { guest: true }),
    ...(spec.l3 && { l3: newL3(clone(spec.l3)) }), ...(spec.ptp && { ptp: { on: spec.ptp.on !== false } }),
    ...(spec.qos && { qos: { trust: 'dot1p', strict: [], queues: Object.assign(newQueues(), spec.qos.queues) } }), ...(spec.avb && { avb: { as: !!spec.avb.as, msrp: !!spec.avb.msrp } }) };
}

export function makeLab(mission) {
  const s = mission.setup, stp = s.switches.some(x => x.stp), l3 = s.switches.some(x => x.l3);
  const switches = {};
  for (const spec of s.switches) switches[spec.name] = makeSwitch(spec);
  return {
    rev: mission.rev,
    now: 0,                       // seconds since the mission began
    startClock: s.clock || '18:00',
    switches,
    ...(s.profiles && { profiles: clone(s.profiles) }),   // the network profiles of the control page
    ...(s.errors && { errors: newErrors(switches, s.errors) }),   // counters of damaged frames
    ...(s.switches.some(x => x.stack) && { stackDrill: newStackDrill() }),
    links: clone(s.links || []),  // [{ a: [switch, port], b: [switch, port] }]
    endpoints: s.endpoints.map(e => Object.assign({ sends: [], wants: null, had: false, status: null, ...((e.ptp || e.plays) && { sound: null }), ...(e.power && { on: null }), ...(stp && e.wants && { route: '', heal: 0 }), ...(l3 && { ip: '', mask: '', gw: '', dhcp: 0, server: '' }) }, clone(e))),
    memberships: [],              // { sw, vlan, group, port, expires }
    queriers: [],                 // active queriers at the last look, as "switch|vlan"
    nextQuery: null,
    okSince: null,                // when every stream last became ok, or null
    change: noChange(),
    booted: false,
    ...(stp && { tree: newTree(), drill: newDrill() }),   // spanning tree, and the last cable somebody pulled
    console: { sw: s.switches[0].name, mode: 'user', ports: [] }
  };
}

export function clockText(lab, at = lab.now) {
  const [h, m] = lab.startClock.split(':').map(Number);
  const t = h * 3600 + m * 60 + at;
  const two = n => String(n).padStart(2, '0');
  return two(Math.floor(t / 3600) % 24) + ':' + two(Math.floor(t / 60) % 60) + ':' + two(t % 60);
}

// Is this saved lab safe to continue? It must have everything a new lab has, with the same kinds of values.
const MODES = ['user', 'priv', 'vlan', 'config', 'if', 'ifvlan', 'pool'];
function sameShape(got, model) {
  if (model === null) return got === null || typeof got === 'string' || Number.isFinite(got);
  if (typeof model === 'number') return Number.isFinite(got);
  if (Array.isArray(model)) return Array.isArray(got);
  if (typeof model !== 'object') return typeof got === typeof model;
  return !!got && typeof got === 'object' && !Array.isArray(got) && Object.keys(model).every(k => Object.hasOwn(got, k) && sameShape(got[k], model[k]));
}
export function usableLab(got, model) {
  if (!sameShape(got, model) || got.now < 0) return false;
  const good = end => Array.isArray(end) && Object.hasOwn(got.switches, end[0]) && Object.hasOwn(got.switches[end[0]].ports, end[1]);
  if (got.links.length !== model.links.length || !got.links.every(l => l && good(l.a) && good(l.b))) return false;
  if (model.tree) {
    if (Object.values(got.switches).some(s => Object.values(s.ports).some(p => p.lag && !Object.hasOwn(s.ports, p.lag)))) return false;
    refreshTree(got);
  }
  for (const { l3 } of Object.values(got.switches)) if (l3 && !(Object.values(l3.vlans).every(f => sameShape(f, newFace())) && Object.values(l3.dhcp.pools).every(p => sameShape(p, newPool())))) return false;
  // The saved configurations must hold everything that a switch has.
  for (const s of Object.values(got.switches)) if (s.files && ![s.files.startup, ...(Object.keys(s.files.backup).length ? [s.files.backup] : [])].every(c => c && Object.values(c.ports || {}).every(p => sameShape(p, { admin: true, desc: '', pvid: 1, member: [], tagged: [] })) && sameShape(c, configOf(model.switches[s.name])))) return false;
  const { sw, mode, ports } = got.console, here = Object.hasOwn(got.switches, sw) && got.switches[sw];
  // Inside a VLAN interface or a DHCP pool, "ports" holds the VLAN or the name of the pool.
  const place = mode === 'ifvlan' ? here?.l3?.vlans : mode === 'pool' ? here?.l3?.dhcp.pools : here?.ports;
  return !!here && MODES.includes(mode) && (!['if', 'ifvlan', 'pool'].includes(mode) || ports.length > 0) && !!place && ports.every(p => Object.hasOwn(place, p)) &&
    got.endpoints.length === model.endpoints.length && got.endpoints.every((e, i) => sameShape(e, model.endpoints[i]) && Object.hasOwn(got.switches[e.sw]?.ports || {}, e.port)) &&
    got.memberships.every(m => sameShape(m, { sw: '', vlan: 0, group: '', port: '', expires: 0 }) && !!got.switches[m.sw]?.ports[m.port]) &&
    Object.values(got.switches).every(s => s.igmp.querier.interval > 0);
}
