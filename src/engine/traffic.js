// The traffic model. simulate() is pure: it copies the lab, moves time forward and reports every stream.
//
// Simplifications, all listed in docs/VERIFY.md:
//  - With snooping on, multicast that no port has asked for is dropped, not flooded.
//  - A join is learned by every switch in the VLAN, on the port that leads back to the receiver.
//  - A querier asks at once when it is switched on, and receivers answer immediately.
import { clone } from './state.js';
import { refreshTree, cableAt, activeMembers, roleOf } from './tree.js';
import { snoops, spread } from './spread.js';
import { groupsOf, timing } from './clock.js';
import { copying, hearing } from './audio.js';
import { ndiLoad, copiesOut, finds } from './video.js';
import { endpointsAt, linkAt, portUp, hasLink, carries, vlanOf, reach, reachFrom, portRate } from './reach.js';
import { choose } from './stack.js';
import { damaged, wear } from './errors.js';
import { leaseAll, forget, routerTalks, routerQueriers } from './routing.js';

const DEFAULT_QUERY_INTERVAL = 60;

export function queries(sw, vlan) {
  // The manual: a querier does nothing on a VLAN where snooping is off.
  return !!(sw.igmp.querier.global && sw.igmp.querier.vlans.includes(Number(vlan)) && sw.vlans[vlan] && snoops(sw, vlan));
}
// The devices behind one line of the group table.
export const subscribers = (lab, m) => lab.endpoints.filter(e => groupsOf(e).includes(m.group) && reachFrom(lab, e).some(r => r.sw === m.sw && r.vlan === m.vlan && r.from === m.port));

// A receiver says "I want this group". Each snooping switch notes the port and starts the timer.
function report(lab, ep) {
  if (ep.ip === '') return;                         // without an address, a display cannot ask
  for (const group of groupsOf(ep)) for (const at of reachFrom(lab, ep)) {
    const sw = lab.switches[at.sw];
    if (!snoops(sw, at.vlan)) continue;
    const expires = lab.now + sw.igmp.vlans[at.vlan].membership;
    const old = lab.memberships.find(m => m.sw === at.sw && m.vlan === at.vlan && m.group === group && m.port === at.from);
    if (old) old.expires = expires;
    else lab.memberships.push({ sw: at.sw, vlan: at.vlan, group, port: at.from, expires });
  }
}
const activeQueriers = lab => [...new Set([...routerQueriers(lab), ...switchQueriers(lab)])];
const switchQueriers = lab => Object.values(lab.switches).flatMap(sw => Object.keys(sw.vlans).filter(v => queries(sw, v)).map(v => sw.name + '|' + v));
function ask(lab, key) {
  const [sw, vlan] = key.split('|');
  const heard = new Set(reach(lab, { sw, vlan: Number(vlan), from: null }).map(at => at.sw + '|' + at.vlan));
  for (const ep of lab.endpoints) if (heard.has(ep.sw + '|' + vlanOf(lab, ep))) report(lab, ep);
}
const interval = lab => Math.min(...lab.queriers.map(k => lab.switches[k.split('|')[0]].igmp.querier.interval || DEFAULT_QUERY_INTERVAL));

// Bring the lab up to date with its settings and the clock.
function settle(lab) {
  let caught = [];
  for (const sw of Object.values(lab.switches)) if (sw.stack) choose(sw.stack);
  if (lab.tree) {
    const r = refreshTree(lab);
    caught = r.caught;
    // The path changed: what was learned from other switches is wrong now, and every display is asked again at once.
    if (r.moved) { lab.memberships = lab.memberships.filter(m => endpointsAt(lab, m.sw, m.port).length); lab.endpoints.forEach(ep => report(lab, ep)); }
  }
  // A switch that has started again: every device behind it asks for its video.
  for (const sw of Object.values(lab.switches)) if (sw.back && sw.back <= lab.now) { sw.back = 0; lab.nextQuery = null; lab.endpoints.forEach(ep => report(lab, ep)); }
  if (!lab.booted) { lab.booted = true; lab.endpoints.forEach(ep => report(lab, ep)); }
  const now = activeQueriers(lab), fresh = now.filter(k => !lab.queriers.includes(k));
  lab.queriers = now;
  if (!now.length) lab.nextQuery = null;
  else if (fresh.length || lab.nextQuery === null || lab.nextQuery <= lab.now) {
    now.forEach(k => ask(lab, k));
    lab.nextQuery = lab.now + interval(lab);
  }
  lab.memberships = lab.memberships.filter(m => m.expires > lab.now && snoops(lab.switches[m.sw], m.vlan) && carries(lab, m.sw, m.port, m.vlan));
  return caught;
}
const speedOf = (lab, sw, port) => port.startsWith('lag') ? activeMembers(lab, sw, port).reduce((sum, p) => sum + lab.switches[sw].ports[p].speed, 0) : portRate(lab, sw, port);

