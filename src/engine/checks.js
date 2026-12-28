// Goal checks. Goals look at the state of the lab, never at what was typed.
import { allCabled, lagBetween, rootSeen } from './tree.js';
import { vlanOf, hasLink, connected, portUp, portRate } from './reach.js';
import { corrects } from './clock.js';
import { listeners, firstAllWay, reservedAllWay, awakeAllWay } from './audio.js';
import { snoops } from './spread.js';
import { clone } from './state.js';
import { ipNum, sameNet } from './ip.js';
import { unsaved, profileOf } from './control.js';
import { talks } from './routing.js';
import { isRing, unitOf } from './stack.js';
import { countOf } from './errors.js';
import { queries, evaluate, answers } from './traffic.js';

const device = (lab, name) => lab.endpoints.find(e => e.name === name);
const portOf = (lab, ep) => lab.switches[ep.sw].ports[ep.port];
// The port that leads to a device, or to the switch with this name.
const labelled = (lab, name) => {
  const ep = device(lab, name);
  if (ep) return portOf(lab, ep);
  const [sw, port] = lab.links.find(l => l.b[0] === name).a;
  return lab.switches[sw].ports[port];
};
// Exactly these devices are in the VLAN. With "only", their ports are in no other VLAN.
const inside = (lab, g) => {
  const here = lab.endpoints.filter(e => vlanOf(lab, e) === g.vlan);
  return here.length === g.names.length && here.every(e => g.names.includes(e.name) && (!g.only || portOf(lab, e).member.every(v => v === g.vlan)));
};

const rootFor = (lab, name) => Object.values(lab.switches).every(s => s.guest || rootSeen(lab, s.name)?.root === name);

// "homes" says which VLAN each device must still be in, so nobody solves a routing mission by moving a device.
const atHome = (lab, g) => Object.entries(g.homes || {}).every(([name, vlan]) => vlanOf(lab, device(lab, name)) === vlan);

const onlyIn = (p, vlan) => p.pvid === vlan && p.member.length === 1 && p.member[0] === vlan && !p.tagged.length;

