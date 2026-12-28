// Cables, LAGs, loops and spanning tree. Used only in missions whose switches have "stp" settings; there, lab.tree
// keeps the result of the last look. Simplifications are listed in docs/VERIFY.md.
import { unitOn } from './stack.js';
const portAt = (lab, [sw, port]) => lab.switches[sw].ports[port];
const live = (lab, l) => !l.out && (l.from === undefined || lab.now >= l.from);
const lit = (lab, end) => { const p = portAt(lab, end), sw = lab.switches[end[0]]; return p.admin && !p.guarded && unitOn(sw, end[1]) && !(sw.back > lab.now); };
export const newTree = () => ({ edges: [], blocked: [], roots: [], roles: [], storm: [], sig: '' });
export const newDrill = () => ({ at: null, lag: false });

// The other end of the cable in this socket, or null.
export function cableAt(lab, sw, port) {
  for (const l of lab.links) {
    if (!live(lab, l)) continue;
    if (l.a[0] === sw && l.a[1] === port) return l.b;
    if (l.b[0] === sw && l.b[1] === port) return l.a;
  }
  return null;
}
export const cableUp = (lab, sw, port) => { const far = cableAt(lab, sw, port); return !!far && lit(lab, [sw, port]) && lit(lab, far); };
export const allCabled = lab => lab.links.filter(l => l.from === undefined).every(l => !l.out && lit(lab, l.a) && lit(lab, l.b));

// The connections between switches as the switches see them: a single cable, or a LAG with its working members.
// A LAG works when both ends are in a LAG, of the same type (both static or both LACP), and with one partner.
function edgesOf(lab) {
  const single = [], groups = new Map();
  for (const l of lab.links.filter(x => live(lab, x) && lit(lab, x.a) && lit(lab, x.b))) {
    const [a, b] = [l.a, l.b].sort((x, y) => (x[0] < y[0] ? -1 : 1)), la = portAt(lab, a).lag, lb = portAt(lab, b).lag;
    if (!la && !lb) single.push({ a, b, members: [[a[1], b[1]]] });
    else if (la && lb) {
      const key = [a[0], la, b[0], lb].join('|'), g = groups.get(key) || { a: [a[0], la], b: [b[0], lb], members: [] };
      g.members.push([a[1], b[1]]); groups.set(key, g);
    }
  }
  const busy = new Set(), lags = [];
  for (const g of groups.values()) {
    const A = portAt(lab, g.a), B = portAt(lab, g.b), ends = [g.a.join('|'), g.b.join('|')];
    if (!A.admin || !B.admin || A.static !== B.static || ends.some(e => busy.has(e))) continue;
    ends.forEach(e => busy.add(e)); lags.push(g);
  }
  return [...single, ...lags];
}
const farEnd = (e, sw) => (e.a[0] === sw ? e.b : e.a);
const nearEnd = (e, sw) => (e.a[0] === sw ? e.a : e.b);
const touches = (e, sw) => e.a[0] === sw || e.b[0] === sw;
const portNumber = (lab, [sw, port]) => Object.keys(lab.switches[sw].ports).indexOf(port) + 1;
const linkSpeed = (lab, e) => e.members.reduce((sum, [pa, pb]) => sum + Math.min(lab.switches[e.a[0]].ports[pa].speed, lab.switches[e.b[0]].ports[pb].speed), 0);

// Bridge ID as the switch shows it: the priority in hex, then the MAC address. The lowest one is the root.
export const bridgeId = sw => { const h = sw.stp.priority.toString(16).toUpperCase().padStart(4, '0'); return h.slice(0, 2) + ':' + h.slice(2) + ':' + sw.mac.toUpperCase(); };
export const portId = (lab, sw, port) => '80:' + portNumber(lab, [sw, port]).toString(16).toUpperCase().padStart(2, '0');

