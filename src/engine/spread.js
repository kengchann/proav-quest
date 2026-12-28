// Layer 2 multicast: the way of one stream through the switches.
import { activeMembers } from './tree.js';
import { endpointsAt, carries, vlanOf, across, acrossUnits } from './reach.js';
import { routedTo } from './routing.js';

export function snoops(sw, vlan) {
  const v = sw.igmp.vlans[vlan];
  return !!(sw.igmp.global && v && v.snooping);
}
// Which cable of a LAG does a stream take? The same addresses always give the same one.
const pickMember = (members, src, group) => members[(parseInt(src.mac.slice(-2), 16) + Number(group.split('.')[3])) % members.length];

// Follows a group from the device that sends it. "hops" lists every port that sends a copy, "got" the devices that
// receive one, with the way it took: "path" the ports, and "steps" each switch with the port in and the port out.
export function spread(lab, src, group) {
  const hops = [], got = {}, vlan = vlanOf(lab, src);
  if (vlan === null) return { hops, got };
  const list = [{ sw: src.sw, vlan, from: src.port, path: [], steps: [], route: src.port, flood: false }], seen = new Set([src.sw + '|' + vlan]);
  for (const at of list) {
    const sw = lab.switches[at.sw], snooping = snoops(sw, at.vlan);
    const flood = at.flood || !snooping;
    for (const port of Object.keys(sw.ports)) {
      if (port === at.from || !carries(lab, at.sw, port, at.vlan) || !acrossUnits(lab, at.sw, at.from, port)) continue;
      if (snooping && !lab.memberships.some(m => m.sw === at.sw && m.vlan === at.vlan && m.group === group && m.port === port)) continue;
      const own = at.sw + '|' + port, members = port.startsWith('lag') ? activeMembers(lab, at.sw, port) : [], key = members.length ? at.sw + '|' + pickMember(members, src, group) : own;
      const path = [...at.path, key], route = at.route + ' ' + own, steps = [...at.steps, { sw: at.sw, from: at.from, to: port }];
      hops.push(...new Set([own, key]));
      for (const ep of endpointsAt(lab, at.sw, port)) if (vlanOf(lab, ep) === at.vlan && ep.ip !== '') got[ep.name] = { src, path, steps, route, flood, from: src.sw };
      const next = across(lab, at.sw, port, at.vlan);
      if (next && !seen.has(next.sw + '|' + next.vlan)) { seen.add(next.sw + '|' + next.vlan); list.push({ ...next, path, steps, route, flood }); }
    }
    // A routing switch may send a copy into other VLANs.
    if (sw.l3) for (const v of routedTo(lab, at.sw, at.vlan, src, group)) if (!seen.has(at.sw + '|' + v)) { seen.add(at.sw + '|' + v); list.push({ sw: at.sw, vlan: v, from: null, path: at.path, steps: at.steps, route: at.route, flood: false }); }
  }
  return { hops, got };
}