// Where every stream goes right now: load on each port, and the status each receiver sees.
export function evaluate(lab) {
  const load = {}, got = {};
  for (const src of lab.endpoints) for (const s of src.sends) {
    const way = spread(lab, src, s.group);
    for (const k of way.hops) load[k] = (load[k] || 0) + s.mbps;
    for (const [name, g] of Object.entries(way.got)) got[name + '|' + s.group] = g;
  }
  const watching = ndiLoad(lab, load);
  // A storm fills every port that has a link.
  const storm = lab.tree ? lab.tree.storm : [];
  for (const sw of storm) for (const port of Object.keys(lab.switches[sw].ports)) if (portUp(lab, sw, port)) load[sw + '|' + port] = speedOf(lab, sw, port);
  const full = key => { const [sw, port] = key.split('|'); return load[key] > (port.startsWith('lag') ? lab.switches[sw].ports[port].speed : portRate(lab, sw, port)); };
  const hurt = g => !!lab.errors && (!!damaged(lab, g.src.sw, g.src.port) || g.path.some(k => damaged(lab, ...k.split('|'))));
  const streams = lab.endpoints.filter(e => e.wants).map(ep => {
    const g = got[ep.name + '|' + ep.wants];
    let status = 'ok', reason = '';
    if (!g) { status = 'none'; reason = ep.ip === '' ? 'no-address' : vlanOf(lab, ep) === null ? 'no-vlan' : 'not-forwarded'; }
    else if (ep.heal > lab.now) { status = 'none'; reason = 'new-path'; }          // spanning tree is changing over
    else if (storm.includes(g.from) || storm.includes(ep.sw)) { status = 'degraded'; reason = 'storm'; }
    else if (g.path.some(full)) { status = 'degraded'; reason = 'overload'; }
    else if (hurt(g)) { status = 'degraded'; reason = 'damaged'; }
    else if (g.flood) { status = 'flooding'; reason = 'snooping-off'; }
    return { receiver: ep.name, group: ep.wants, status, reason, ...(lab.tree && { route: g ? g.route : '' }) };
  });
  for (const { viewer, src, way } of watching) {
    const lost = !finds(lab, viewer), full1 = way && (copiesOut(lab, src) > portRate(lab, src.sw, src.port) || way.some(s => full(s.sw + '|' + s.to)));
    streams.push({ receiver: viewer.name, group: src.name, status: !way ? 'none' : full1 ? 'degraded' : 'ok', reason: lost ? 'not-found' : !way ? 'not-forwarded' : full1 ? 'overload' : '' });
  }
  // A laptop or touch panel only suffers from video that it never asked for.
  const swamped = lab.endpoints.filter(e => !e.wants && !e.sends.length && !e.ndi && load[e.sw + '|' + e.port] > 0).map(e => e.name);
  const copies = copying(lab, load), clocks = timing(lab, load);
  return { streams, load, swamped, clocks, copies, sounds: [...clocks.filter(c => c.sound), ...hearing(lab, load)] };
}

const NEW_PATH = 2;   // seconds without a picture when RSTP changes to another path