const before = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
function span(lab, edges) {
  const on = Object.values(lab.switches).filter(s => s.stp.on).map(s => s.name), tree = edges.filter(e => on.includes(e.a[0]) && on.includes(e.b[0]));
  const id = name => bridgeId(lab.switches[name]), best = {};
  // Everybody starts as its own root, and takes a better offer from a neighbour until nothing changes.
  for (const s of on) best[s] = { v: [id(s), 0, '', 0, 0], root: s, cost: 0, port: null };
  for (let again = true; again;) {
    again = false;
    for (const e of tree) for (const s of [e.a[0], e.b[0]]) {
      const far = farEnd(e, s), own = nearEnd(e, s), b = best[far[0]], cost = b.cost + 20000000 / linkSpeed(lab, e);
      const v = [id(b.root), cost, id(far[0]), portNumber(lab, far), portNumber(lab, own)];
      if (b.root !== s && before(v, best[s].v)) { best[s] = { v, root: b.root, cost, port: own[1] }; again = true; }
    }
  }
  const roles = [], blocked = [];
  for (const e of tree) {
    const offer = end => [best[end[0]].cost, id(end[0]), portNumber(lab, end)], [win, lose] = before(offer(e.a), offer(e.b)) ? [e.a, e.b] : [e.b, e.a];
    roles.push([win.join('|'), 'Designated']);
    if (best[lose[0]].port === lose[1]) roles.push([lose.join('|'), 'Root']);
    else { roles.push([lose.join('|'), 'Alternate']); blocked.push(lose.join('|')); }
  }
  return { roles, blocked, roots: on.map(s => ({ sw: s, root: best[s].root, cost: best[s].cost, port: best[s].port })) };
}
// The switches that a broadcast storm reaches: a VLAN has a loop somewhere, and the copies fill every link from there.
function stormOf(lab, edges) {
  const ids = [...new Set(Object.values(lab.switches).flatMap(s => Object.keys(s.vlans).map(Number)))], hit = new Set();
  for (const v of ids) {
    const home = {}, top = s => (home[s] === undefined || home[s] === s ? s : top(home[s]));
    for (const e of edges.filter(x => [x.a, x.b].every(end => portAt(lab, end).member.includes(v) && lab.switches[end[0]].vlans[v]))) {
      const x = top(e.a[0]), y = top(e.b[0]);
      if (x === y) hit.add(e.a[0]).add(e.b[0]); else home[x] = y;
    }
  }
  for (const s of hit) for (const e of edges) if (touches(e, s)) hit.add(farEnd(e, s)[0]);
  return [...hit].sort();
}
// BPDU guard: an edge port that hears another switch is turned off, and stays off until somebody turns it on again.
function guard(lab) {
  const caught = [];
  for (const e of edgesOf(lab)) for (const [end, far] of [[e.a, e.b], [e.b, e.a]]) {
    const p = portAt(lab, end), s = lab.switches[end[0]].stp;
    if (p.edge && s.on && s.guard && lab.switches[far[0]].stp.on && !p.guarded) { p.guarded = true; caught.push(end); }
  }
  return caught;
}
// Works everything out again. Returns the ports that BPDU guard has just turned off, and whether the paths changed.
export function refreshTree(lab) {
  const caught = guard(lab), edges = edgesOf(lab), { roles, blocked, roots } = span(lab, edges), old = lab.tree.sig;
  const open = edges.filter(e => ![e.a, e.b].some(end => blocked.includes(end.join('|')))), storm = stormOf(lab, open);
  const sig = open.map(e => [...e.a, ...e.b].join('|')).sort().join(' ') + ' / ' + storm.join(' ');
  lab.tree = { edges, blocked, roles, roots, storm, sig };
  return { caught, moved: old !== '' && old !== sig };
}

export const edgeAt = (lab, sw, port) => lab.tree.edges.find(e => (e.a[0] === sw && e.a[1] === port) || (e.b[0] === sw && e.b[1] === port)) || null;
export const farOf = (lab, sw, port) => { const e = edgeAt(lab, sw, port); return e && farEnd(e, sw); };
// The member ports of a LAG that carry traffic, on this side.
export const activeMembers = (lab, sw, port) => { const e = edgeAt(lab, sw, port); return e ? e.members.map(m => m[e.a[0] === sw ? 0 : 1]) : []; };
export const roleOf = (lab, sw, port) => lab.tree.roles.find(r => r[0] === sw + '|' + port)?.[1];
export const rootSeen = (lab, sw) => lab.tree.roots.find(r => r.sw === sw);
// The LAG between two switches, if it works.
export const lagBetween = (lab, x, y) => lab.tree.edges.find(e => e.a[1].startsWith('lag') && touches(e, x) && touches(e, y)) || null;
