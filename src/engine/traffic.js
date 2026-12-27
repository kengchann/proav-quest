// The traffic model. simulate() is pure: it copies the lab, moves time forward and reports every stream.
//
// Simplifications, all listed in docs/VERIFY.md:
//  - With snooping on, multicast that no port has asked for is dropped, not flooded.
//  - A join is learned by every switch in the VLAN, on the port that leads back to the receiver.
//  - A querier asks at once when it is switched on, and receivers answer immediately.
import { clone } from './state.js';
import { refreshTree, cableAt, cableUp, farOf, activeMembers, roleOf } from './tree.js';

const DEFAULT_QUERY_INTERVAL = 60;

export function snoops(sw, vlan) {
  const v = sw.igmp.vlans[vlan];
  return !!(sw.igmp.global && v && v.snooping);
}
export function queries(sw, vlan) {
  // The manual: a querier does nothing on a VLAN where snooping is off.
  return !!(sw.igmp.querier.global && sw.igmp.querier.vlans.includes(Number(vlan)) && sw.vlans[vlan] && snoops(sw, vlan));
}
const endpointsAt = (lab, sw, port) => lab.endpoints.filter(e => e.sw === sw && e.port === port);
const linkAt = (lab, sw, port) => {
  if (lab.tree) return farOf(lab, sw, port);
  for (const { a, b } of lab.links) {
    if (a[0] === sw && a[1] === port) return b;
    if (b[0] === sw && b[1] === port) return a;
  }
  return null;
};
// What a device draws over PoE right now, in milliwatts. "later" is what it needs from second "at" on.
export const poeDraw = (lab, ep) => !ep.power ? 0 : ep.power.later && lab.now >= ep.power.at ? ep.power.later : ep.power.mw;
export function powered(lab, ep) {
  if (!ep.power) return true;                       // it has its own power supply
  const { poe } = lab.switches[ep.sw].ports[ep.port];
  return !!poe && poe.on && poeDraw(lab, ep) <= poe.limit;
}
export function portUp(lab, sw, port) {
  const { admin, guarded } = lab.switches[sw].ports[port];
  if (!admin || guarded) return false;
  if (lab.tree && port.startsWith('lag')) return !!farOf(lab, sw, port);
  if (lab.tree && cableAt(lab, sw, port)) return cableUp(lab, sw, port);
  const far = linkAt(lab, sw, port);
  if (far) return lab.switches[far[0]].ports[far[1]].admin;
  return endpointsAt(lab, sw, port).some(ep => powered(lab, ep));
}
export const hasLink = (lab, ep) => portUp(lab, ep.sw, ep.port);
// A member of a LAG carries nothing by itself, and a port that spanning tree blocks carries no normal traffic.
const idle = (lab, sw, port) => !!lab.tree && (!!lab.switches[sw].ports[port].lag || lab.tree.blocked.includes(sw + '|' + port));
const carries = (lab, sw, port, vlan) => !!lab.switches[sw].vlans[vlan] && lab.switches[sw].ports[port].member.includes(vlan) && !idle(lab, sw, port) && portUp(lab, sw, port);

// The VLAN a device lands in: its port's PVID, if the port is also a member of that VLAN. A normal device does not
// understand tags, so a port that tags this VLAN does not work for it.
export function vlanOf(lab, ep) {
  if (!powered(lab, ep)) return null;
  const { pvid, tagged } = lab.switches[ep.sw].ports[ep.port];
  return carries(lab, ep.sw, ep.port, pvid) && !tagged.includes(pvid) ? pvid : null;
}
// A frame leaves on this port. Where does it arrive on the next switch, and in which VLAN?
function across(lab, sw, port, vlan) {
  const far = linkAt(lab, sw, port);
  if (!far) return null;
  const there = lab.switches[far[0]].ports[far[1]];
  const v = lab.switches[sw].ports[port].tagged.includes(vlan) ? vlan : there.pvid;
  return carries(lab, far[0], far[1], v) ? { sw: far[0], vlan: v, from: far[1] } : null;
}
// Every switch a broadcast in this VLAN reaches, with the port it arrived on.
function reach(lab, start) {
  const seen = new Set([start.sw + '|' + start.vlan]), list = [start];
  for (const at of list) {
    for (const port of Object.keys(lab.switches[at.sw].ports)) {
      if (port === at.from || !carries(lab, at.sw, port, at.vlan)) continue;
      const next = across(lab, at.sw, port, at.vlan);
      if (next && !seen.has(next.sw + '|' + next.vlan)) { seen.add(next.sw + '|' + next.vlan); list.push(next); }
    }
  }
  return list;
}
const reachFrom = (lab, ep) => { const vlan = vlanOf(lab, ep); return vlan === null ? [] : reach(lab, { sw: ep.sw, vlan, from: ep.port }); };

