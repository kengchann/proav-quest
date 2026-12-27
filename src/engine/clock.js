// PTP, the Precision Time Protocol: which clock leads, and how exactly the others follow. Only in missions whose
// devices have "ptp" settings. Simplifications are listed in docs/VERIFY.md.
import { hasLink, connected } from './reach.js';
import { spread } from './spread.js';

export const CLOCK_GROUP = '224.0.1.129';           // the PTP version 2 messages that every device sends and hears
export const TIME_LIMIT = 1;                        // microseconds. Above this, the sound clicks
const WITH_TC = 0.02, IDLE = 0.3, FULL = 12;        // microseconds that one switch adds: corrected, uncorrected and idle, uncorrected and full

export const timed = lab => lab.endpoints.some(e => e.ptp);
// The multicast groups that a device asks for.
export const groupsOf = ep => [...(ep.wants ? [ep.wants] : []), ...(ep.ptp ? [CLOCK_GROUP] : [])];
// The switch corrects a message only when it can measure it on the way in and on the way out.
export const corrects = (sw, ...ports) => sw.ptp.on && ports.every(p => sw.ports[p].ptp);

// The better clock: the lower priority 1, then the lower class, then the lower identity.
const rankOf = e => [e.ptp.p1, e.ptp.class, e.mac];
const better = (a, b) => { const x = rankOf(a), y = rankOf(b), i = x.findIndex((v, n) => v !== y[n]); return i >= 0 && x[i] < y[i]; };

// One line for every PTP device: the clock that it follows ('' for none), how far off it may be, and its sound.
export function timing(lab, load) {
  const all = lab.endpoints.filter(e => e.ptp), sent = Object.fromEntries(all.map(e => [e.name, spread(lab, e, CLOCK_GROUP).got]));
  const both = (a, b) => !!sent[a.name][b.name] && !!sent[b.name][a.name];
  const follows = d => all.filter(x => x.ptp.lead && (x === d || (x.ptp.domain === d.ptp.domain && both(x, d)))).reduce((best, x) => (!best || better(x, best) ? x : best), null);
  const adds = ({ sw, from, to }) => { const s = lab.switches[sw]; return corrects(s, from, to) ? WITH_TC : IDLE + FULL * Math.min(1, (load[sw + '|' + to] || 0) / s.ports[to].speed); };
  const rows = all.map(d => {
    const l = follows(d);
    return { name: d.name, leader: l ? l.name : '', off: !l || l === d ? 0 : sent[l.name][d.name].steps.reduce((sum, s) => sum + adds(s), l.ptp.wobble || 0) };
  });
  const row = name => rows.find(r => r.name === name);
  return rows.map(r => {
    const d = lab.endpoints.find(e => e.name === r.name), src = d.plays && lab.endpoints.find(e => e.name === d.plays);
    if (!src) return { ...r, sound: '' };
    const from = row(src.name);
    const sound = !hasLink(lab, d) || !connected(lab, src, d) ? 'silent' : !r.leader || r.leader !== from.leader || Math.max(r.off, from.off) > TIME_LIMIT ? 'clicks' : 'clean';
    return { ...r, sound };
  });
}
