// Layer 3: which addresses can talk, who gets an address from DHCP, and which multicast is routed between VLANs.
import { ipNum, ipText, rangeOf, sameNet, maskBits } from './ip.js';
import { reach, reachFrom, vlanOf } from './reach.js';

export const routed = lab => Object.values(lab.switches).some(s => s.l3);
export const faceUp = (sw, vlan) => { const f = sw.l3?.vlans[vlan]; return !!f && sw.l3.routing && !!sw.vlans[vlan] && f.on && !!f.ip; };
// Every address of a switch that works as a gateway right now.
export const faces = lab => Object.values(lab.switches).filter(s => s.l3).flatMap(s => Object.keys(s.l3.vlans).filter(v => faceUp(s, v)).map(v => ({ sw: s.name, vlan: Number(v), ip: s.l3.vlans[v].ip, mask: s.l3.vlans[v].mask })));

// Where is this address: a device, or a routing switch?
const placeOf = (lab, ip) => {
  const ep = lab.endpoints.find(e => e.ip === ip);
  if (ep) return { ep, sw: ep.sw, vlan: vlanOf(lab, ep) };
  const f = faces(lab).find(x => x.ip === ip);
  return f ? { face: f, sw: f.sw, vlan: f.vlan } : null;
};
const lands = (lab, start, to) => to.vlan !== null && reach(lab, start).some(at => at.sw === to.sw && at.vlan === to.vlan);
// A routing switch sends to an address in a network that it is connected to. The most exact network wins.
function routerSends(lab, name, ip, to) {
  if (to.face && to.sw === name) return true;
  const out = faces(lab).filter(f => f.sw === name && sameNet(f.ip, ip, f.mask)).sort((a, b) => maskBits(b.mask) - maskBits(a.mask))[0];
  return !!out && lands(lab, { sw: name, vlan: out.vlan, from: null }, to);
}
// A device sends: straight to an address in its own network, and to its gateway for everything else.
function deviceSends(lab, ep, ip, to) {
  const vlan = vlanOf(lab, ep), start = { sw: ep.sw, vlan, from: ep.port };
  if (vlan === null || !ep.ip) return false;
  if (sameNet(ep.ip, ip, ep.mask)) return lands(lab, start, to);
  const gw = sameNet(ep.ip, ep.gw, ep.mask) && faces(lab).find(f => f.ip === ep.gw);
  return !!gw && lands(lab, start, gw) && routerSends(lab, gw.sw, ip, to);
}
// Does this address answer the device? The answer needs a way back too.
export function talks(lab, ep, ip) {
  const to = ip && placeOf(lab, ip), me = { ep, sw: ep.sw, vlan: vlanOf(lab, ep) };
  if (!to || !ep.ip || !deviceSends(lab, ep, ip, to)) return false;
  return to.face ? routerSends(lab, to.sw, ep.ip, me) : deviceSends(lab, to.ep, ep.ip, me);
}
// The same, from a routing switch. It asks from its own address in the network of the target.
export function routerTalks(lab, name, ip) {
  const to = placeOf(lab, ip);
  if (!to) return false;
  if (to.face) return to.sw === name;
  const own = faces(lab).find(f => f.sw === name && sameNet(f.ip, ip, f.mask));
  return !!own && routerSends(lab, name, ip, to) && deviceSends(lab, to.ep, own.ip, { face: own, sw: name, vlan: own.vlan });
}

// What is wrong with a device, in a few words. "partner" is the device that it works with.
export function trouble(lab, ep) {
  if (ep.ip === '') return 'no IP address';
  return ep.partner && !talks(lab, ep, lab.endpoints.find(e => e.name === ep.partner).ip) ? 'cannot reach ' + ep.partner : '';
}

// The first free address of a DHCP range.
function freeAddress(lab, s) {
  const [low, high] = rangeOf(s.network, s.mask), used = new Set([...lab.endpoints.map(e => e.ip), ...faces(lab).map(f => f.ip)].filter(Boolean).map(ipNum));
  for (let n = Math.max(low + 1, s.low ? ipNum(s.low) : 0); n < high && n <= (s.high ? ipNum(s.high) : high); n++) {
    if (!used.has(n) && !(s.excluded || []).some(([a, b]) => n >= ipNum(a) && n <= ipNum(b))) return ipText(n);
  }
  return '';
}
function offer(lab, ep) {
  const here = reachFrom(lab, ep), make = (server, scopes, ip) => {
    const s = scopes.find(x => x.network && sameNet(x.network, ip, x.mask)), free = s && freeAddress(lab, s);
    return free ? { ip: free, mask: s.mask, gw: s.router, server } : null;
  };
  // A server in the same VLAN hears the broadcast itself.
  for (const s of lab.endpoints.filter(e => e.serves && here.some(at => at.sw === e.sw && at.vlan === vlanOf(lab, e)))) { const o = make(s.name, s.serves, s.ip); if (o) return o; }
  // A routing switch answers from its own pool, or passes the question on to the server in "ip helper-address".
  for (const at of here.filter(x => faceUp(lab.switches[x.sw], x.vlan))) {
    const { l3 } = lab.switches[at.sw], f = l3.vlans[at.vlan];
    const own = l3.dhcp.on && make(at.sw, Object.values(l3.dhcp.pools).map(p => ({ ...p, excluded: l3.dhcp.excluded })), f.ip);
    if (own) return own;
    for (const ip of l3.helper ? [...f.helpers, ...l3.helpers] : []) {
      const s = lab.endpoints.find(e => e.serves && e.ip === ip), me = { face: f, sw: at.sw, vlan: at.vlan };
      const o = s && routerSends(lab, at.sw, ip, { ep: s, sw: s.sw, vlan: vlanOf(lab, s) }) && deviceSends(lab, s, f.ip, me) && make(s.name, s.serves, f.ip);
      if (o) return o;
    }
  }
  return null;
}
// Every device that waits for an address asks again. Returns the ones that got one.
export function leaseAll(lab) {
  const lucky = [];
  for (const ep of lab.endpoints.filter(e => e.dhcp && !e.ip)) { const o = offer(lab, ep); if (o) { Object.assign(ep, o); lucky.push(ep); } }
  return lucky;
}
export const forget = ep => Object.assign(ep, { ip: '', mask: '', gw: '', server: '' });

// Multicast between VLANs: the switch must route, forward multicast, and run PIM on both sides and IGMP where the displays are.
export const pimWorks = (sw, vlan) => faceUp(sw, vlan) && sw.l3.mcast && sw.l3.pim === 'dense' && sw.l3.vlans[vlan].pim;
export const igmpWorks = (sw, vlan) => faceUp(sw, vlan) && sw.l3.igmp && sw.l3.vlans[vlan].igmp;
export function routedTo(lab, name, vlan, src, group) {
  const sw = lab.switches[name];
  if (!pimWorks(sw, vlan) || !sameNet(sw.l3.vlans[vlan].ip, src.ip, sw.l3.vlans[vlan].mask)) return [];
  return Object.keys(sw.l3.vlans).map(Number).filter(v => v !== vlan && pimWorks(sw, v) && igmpWorks(sw, v) &&
    lab.endpoints.some(e => e.wants === group && e.ip && reachFrom(lab, e).some(at => at.sw === name && at.vlan === v)));
}
// A router with IGMP asks the displays in its VLANs, like a querier.
export const routerQueriers = lab => Object.values(lab.switches).filter(s => s.l3).flatMap(s => Object.keys(s.l3.vlans).filter(v => igmpWorks(s, v)).map(v => s.name + '|' + v));