export function simulate(before, seconds = 0) {
  const lab = clone(before), end = lab.now + seconds, events = [];
  let result;
  const look = () => {
    for (const l of lab.links.filter(x => x.from !== undefined && !x.seen && lab.now >= x.from)) { l.seen = true; events.push({ at: lab.now, receiver: l.note, from: '', to: 'note' }); }
    for (const ep of leaseAll(lab)) { report(lab, ep); events.push({ at: lab.now, receiver: ep.name + ' has a new IP address from ' + ep.server + ': ' + ep.ip, from: '', to: 'note' }); }
    for (const [sw, port] of settle(lab)) events.push({ at: lab.now, receiver: sw + ' port ' + port, from: 'on', to: 'guarded' });
    result = evaluate(lab);
    if (lab.tree) {
      // A picture that moves to another path stops for a moment. One that was dark anyway just starts.
      for (const s of result.streams) {
        const ep = lab.endpoints.find(e => e.name === s.receiver);
        if (ep.route && s.route && ep.route !== s.route) ep.heal = lab.now + NEW_PATH;
        ep.route = s.route;
      }
      result = evaluate(lab);
    }
    for (const s of result.streams) {
      const ep = lab.endpoints.find(e => e.name === s.receiver);
      if (ep.status !== null && ep.status !== s.status) events.push({ at: lab.now, receiver: s.receiver, from: ep.status, to: s.status });
      ep.status = s.status;
      if (s.status !== 'none') ep.had = true;
    }
    for (const c of result.sounds) {
      const ep = lab.endpoints.find(e => e.name === c.name);
      if (ep.sound !== null && ep.sound !== c.sound) events.push({ at: lab.now, receiver: c.name, from: ep.sound, to: c.sound });
      ep.sound = c.sound;
    }
    for (const ep of lab.endpoints.filter(e => e.power)) {
      const on = hasLink(lab, ep) ? 1 : 0;
      if (ep.on !== null && ep.on !== on) events.push({ at: lab.now, receiver: ep.name, from: ep.on ? 'on' : 'off', to: on ? 'on' : 'off' });
      ep.on = on;
    }
    if (!result.streams.every(s => s.status === 'ok') || !result.sounds.every(c => c.sound === 'clean') || !result.copies.every(c => c.ok)) lab.okSince = null;
    else if (lab.okSince === null) lab.okSince = lab.now;
  };
  look();
  while (lab.now < end) {
    const was = lab.now;
    lab.now = Math.min(end, lab.nextQuery ?? Infinity, ...Object.values(lab.switches).map(s => s.back).filter(t => t > lab.now), ...lab.memberships.map(m => m.expires), ...lab.links.filter(l => l.from > lab.now).map(l => l.from), ...lab.endpoints.filter(e => e.heal > lab.now).map(e => e.heal), ...lab.endpoints.filter(e => e.power && e.power.at > lab.now).map(e => e.power.at));
    if (lab.errors) wear(lab, result.load, (sw, p) => portUp(lab, sw, p), lab.now - was);
    look();
  }
  return { lab, events, ...result };
}

