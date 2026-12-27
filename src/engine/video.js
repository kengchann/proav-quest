// NDI video: sources that receivers find by name, with mDNS or a discovery server, and one copy for each receiver.
// Simplifications are in docs/VERIFY.md.
import { connected, hasLink, wayTo } from './reach.js';
import { talks } from './routing.js';

const named = (lab, name) => lab.endpoints.find(e => e.name === name);
export const viewers = lab => lab.endpoints.filter(e => e.views);
const inOneVlan = (lab, a, b) => hasLink(lab, a) && hasLink(lab, b) && connected(lab, a, b);
const routedPair = (lab, a, b) => a.gw !== undefined && !!a.ip && !!b.ip && talks(lab, a, b.ip) && talks(lab, b, a.ip);
const reachesServer = (lab, e, ip) => { const s = lab.endpoints.find(x => x.ip === ip && x.discovery); return !!s && (inOneVlan(lab, e, s) || routedPair(lab, e, s)); };

// Does the receiver see the source in its list? A source with a discovery server does not answer mDNS any more.
export function finds(lab, viewer) {
  const src = named(lab, viewer.views), { server } = src.ndi;
  if (!server) return inOneVlan(lab, src, viewer);
  return viewer.ndi.server === server && reachesServer(lab, src, server) && reachesServer(lab, viewer, server);
}
// Unicast: the way of the copy for this receiver. null if there is none.
function copyWay(lab, viewer) {
  const src = named(lab, viewer.views);
  if (src.ndi.group || !finds(lab, viewer)) return null;
  const way = wayTo(lab, src, viewer);
  if (way || !routedPair(lab, src, viewer)) return way;
  return src.sw === viewer.sw ? [{ sw: src.sw, from: src.port, to: viewer.port }] : null;
}
// What a source sends into its own port, in Mbps, as unicast copies.
export const copiesOut = (lab, src) => src.ndi && !src.views ? src.ndi.mbps * viewers(lab).filter(v => v.views === src.name && copyWay(lab, v)).length : 0;

// Adds the copies to the load. Returns the way of each receiver.
export function ndiLoad(lab, load) {
  return viewers(lab).filter(v => !v.wants).map(v => {
    const way = copyWay(lab, v), src = named(lab, v.views);
    for (const { sw, to } of way || []) load[sw + '|' + to] = (load[sw + '|' + to] || 0) + src.ndi.mbps;
    return { viewer: v, src, way };
  });
}
// The setting in the app of the source: one copy for each receiver, or one multicast stream for all.
export function setMode(lab, src, group) {
  src.ndi.group = group;
  src.sends = group ? [{ group, mbps: src.ndi.mbps }] : [];
  for (const v of viewers(lab).filter(x => x.views === src.name)) v.wants = group || null;
}