// The devices behind one line of the group table.
export const subscribers = (lab, m) => lab.endpoints.filter(e => e.wants === m.group && reachFrom(lab, e).some(r => r.sw === m.sw && r.vlan === m.vlan && r.from === m.port));

// A receiver says "I want this group". Each snooping switch notes the port and starts the timer.
function report(lab, ep) {
  if (!ep.wants) return;
  for (const at of reachFrom(lab, ep)) {
    const sw = lab.switches[at.sw];
    if (!snoops(sw, at.vlan)) continue;
    const expires = lab.now + sw.igmp.vlans[at.vlan].membership;
    const old = lab.memberships.find(m => m.sw === at.sw && m.vlan === at.vlan && m.group === ep.wants && m.port === at.from);
    if (old) old.expires = expires;
    else lab.memberships.push({ sw: at.sw, vlan: at.vlan, group: ep.wants, port: at.from, expires });
  }
}
const activeQueriers = lab => Object.values(lab.switches).flatMap(sw => Object.keys(sw.vlans).filter(v => queries(sw, v)).map(v => sw.name + '|' + v));
function ask(lab, key) {
  const [sw, vlan] = key.split('|');
  const heard = new Set(reach(lab, { sw, vlan: Number(vlan), from: null }).map(at => at.sw + '|' + at.vlan));
  for (const ep of lab.endpoints) if (heard.has(ep.sw + '|' + vlanOf(lab, ep))) report(lab, ep);
}
const interval = lab => Math.min(...lab.queriers.map(k => lab.switches[k.split('|')[0]].igmp.querier.interval || DEFAULT_QUERY_INTERVAL));