// What a port sends and receives right now, in Mbps. A port never moves more than its speed.
export function rates(lab, sw, port) {
  const { load } = evaluate(lab), far = lab.tree && !port.startsWith('lag') ? cableAt(lab, sw, port) : linkAt(lab, sw, port), speed = speedOf(lab, sw, port);
  const sent = endpointsAt(lab, sw, port).reduce((sum, e) => sum + e.sends.reduce((n, s) => n + s.mbps, 0) + copiesOut(lab, e), 0);
  const cap = x => portUp(lab, sw, port) ? Math.min(x || 0, speed) : 0;
  return { tx: cap(load[sw + '|' + port]), rx: cap(far ? load[far[0] + '|' + far[1]] : sent) };
}
// Can this switch and this address talk? Both directions must work.
export function answers(lab, name, ip) {
  if (lab.switches[name].l3 && routerTalks(lab, name, ip)) return true;
  const home = lab.switches[name].mgmt;
  if (!home) return false;
  if (home.ip === ip) return true;
  if (lab.tree && lab.tree.storm.includes(name)) return false;      // lost in the storm
  const meets = (start, sw, vlan) => reach(lab, start).some(at => at.sw === sw && at.vlan === vlan), here = { sw: name, vlan: home.vlan, from: null };
  const ep = lab.endpoints.find(e => e.ip === ip), other = Object.values(lab.switches).find(s => s.mgmt && s.mgmt.ip === ip);
  if (ep) { const vlan = vlanOf(lab, ep); return vlan !== null && meets(here, ep.sw, vlan) && meets({ sw: ep.sw, vlan, from: ep.port }, name, home.vlan); }
  return !!other && meets(here, other.name, other.mgmt.vlan) && meets({ sw: other.name, vlan: other.mgmt.vlan, from: null }, name, home.vlan);
}
// The switch at the other end of a cable, and its port.
export const neighbour = (lab, sw, port) => portUp(lab, sw, port) ? (lab.tree ? cableAt(lab, sw, port) : linkAt(lab, sw, port)) : null;
// Role and state of a port in the spanning tree.
export function stpState(lab, sw, port) {
  if (!lab.switches[sw].stp.on || !portUp(lab, sw, port) || lab.switches[sw].ports[port].lag) return ['Disabled', 'Disabled'];
  const role = roleOf(lab, sw, port) || 'Designated';
  return [role === 'Alternate' ? 'Discarding' : 'Forwarding', role];
}
// The address of the querier this switch hears on a VLAN, if it is not the querier itself.
export function heardQuerier(lab, name, vlan) {
  for (const key of activeQueriers(lab)) {
    const [sw, v] = key.split('|');
    if (sw !== name && reach(lab, { sw, vlan: Number(v), from: null }).some(at => at.sw === name && at.vlan === vlan)) return routerQueriers(lab).includes(key) ? lab.switches[sw].l3.vlans[v].ip : lab.switches[sw].igmp.querier.address;
  }
  return null;
}

// The two things a device can do. Both change the lab they are given.
export function changeSource(lab, name, group) {
  const ep = lab.endpoints.find(e => e.name === name), old = ep.wants;
  ep.wants = group;
  if (ep.route) ep.route = '';
  lab.change = { at: lab.now, name, left: lab.endpoints.filter(o => o !== ep && o.wants === old).map(o => o.name) };
  for (const at of old ? reachFrom(lab, ep) : []) {
    const m = lab.memberships.find(x => x.sw === at.sw && x.vlan === at.vlan && x.group === old && x.port === at.from);
    if (!m) continue;
    const sw = lab.switches[at.sw], v = sw.igmp.vlans[at.vlan];
    const shared = lab.endpoints.some(o => o !== ep && o.wants === old && reachFrom(lab, o).some(r => r.sw === at.sw && r.vlan === at.vlan && r.from === at.from));
    if (v.fastLeave || sw.ports[at.from].fastLeave) m.expires = lab.now;       // gone at once, whoever else is there
    else if (!shared) m.expires = Math.min(m.expires, lab.now + v.maxResponse); // the switch asks first, then gives up
  }
  report(lab, ep);
}
export function moveEndpoint(lab, name, port) {
  const ep = lab.endpoints.find(e => e.name === name);
  // Pulling the cable takes the link down, so what the switch learned on that port goes too.
  if (endpointsAt(lab, ep.sw, ep.port).length === 1) lab.memberships = lab.memberships.filter(m => !(m.sw === ep.sw && m.port === ep.port));
  ep.port = port;
  if (ep.route) ep.route = '';
  if (ep.dhcp) forget(ep);                           // a new link: the device asks for an address again
  report(lab, ep);
}
// Somebody moves one end of a cable between two switches to another port. Everybody is asked again on the new link.
export function repatch(lab, end, port) {
  const [sw, old] = end, far = linkAt(lab, sw, old);
  if (lab.tree) { end[1] = port; return askAgain(lab); }     // the switches find the new way by themselves
  lab.memberships = lab.memberships.filter(m => !(m.sw === sw && m.port === old) && !(m.sw === far[0] && m.port === far[1]));
  end[1] = port;
  lab.endpoints.forEach(ep => report(lab, ep));
}
// Something changed inside a stack or on a cable: every device asks for its video again.
export function askAgain(lab) { refreshIt(lab); lab.endpoints.forEach(ep => report(lab, ep)); }
const refreshIt = lab => { if (lab.tree) refreshTree(lab); };
export function replugged(lab, sw, port) { endpointsAt(lab, sw, port).forEach(ep => report(lab, ep)); }
