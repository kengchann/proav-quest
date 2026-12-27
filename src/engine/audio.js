// Sound over the network: Dante and AES67, which need QoS, and AVB, which reserves its place. Also the big copy jobs
// that compete with them. (Missions with PTP clocks use clock.js instead.) Simplifications are in docs/VERIFY.md.
import { reachFrom, vlanOf, linkAt, hasLink, connected } from './reach.js';

// The DSCP marks that each system gives to its packets: sound and clock.
export const SYSTEMS = { dante: { label: 'Dante', sound: 46, clock: 56 }, aes67: { label: 'AES67', sound: 34, clock: 46 }, avb: { label: 'AVB' } };
export const QUEUES = 8, NORMAL_QUEUE = 1, FULL_LINK = 0.9;
// The queue for each DSCP value on a new switch.
export const newQueues = () => Array.from({ length: 64 }, (_, d) => d < 8 ? 1 : d < 24 ? 0 : d < 32 ? 1 : d < 48 ? 2 : 3);

// The way from one device to another: each switch, with the port in and the port out. null if there is none.
function wayTo(lab, a, b) {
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
// Only a port that trusts DSCP looks at the mark. All other packets go to the normal queue.
const queueOf = (sw, port, dscp) => sw.ports[port].trust === 'ip-dscp' ? sw.qos.queues[dscp] : NORMAL_QUEUE;
// Do sound and clock go before everything else at this switch?
const goesFirst = (lab, { sw, from, to }, { sound, clock }) => {
  const s = lab.switches[sw];
  return !!s.qos && [sound, clock].every(d => { const q = queueOf(s, from, d); return s.ports[to].strict.includes(q) && q > Math.max(NORMAL_QUEUE, s.qos.queues[0]); });
};
// AVB: this switch keeps time with 802.1AS and reserves with MSRP, on both ports. The transparent clock must be off.
const reserves = (lab, { sw, from, to }) => { const s = lab.switches[sw]; return !!s.avb && s.avb.as && s.avb.msrp && !(s.ptp && s.ptp.on) && s.ports[from].msrp && s.ports[to].msrp; };
const naps = (lab, { sw, from, to }) => [from, to].some(p => lab.switches[sw].ports[p].eee);

export const listeners = lab => lab.endpoints.filter(e => e.plays && !e.ptp);
const wayOf = (lab, e) => wayTo(lab, lab.endpoints.find(x => x.name === e.plays), e);
const allWay = test => (lab, e) => { const way = wayOf(lab, e); return !!way && way.every(step => test(lab, step, SYSTEMS[e.system])); };
export const firstAllWay = allWay(goesFirst), reservedAllWay = allWay(reserves), awakeAllWay = allWay((lab, step) => !naps(lab, step));

// A copy job takes all the room that is left on its way. Adds it to the load, and says which jobs run.
export function copying(lab, load) {
  return lab.endpoints.filter(e => e.copies).map(e => {
    const way = wayTo(lab, e, lab.endpoints.find(x => x.name === e.copies.to));
    for (const { sw, to } of way || []) { const k = sw + '|' + to; load[k] = Math.min(lab.switches[sw].ports[to].speed, (load[k] || 0) + e.copies.mbps); }
    return { name: e.name, ok: !!way };
  });
}
// What each speaker plays: clean, clicks or silent.
export function hearing(lab, load) {
  return listeners(lab).map(e => {
    const way = wayOf(lab, e), sys = SYSTEMS[e.system], busy = ({ sw, to }) => (load[sw + '|' + to] || 0) >= FULL_LINK * lab.switches[sw].ports[to].speed;
    const avb = e.system === 'avb';
    const sound = !way || (avb && !way.every(s => reserves(lab, s))) ? 'silent' : !avb && way.some(s => naps(lab, s) || (busy(s) && !goesFirst(lab, s, sys))) ? 'clicks' : 'clean';
    return { name: e.name, sound };
  });
}