// Bring the lab up to date with its settings and the clock.
function settle(lab) {
  let caught = [];
  if (lab.tree) {
    const r = refreshTree(lab);
    caught = r.caught;
    // The path changed: what was learned from other switches is wrong now, and every display is asked again at once.
    if (r.moved) { lab.memberships = lab.memberships.filter(m => endpointsAt(lab, m.sw, m.port).length); lab.endpoints.forEach(ep => report(lab, ep)); }
  }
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
// Which cable of a LAG does a stream take? The same addresses always give the same one.
const pickMember = (members, src, group) => members[(parseInt(src.mac.slice(-2), 16) + Number(group.split('.')[3])) % members.length];

const speedOf = (lab, sw, port) => port.startsWith('lag') ? activeMembers(lab, sw, port).reduce((sum, p) => sum + lab.switches[sw].ports[p].speed, 0) : lab.switches[sw].ports[port].speed;

// Where every stream goes right now: load on each port, and the status each receiver sees.
export function evaluate(lab) {
  const load = {}, got = {};
  for (const src of lab.endpoints) for (const s of src.sends) {
    const vlan = vlanOf(lab, src);
    if (vlan === null) continue;
    const list = [{ sw: src.sw, vlan, from: src.port, path: [], route: src.port, flood: false }], seen = new Set([src.sw + '|' + vlan]);
    for (const at of list) {
      const sw = lab.switches[at.sw], snooping = snoops(sw, at.vlan);
      const flood = at.flood || !snooping;
      for (const port of Object.keys(sw.ports)) {
        if (port === at.from || !carries(lab, at.sw, port, at.vlan)) continue;
        if (snooping && !lab.memberships.some(m => m.sw === at.sw && m.vlan === at.vlan && m.group === s.group && m.port === port)) continue;
        const own = at.sw + '|' + port, members = port.startsWith('lag') ? activeMembers(lab, at.sw, port) : [], key = members.length ? at.sw + '|' + pickMember(members, src, s.group) : own;
        const path = [...at.path, key], route = at.route + ' ' + own;
        for (const k of new Set([own, key])) load[k] = (load[k] || 0) + s.mbps;
        for (const ep of endpointsAt(lab, at.sw, port)) if (vlanOf(lab, ep) === at.vlan) got[ep.name + '|' + s.group] = { path, route, flood, from: src.sw };
        const next = across(lab, at.sw, port, at.vlan);
        if (next && !seen.has(next.sw + '|' + next.vlan)) { seen.add(next.sw + '|' + next.vlan); list.push({ ...next, path, route, flood }); }
      }
    }
  }
  // A storm fills every port that has a link.
  const storm = lab.tree ? lab.tree.storm : [];
  for (const sw of storm) for (const port of Object.keys(lab.switches[sw].ports)) if (portUp(lab, sw, port)) load[sw + '|' + port] = speedOf(lab, sw, port);
  const full = key => { const [sw, port] = key.split('|'); return load[key] > lab.switches[sw].ports[port].speed; };
  const streams = lab.endpoints.filter(e => e.wants).map(ep => {
    const g = got[ep.name + '|' + ep.wants];
    let status = 'ok', reason = '';
    if (!g) { status = 'none'; reason = vlanOf(lab, ep) === null ? 'no-vlan' : 'not-forwarded'; }
    else if (ep.heal > lab.now) { status = 'none'; reason = 'new-path'; }          // spanning tree is changing over
    else if (storm.includes(g.from) || storm.includes(ep.sw)) { status = 'degraded'; reason = 'storm'; }
    else if (g.path.some(full)) { status = 'degraded'; reason = 'overload'; }
    else if (g.flood) { status = 'flooding'; reason = 'snooping-off'; }
    return { receiver: ep.name, group: ep.wants, status, reason, ...(lab.tree && { route: g ? g.route : '' }) };
  });
  // A laptop or touch panel only suffers from video that it never asked for.
  const swamped = lab.endpoints.filter(e => !e.wants && !e.sends.length && load[e.sw + '|' + e.port] > 0).map(e => e.name);
  return { streams, load, swamped };
}

const NEW_PATH = 2;   // seconds without a picture when RSTP changes to another path

export function simulate(before, seconds = 0) {
  const lab = clone(before), end = lab.now + seconds, events = [];
  let result;
  const look = () => {
    for (const l of lab.links.filter(x => x.from !== undefined && !x.seen && lab.now >= x.from)) { l.seen = true; events.push({ at: lab.now, receiver: l.note, from: '', to: 'note' }); }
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
    for (const ep of lab.endpoints.filter(e => e.power)) {
      const on = hasLink(lab, ep) ? 1 : 0;
      if (ep.on !== null && ep.on !== on) events.push({ at: lab.now, receiver: ep.name, from: ep.on ? 'on' : 'off', to: on ? 'on' : 'off' });
      ep.on = on;
    }
    if (!result.streams.every(s => s.status === 'ok')) lab.okSince = null;
    else if (lab.okSince === null) lab.okSince = lab.now;
  };
  look();
  while (lab.now < end) {
    lab.now = Math.min(end, lab.nextQuery ?? Infinity, ...lab.memberships.map(m => m.expires), ...lab.links.filter(l => l.from > lab.now).map(l => l.from), ...lab.endpoints.filter(e => e.heal > lab.now).map(e => e.heal), ...lab.endpoints.filter(e => e.power && e.power.at > lab.now).map(e => e.power.at));
    look();
  }
  return { lab, events, ...result };
}

// What a port sends and receives right now, in Mbps. A port never moves more than its speed.
export function rates(lab, sw, port) {
  const { load } = evaluate(lab), far = lab.tree && !port.startsWith('lag') ? cableAt(lab, sw, port) : linkAt(lab, sw, port), speed = speedOf(lab, sw, port);
  const sent = endpointsAt(lab, sw, port).reduce((sum, e) => sum + e.sends.reduce((n, s) => n + s.mbps, 0), 0);
  const cap = x => portUp(lab, sw, port) ? Math.min(x || 0, speed) : 0;
  return { tx: cap(load[sw + '|' + port]), rx: cap(far ? load[far[0] + '|' + far[1]] : sent) };
}
// Can this switch and this address talk? Both directions must work.
export function answers(lab, name, ip) {
  const home = lab.switches[name].mgmt;
  if (!home) return false;
  if (home.ip === ip) return true;
  if (lab.tree && lab.tree.storm.includes(name)) return false;      // lost in the storm
  const meets = (start, sw, vlan) => reach(lab, start).some(at => at.sw === sw && at.vlan === vlan), here = { sw: name, vlan: home.vlan, from: null };
  const ep = lab.endpoints.find(e => e.ip === ip), other = Object.values(lab.switches).find(s => s.mgmt && s.mgmt.ip === ip);
  if (ep) { const vlan = vlanOf(lab, ep); return vlan !== null && meets(here, ep.sw, vlan) && meets({ sw: ep.sw, vlan, from: ep.port }, name, home.vlan); }
  return !!other && meets(here, other.name, other.mgmt.vlan) && meets({ sw: other.name, vlan: other.mgmt.vlan, from: null }, name, home.vlan);
}
// Can two devices talk to each other at layer 2, in both directions?
export function connected(lab, a, b) {
  const one = (x, y) => { const v = vlanOf(lab, y); return v !== null && (reachFrom(lab, x).some(at => at.sw === y.sw && at.vlan === v)); };
  return one(a, b) && one(b, a);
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
    if (sw !== name && reach(lab, { sw, vlan: Number(v), from: null }).some(at => at.sw === name && at.vlan === vlan)) return lab.switches[sw].igmp.querier.address;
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
  report(lab, ep);
}
export function replugged(lab, sw, port) { endpointsAt(lab, sw, port).forEach(ep => report(lab, ep)); }