export const GOALS = {
  // the console is past user mode
  login: { needs: [], test: lab => lab.console.mode !== 'user' },
  // this device has a link on this port, and the ports in "keepOff" are still off
  link: { needs: ['name', 'port'], test: (lab, g) => {
    const ep = device(lab, g.name), { ports } = lab.switches[ep.sw];
    return ep.port === g.port && hasLink(lab, ep) && (g.keepOff || []).every(p => !ports[p].admin);
  } },
  // the port of each device, or of a switch, carries a description with the right word: { "SRV-1": "server" }.
  // "words" lists the words of all devices in the mission, so a label that names several of them does not count.
  labels: { needs: ['labels', 'words'], test: (lab, g) => Object.entries(g.labels).every(([name, word]) => {
    const text = labelled(lab, name).desc.toLowerCase();
    return text.includes(word) && g.words.every(w => w === word || !text.includes(w));
  }) },
  // these ports of a switch belong to one VLAN and to nothing else, with or without a device
  sockets: { needs: ['sw', 'ports', 'vlan'], test: (lab, g) => g.ports.every(p => { const x = lab.switches[g.sw].ports[p]; return x.admin && x.pvid === g.vlan && x.member.length === 1 && x.member[0] === g.vlan && !x.tagged.length; }) },
  // the VLAN exists on every switch
  vlan: { needs: ['vlan'], test: (lab, g) => Object.values(lab.switches).every(sw => !!sw.vlans[g.vlan]) },
  inside: { needs: ['vlan', 'names'], test: inside },
  // the same, on ports that carry nothing else, and all of them can reach each other
  room: { needs: ['vlan', 'names'], test: (lab, g) => inside(lab, { ...g, only: true }) && g.names.every(a => g.names.every(b => a === b || connected(lab, device(lab, a), device(lab, b)))) },
  // every display shows a picture, and no device outside gets video that it did not ask for
  playing: { needs: [], test: lab => { const r = evaluate(lab); return !r.swamped.length && r.streams.every(s => s.status === 'ok' || s.status === 'flooding'); } },
  // a PoE device is on, and the moment when it needs more power has passed
  awake: { needs: ['name'], test: (lab, g) => { const ep = device(lab, g.name); return lab.now >= ep.power.at && hasLink(lab, ep); } },
  // spanning tree is on everywhere, every cable is connected, and there is no storm: one cable waits as a spare
  spare: { needs: [], test: lab => Object.values(lab.switches).every(s => s.stp.on) && allCabled(lab) && !lab.tree.storm.length },
  // this switch is the root for all others, with every cable connected
  root: { needs: ['sw'], test: (lab, g) => allCabled(lab) && rootFor(lab, g.sw) },
  // these ports are edge ports, protected by BPDU guard
  guarded: { needs: ['sw', 'ports'], test: (lab, g) => { const s = lab.switches[g.sw]; return s.stp.on && s.stp.guard && g.ports.every(p => s.ports[p].edge); } },
  // after this many seconds, this switch is still the root and every display plays
  after: { needs: ['seconds', 'sw'], test: (lab, g) => lab.now >= g.seconds && rootFor(lab, g.sw) && evaluate(lab).streams.every(s => s.status === 'ok') },
  // a LAG with enough working cables joins these two switches. With "lacp", both ends use LACP
  bundle: { needs: ['between', 'members'], test: (lab, g) => { const e = lagBetween(lab, ...g.between); return !!e && e.members.length >= g.members && (!g.lacp || !lab.switches[e.a[0]].ports[e.a[1]].static); } },
  // somebody pulled a cable of a LAG for a minute or more, and no picture stopped
  survive: { needs: [], test: lab => lab.drill.at !== null && lab.drill.lag && lab.now - lab.drill.at >= 60 && lab.okSince !== null && lab.okSince <= lab.drill.at },
  // these pairs of devices answer each other, and the pairs in "apart" still do not
  talk: { needs: ['pairs'], test: (lab, g) => { const ok = ([a, b]) => talks(lab, device(lab, a), device(lab, b).ip); return atHome(lab, g) && g.pairs.every(ok) && !(g.apart || []).some(ok); } },
  // these devices have an address from this DHCP server, in this network, and outside the range that is kept free
  leased: { needs: ['names', 'server', 'network', 'mask'], test: (lab, g) => atHome(lab, g) && g.names.every(n => {
    const ep = device(lab, n);
    return ep.server === g.server && sameNet(ep.ip, g.network, g.mask) && ep.mask === g.mask && !(g.keep && ipNum(ep.ip) >= ipNum(g.keep[0]) && ipNum(ep.ip) <= ipNum(g.keep[1]));
  }) },
  // these displays play, each one in its own VLAN, and no other device gets video
  viewing: { needs: ['names'], test: (lab, g) => { const r = evaluate(lab); return atHome(lab, g) && !r.swamped.length && r.streams.filter(s => g.names.includes(s.receiver)).every(s => s.status === 'ok'); } },
  // these devices all follow this clock. With "backup": if it disappears, they all follow that one instead
  clock: { needs: ['names', 'leader'], test: (lab, g) => {
    const all = (l, names, leader) => { const { clocks } = evaluate(l); return names.every(n => hasLink(l, device(l, n)) && clocks.find(c => c.name === n)?.leader === leader); };
    if (!all(lab, g.names, g.leader)) return false;
    if (!g.backup) return true;
    const without = clone(lab);
    delete device(without, g.leader).ptp;
    return all(without, g.names.filter(n => n !== g.leader), g.backup);
  } },
  // every switch corrects the PTP messages, on every port that is in use
  transparent: { needs: [], test: lab => Object.values(lab.switches).every(sw => corrects(sw, ...Object.keys(sw.ports).filter(p => portUp(lab, sw.name, p)))) },
  // sound and clock of these speakers go first at every switch on the way, also when no link is full
  first: { needs: ['names'], test: (lab, g) => g.names.every(n => firstAllWay(lab, device(lab, n))) },
  // no port that carries sound saves energy
  awakeports: { needs: [], test: lab => listeners(lab).every(e => awakeAllWay(lab, e)) },
  // AVB: every switch on the way to these speakers has a reservation for them
  reserved: { needs: ['names'], test: (lab, g) => g.names.every(n => reservedAllWay(lab, device(lab, n))) },
  // the cable between these two switches runs at this speed
  fastlink: { needs: ['between', 'speed'], test: (lab, g) => lab.links.some(l => g.between.every(n => [l.a[0], l.b[0]].includes(n)) && portUp(lab, ...l.a) && portRate(lab, ...l.a) >= g.speed) },
  // these PoE devices have power, now that every device on their switch needs its most
  poweredup: { needs: ['names'], test: (lab, g) => lab.endpoints.every(e => !e.power?.at || lab.now >= e.power.at) && g.names.every(n => hasLink(lab, device(lab, n))) },
  // both ends of a link send this VLAN with a tag, and still carry the VLAN they use without one
  trunk: { needs: ['vlan', 'ends'], test: (lab, g) => g.ends.every(([sw, port]) => { const p = lab.switches[sw].ports[port]; return p.admin && p.member.includes(g.vlan) && p.tagged.includes(g.vlan) && p.member.includes(p.pvid) && p.pvid !== g.vlan; }) },
  // everything plays, and every switch (or only "sw") would start with what it runs now. "ports": { "0/9": 10 } are settings that must still be there, "host" a logging host
  saved: { needs: [], test: (lab, g) => evaluate(lab).streams.every(s => s.status === 'ok') && Object.values(lab.switches).filter(s => !g.sw || s.name === g.sw).every(s => !unsaved(s)) &&
    Object.entries(g.ports || {}).every(([p, vlan]) => onlyIn(lab.switches[g.sw].ports[p], vlan)) && (!g.host || lab.switches[g.sw].mon.hosts.some(h => h.ip === g.host)) },
  // the switch has started again, and everything plays
  restarted: { needs: ['sw'], test: (lab, g) => { const s = lab.switches[g.sw]; return s.files.boots > 0 && !s.back && evaluate(lab).streams.every(x => x.status === 'ok'); } },
  // the backup file has these VLANs on these ports: the settings from before the change
  safe: { needs: ['sw', 'ports'], test: (lab, g) => { const { backup } = lab.switches[g.sw].files; return !!backup.ports && Object.entries(g.ports).every(([p, vlan]) => onlyIn(backup.ports[p], vlan)); } },
  // these ports have the settings of a network profile, however somebody made them
  profiled: { needs: ['sw', 'ports', 'profile'], test: (lab, g) => g.ports.every(p => lab.switches[g.sw].ports[p].admin && profileOf(lab, g.sw, p)?.name === g.profile) },
  // these switches send their log to this server, down to this severity, and they can reach it
  syslog: { needs: ['switches', 'ip', 'severity'], test: (lab, g) => g.switches.every(n => { const { mon } = lab.switches[n]; return mon.syslog && mon.hosts.some(h => h.ip === g.ip && h.port === 514 && h.sev >= g.severity) && answers(lab, n, g.ip); }) },
  // the monitoring program can read this switch and gets its traps, and nobody can change the switch with a community
  snmp: { needs: ['sw', 'ip', 'community'], test: (lab, g) => { const { communities: all, traps } = lab.switches[g.sw].mon; return all.some(c => c.name === g.community) && all.every(c => c.access === 'ro' && c.name !== 'public') && traps.some(t => t.ip === g.ip && t.name === g.community) && answers(lab, g.sw, g.ip); } },
  // the stack is a ring: all units are on, and any one stack cable may break
  ring: { needs: ['sw'], test: (lab, g) => isRing(lab.switches[g.sw]) },
  // the LAG between these two switches works on two or more units of the stack "sw"
  twounits: { needs: ['between', 'sw'], test: (lab, g) => { const e = lagBetween(lab, ...g.between); return !!e && new Set(e.members.map(m => unitOf(m[e.a[0] === g.sw ? 0 : 1]))).size > 1; } },
  // somebody pulled a stack cable ("cable"), or turned off this unit ("unit 1"), for a minute or more, and no picture stopped
  outlived: { needs: ['what'], test: (lab, g) => { const { at, what } = lab.stackDrill; return what === g.what && at !== null && lab.now - at >= 60 && lab.okSince !== null && lab.okSince <= at; } },
  // the counters of this port were cleared, and for this long no damaged frame arrived, while everything played
  errorfree: { needs: ['sw', 'port', 'minutes'], test: (lab, g) => { const c = countOf(lab, g.sw, g.port); return c.n === 0 && lab.now - c.since >= g.minutes * 60 && lab.okSince !== null && lab.okSince <= c.since + 60; } },
  // answered with "submit"; the game remembers the right answer
  answer: { needs: ['value'], test: () => false },
  // a querier is running for this VLAN on at least one switch
  querier: { needs: ['vlan'], test: (lab, g) => Object.values(lab.switches).some(sw => queries(sw, g.vlan)) },
  // snooping is on for this VLAN on every switch that has it
  snooping: { needs: ['vlan'], test: (lab, g) => Object.values(lab.switches).filter(sw => sw.vlans[g.vlan]).every(sw => snoops(sw, g.vlan)) },
  // every display plays, and no other device gets video it did not ask for
  clean: { needs: [], test: lab => { const r = evaluate(lab); return r.streams.every(s => s.status === 'ok') && !r.swamped.length; } },
  // fast leave works on the port of every display, set on the VLAN or on the port
  fastleave: { needs: ['vlan'], test: (lab, g) => lab.endpoints.filter(e => e.wants).every(e => lab.switches[e.sw].ports[e.port].fastLeave || !!lab.switches[e.sw].igmp.vlans[g.vlan]?.fastLeave) },
  // this switch can reach this address, and the answer comes back
  ping: { needs: ['from', 'ip'], test: (lab, g) => answers(lab, g.from, g.ip) },
  // somebody changed a source and no stream was disturbed. With "names": one of these changed while another of them was still watching the old source
  change: { needs: [], test: (lab, g) => {
    const { at, name, left } = lab.change;
    return at !== null && lab.okSince !== null && lab.okSince <= at && (!g.names || (g.names.includes(name) && left.some(n => g.names.includes(n))));
  } },
  // every picture and every sound has been ok, without a break, for this long
  held: { needs: ['minutes'], test: (lab, g) => lab.okSince !== null && lab.now - lab.okSince >= g.minutes * 60 }
};
export const goalMet = (goal, lab) => GOALS[goal.type].test(lab, goal);

export const SCENE_TYPES = ['term', 'join', 'querier', 'flood', 'leave', 'trunk', 'load', 'pic'];
