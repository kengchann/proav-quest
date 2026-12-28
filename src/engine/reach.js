// Layer 2: which port has a link, which VLAN a device is in, and how far a frame gets.
import { cableAt, cableUp, farOf, activeMembers } from './tree.js';
import { unitOf, unitOn, sameStack } from './stack.js';
import { booting } from './control.js';

export const endpointsAt = (lab, sw, port) => lab.endpoints.filter(e => e.sw === sw && e.port === port);
export const linkAt = (lab, sw, port) => {
  if (lab.tree) return farOf(lab, sw, port);
  for (const { a, b } of lab.links) {
    if (a[0] === sw && a[1] === port) return b;
    if (b[0] === sw && b[1] === port) return a;
  }
  return null;
};
// The speed of a link: the slower end counts. "fixed" is a speed that somebody set by hand.
const rateOf = p => p.fixed || p.speed;
export function portRate(lab, sw, port) {
  const far = lab.tree ? cableAt(lab, sw, port) : linkAt(lab, sw, port), own = rateOf(lab.switches[sw].ports[port]);
  return far ? Math.min(own, rateOf(lab.switches[far[0]].ports[far[1]])) : own;
}
// What a device draws over PoE right now, in milliwatts. "later" is what it needs from second "at" on.
export const poeDraw = (lab, ep) => !ep.power ? 0 : ep.power.later && lab.now >= ep.power.at ? ep.power.later : ep.power.mw;
export function powered(lab, ep) {
  if (!ep.power) return true;                       // it has its own power supply
  const { poe } = lab.switches[ep.sw].ports[ep.port];
  return !!poe && poe.on && poeDraw(lab, ep) <= poe.limit && (!lab.switches[ep.sw].power || fed(lab, ep.sw).includes(ep.name));
}
// The PoE budget of a switch. The most important ports come first, then the lower port numbers. The next device gets
// power while less than the threshold is in use, and only if the total stays enough.
export const PRIORITIES = ['crit', 'high', 'medium', 'low'];
export const thresholdOf = ({ power }) => power.budget * power.threshold / 100;
export function fed(lab, name) {
  const sw = lab.switches[name], all = Object.keys(sw.ports), on = [];
  const rank = e => PRIORITIES.indexOf(sw.ports[e.port].poe.priority) * 1000 + all.indexOf(e.port);
  let used = 0;
  for (const e of lab.endpoints.filter(x => x.sw === name && x.power && sw.ports[x.port].poe.on && poeDraw(lab, x) <= sw.ports[x.port].poe.limit).sort((a, b) => rank(a) - rank(b))) {
    if (used >= thresholdOf(sw) || used + poeDraw(lab, e) > sw.power.budget) continue;
    used += poeDraw(lab, e); on.push(e.name);
  }
  return on;
}
export function portUp(lab, sw, port) {
  const { admin, guarded } = lab.switches[sw].ports[port];
  if (!admin || guarded || booting(lab, sw) || !unitOn(lab.switches[sw], port)) return false;
  if (lab.tree && port.startsWith('lag')) return !!farOf(lab, sw, port);
  if (lab.tree && cableAt(lab, sw, port)) return cableUp(lab, sw, port);
  const far = linkAt(lab, sw, port);
  if (far) return lab.switches[far[0]].ports[far[1]].admin && !booting(lab, far[0]);
  return endpointsAt(lab, sw, port).some(ep => !ep.out && powered(lab, ep));
}
export const hasLink = (lab, ep) => portUp(lab, ep.sw, ep.port);
// A member of a LAG carries nothing by itself, and a port that spanning tree blocks carries no normal traffic.
const idle = (lab, sw, port) => !!lab.tree && (!!lab.switches[sw].ports[port].lag || lab.tree.blocked.includes(sw + '|' + port));
export const carries = (lab, sw, port, vlan) => !!lab.switches[sw].vlans[vlan] && lab.switches[sw].ports[port].member.includes(vlan) && !idle(lab, sw, port) && portUp(lab, sw, port);

// The VLAN a device lands in: its port's PVID, if the port is also a member of that VLAN. A normal device does not
// understand tags, so a port that tags this VLAN does not work for it.
export function vlanOf(lab, ep) {
  if (!powered(lab, ep)) return null;
  const { pvid, tagged } = lab.switches[ep.sw].ports[ep.port];
  return carries(lab, ep.sw, ep.port, pvid) && !tagged.includes(pvid) ? pvid : null;
}
// A frame leaves on this port. Where does it arrive on the next switch, and in which VLAN?
export function across(lab, sw, port, vlan) {
  const far = linkAt(lab, sw, port);
  if (!far) return null;
  const there = lab.switches[far[0]].ports[far[1]];
  const v = lab.switches[sw].ports[port].tagged.includes(vlan) ? vlan : there.pvid;
  return carries(lab, far[0], far[1], v) ? { sw: far[0], vlan: v, from: far[1] } : null;
}
// In a stack, a frame between two units needs a way through the stack cables.
export function acrossUnits(lab, sw, from, to) {
  const s = lab.switches[sw];
  if (!s.stack || from === null) return true;
  const units = p => p.startsWith('lag') ? activeMembers(lab, sw, p).map(unitOf) : [unitOf(p)];
  return units(from).some(a => units(to).some(b => a === b || sameStack(s, a, b)));
}
// Every switch a broadcast in this VLAN reaches, with the port it arrived on.
export function reach(lab, start) {
  const seen = new Set([start.sw + '|' + start.vlan]), list = [start];
  for (const at of list) {
    for (const port of Object.keys(lab.switches[at.sw].ports)) {
      if (port === at.from || !carries(lab, at.sw, port, at.vlan) || !acrossUnits(lab, at.sw, at.from, port)) continue;
      const next = across(lab, at.sw, port, at.vlan);
      if (next && !seen.has(next.sw + '|' + next.vlan)) { seen.add(next.sw + '|' + next.vlan); list.push(next); }
    }
  }
  return list;
}
export const reachFrom = (lab, ep) => { const vlan = vlanOf(lab, ep); return vlan === null ? [] : reach(lab, { sw: ep.sw, vlan, from: ep.port }); };
// Can two devices talk to each other at layer 2, in both directions?
export function connected(lab, a, b) {
  const one = (x, y) => { const v = vlanOf(lab, y); return v !== null && (reachFrom(lab, x).some(at => at.sw === y.sw && at.vlan === v && acrossUnits(lab, y.sw, at.from, y.port))); };
  return one(a, b) && one(b, a);
}
// The way from one device to another: each switch, with the port in and the port out. null if there is none.
export function wayTo(lab, a, b) {
  if (!hasLink(lab, a) || !hasLink(lab, b) || !connected(lab, a, b)) return null;
  const seen = reachFrom(lab, a), steps = [];
  let at = seen.find(x => x.sw === b.sw && x.vlan === vlanOf(lab, b)), to = b.port;
  for (;;) {
    steps.unshift({ sw: at.sw, from: at.from, to });
    if (at === seen[0]) return steps;
    const [sw, port] = linkAt(lab, at.sw, at.from);
    to = port;
    at = seen.find(x => x.sw === sw);
  }
}
