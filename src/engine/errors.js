// Damaged cables, and the counters that show them. Only in missions with "errors" in their setup.
const LONG_AGO = -40 * 86400;                       // nobody has cleared the counters for 40 days
const PER_SECOND = 7;                               // damaged frames in this game, while something is sent
export const newErrors = (switches, start) => Object.fromEntries(Object.values(switches).flatMap(sw => Object.keys(sw.ports).filter(p => !p.startsWith('lag')).map(p => [sw.name + '|' + p, { n: start[sw.name + '|' + p] || 0, since: LONG_AGO }])));
export const countOf = (lab, sw, port) => lab.errors[sw + '|' + port] || { n: 0, since: 0 };
// The end of a cable that something damaged is plugged into: a device, or a cable between two switches.
export const damaged = (lab, sw, port) => lab.links.find(l => l.bad && [l.a, l.b].some(e => e[0] === sw && e[1] === port)) || lab.endpoints.find(e => e.bad && e.sw === sw && e.port === port) || null;
// Frames arrive damaged at the far end. A switch counts only what it receives.
export function wear(lab, load, up, seconds) {
  const hit = [];
  for (const l of lab.links.filter(x => x.bad && !x.out)) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) if (up(...a) && up(...b) && load[a.join('|')] > 0) hit.push(b.join('|'));
  for (const e of lab.endpoints.filter(x => x.bad && x.sends.length && up(x.sw, x.port))) hit.push(e.sw + '|' + e.port);
  for (const k of hit) if (lab.errors[k]) lab.errors[k].n += PER_SECOND * seconds;
}
export const NO_ERRORS = { err: 'This mission does not simulate damaged cables.' };
