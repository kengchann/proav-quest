// The lab: a healthy network, one to three hidden faults, and a check of the repair.
// Every fault is broken and repaired with real commands of this simulator, so a repair that a person can type always exists.
import { clone, makeLab, noChange } from './state.js';
import { simulate, evaluate, queries } from './traffic.js';
import { runLine } from './cli.js';
import { newDrill, activeMembers } from './tree.js';
import { hasLink, vlanOf, portUp } from './reach.js';
import { trouble } from './routing.js';
import { configOf, unsaved } from './control.js';
import { newStackDrill, isRing } from './stack.js';
import { snoops } from './spread.js';

// The same number always makes the same ticket.
export function dice(seed) {
  let a = seed >>> 0;
  return n => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return Math.floor(((t ^ (t >>> 14)) >>> 0) / 4294967296 * n); };
}
const typedAt = (sw, mode, ...lines) => ['connect ' + sw, 'enable', ...(mode ? [mode] : []), ...lines];
const onPort = (s, ...lines) => typedAt(s.sw, 'configure', 'interface ' + s.port, ...lines);
const devices = lab => lab.endpoints.map(e => ({ sw: e.sw, port: e.port, name: e.name, vlan: lab.switches[e.sw].ports[e.port].pvid, screen: e.screen }));
const cables = lab => lab.links.flatMap(l => [[l.a, l.b], [l.b, l.a]]).map(([a, b]) => ({ sw: a[0], port: a[1], far: b[0], lag: lab.switches[a[0]].ports[a[1]].lag }));
// The ports between switches that carry VLANs: the LAG, or the single cable.
const trunks = lab => [...new Map(cables(lab).map(c => [c.sw + '|' + (c.lag || c.port), { sw: c.sw, port: c.lag || c.port, far: c.far }])).values()];
const homeOf = (lab, vlan) => Object.values(lab.switches).find(sw => queries(sw, vlan)).name;
const VIDEO = 20;
const portName = s => s.sw + ' port ' + s.port;
const FIND_PORT = 'show port all';

// spots: where this fault can be. cut and mend: the commands. hints: from "which direction" to "do this". find: the quickest way to see it.
const FAULTS = {
  portoff: { spots: devices, cut: s => onPort(s, 'shutdown'), mend: s => onPort(s, 'no shutdown'), find: s => ['connect ' + s.sw, 'enable', FIND_PORT], learn: [4, 14],
    what: s => 'Somebody had turned off the port of ' + s.name + ' (' + portName(s) + ').', tip: 'In show port all, the admin mode says "Disable". A missing cable looks different: there, the admin mode is "Enable" and the link is down.',
    hints: s => ['Start with layer 1. Does every device have a link?', 'Look at ' + s.sw + ' with `show port all`. Compare the admin mode with the link state.'] },
  unplugged: { spots: devices, cut: s => ['connect ' + s.sw, 'pull ' + s.port], mend: s => ['connect ' + s.sw, 'plug ' + s.port], find: s => ['connect ' + s.sw, 'enable', FIND_PORT], learn: [4, 14],
    what: s => 'The cable of ' + s.name + ' was not plugged in (' + portName(s) + ').', tip: 'The port is enabled, but the link is down. No command can repair that. Somebody must look at the cable.',
    hints: s => ['Start with layer 1. Does every device have a link?', 'Look at ' + s.sw + ' with `show port all`. One port is enabled, but it has no link. Then look at its cable on the map.'] },
  nopower: { spots: lab => devices(lab).filter(d => lab.endpoints.find(e => e.name === d.name).power), cut: s => onPort(s, 'no poe'), mend: s => onPort(s, 'poe'), find: s => ['connect ' + s.sw, 'enable', 'show poe port info all'], learn: [4, 36],
    what: s => s.name + ' got no power: PoE was off on ' + portName(s) + '.', tip: 'A PoE device without power has no link either. So if the port is enabled and the cable is good, look at the power.',
    hints: s => ['One device has no link. What does this device need, apart from data?', 'Look at the power on ' + s.sw + ' with `show poe port info all`.'] },
  wrongvlan: { spots: lab => devices(lab).filter(d => d.vlan !== 1), cut: s => onPort(s, 'vlan participation include ' + other(s.vlan), 'vlan pvid ' + other(s.vlan), 'vlan participation exclude ' + s.vlan), mend: s => onPort(s, 'vlan participation include ' + s.vlan, 'vlan pvid ' + s.vlan, 'vlan participation exclude ' + other(s.vlan)),
    find: s => ['connect ' + s.sw, 'enable', 'show vlan port all'], learn: [10],
    what: s => s.name + ' was in VLAN ' + other(s.vlan) + ', and not in VLAN ' + s.vlan + ' (' + portName(s) + ').', tip: 'The link is up, so layer 1 is fine. Then layer 2 is next: compare the PVID of the port with the plan.',
    hints: s => ['The link of this device is up. So go up one layer: is it in the right network?', 'Compare `show vlan port all` on ' + s.sw + ' with the plan.'] },
  notrunk: { spots: trunks, cut: s => onPort(s, 'vlan participation exclude ' + VIDEO), mend: s => onPort(s, 'vlan participation include ' + VIDEO, 'vlan tagging ' + VIDEO), find: s => ['connect ' + s.sw, 'enable', 'show vlan ' + VIDEO], learn: [10],
    what: s => 'VLAN ' + VIDEO + ' was missing on the link from ' + s.sw + ' to ' + s.far + ' (port ' + s.port + ').', tip: 'If one whole switch has no video, but the touch panel still works, the cable is fine. Then ask: does the link carry this VLAN?',
    hints: s => ['Which way does the video take between the switches? Every link on the way must carry its VLAN.', 'Type `show vlan ' + VIDEO + '` on ' + s.sw + ', and look at the port that leads to ' + s.far + '.'] },
  notag: { spots: trunks, cut: s => onPort(s, 'no vlan tagging ' + VIDEO), mend: s => onPort(s, 'vlan tagging ' + VIDEO), find: s => ['connect ' + s.sw, 'enable', 'show vlan ' + VIDEO], learn: [10],
    what: s => s.sw + ' sent VLAN ' + VIDEO + ' to ' + s.far + ' without a tag (port ' + s.port + '). So the other switch put the video into VLAN 1.', tip: 'Both ends of a link must agree. The port is a member of the VLAN, but in show vlan it says "Untagged".',
    hints: s => ['Which way does the video take between the switches? Look at both ends of that link.', 'Type `show vlan ' + VIDEO + '` on ' + s.sw + '. Is the port to ' + s.far + ' tagged?'] },
  noquerier: { spots: lab => [{ sw: homeOf(lab, VIDEO) }], cut: s => typedAt(s.sw, 'configure', 'no set igmp querier'), mend: s => typedAt(s.sw, 'configure', 'set igmp querier'), find: s => ['connect ' + s.sw, 'enable', 'show igmpsnooping querier vlan ' + VIDEO], learn: [13, 41],
    what: s => 'The querier on ' + s.sw + ' was off. So nobody asked the displays, and the switches forgot them after 260 seconds.', tip: 'When every picture freezes at the same time, a few minutes after the start, think of the querier first.',
    hints: s => ['All links and VLANs are fine. What keeps a multicast stream alive for longer than a few minutes?', 'Look for the querier on ' + s.sw + ': `show igmpsnooping querier vlan ' + VIDEO + '`.'] },
  nosnooping: { spots: lab => Object.values(lab.switches).filter(sw => !queries(sw, VIDEO)).map(sw => ({ sw: sw.name })), cut: s => typedAt(s.sw, 'vlan database', 'no set igmp ' + VIDEO), mend: s => typedAt(s.sw, 'vlan database', 'set igmp ' + VIDEO), find: s => ['connect ' + s.sw, 'enable', 'show igmpsnooping ' + VIDEO], learn: [13, 41],
    what: s => 'IGMP snooping was off for VLAN ' + VIDEO + ' on ' + s.sw + '. So this switch sent every stream to every port in the VLAN.', tip: 'Nobody sees this until a port is full. show igmpsnooping is part of every check before a show.',
    hints: s => ['Every picture plays. But does each port get only the video that it asked for?', 'Type `show igmpsnooping ' + VIDEO + '` on ' + s.sw + '.'] },
  badcable: { spots: lab => [...lab.endpoints.filter(e => e.sends.length).map(e => ({ sw: e.sw, port: e.port, name: e.name })), ...cables(lab).filter((_, i) => i % 2 === 0)], cut: s => ['connect ' + s.sw], damage: true, mend: s => ['connect ' + s.sw, 'newcable ' + s.port], find: s => ['connect ' + s.sw, 'enable', 'show interface ethernet ' + s.port], learn: [23, 41],
    what: s => 'The cable from ' + portName(s) + ' to ' + (s.name || s.far) + ' was damaged. The link was up, but frames arrived broken.', tip: 'A big number of errors can be old. Clear the counters, wait a minute, and look again. Only a number that grows is a fault today.',
    hints: s => ['The links are up, and the configuration is fine. Do all frames arrive in one piece?', 'Read the counters on ' + s.sw + ': `show interface ethernet ' + s.port + '`. Clear them, wait, and look if they grow.'] },
  uplinkoff: { spots: cables, cut: s => onPort(s, 'shutdown'), mend: s => onPort(s, 'no shutdown'), find: s => ['connect ' + s.sw, 'enable', FIND_PORT], learn: [4, 41],
    what: s => 'The port to ' + s.far + ' was turned off (' + portName(s) + ').', tip: 'With a spare path, nobody notices a dead link. So compare the links with the plan, also when every picture plays.',
    hints: s => ['Are all cables between the switches in use? Compare them with the plan.', 'Look at the ports of ' + s.sw + ' with `show port all`.'] },
  uplinkout: { spots: lab => cables(lab).filter((_, i) => i % 2 === 0), cut: s => ['connect ' + s.sw, 'pull ' + s.port], mend: s => ['connect ' + s.sw, 'plug ' + s.port], find: s => ['connect ' + s.sw, 'enable', FIND_PORT], learn: [4, 41],
    what: s => 'The cable from ' + portName(s) + ' to ' + s.far + ' was not plugged in.', tip: 'With a spare path, nobody notices a dead link. So compare the plan with the links, also when every picture plays.',
    hints: s => ['Are all cables between the switches in use? Compare them with the plan.', 'Look at ' + s.sw + ' with `show port all`: which port should have a link?'] },
  loop: { spots: lab => Object.values(lab.switches).filter(() => ringed(lab)).map(sw => ({ sw: sw.name })), cut: s => typedAt(s.sw, 'configure', 'no spanning-tree'), mend: s => typedAt(s.sw, 'configure', 'spanning-tree'), find: s => ['connect ' + s.sw, 'enable', 'show spanning-tree summary'], learn: [15, 16],
    what: s => 'Spanning tree was off on ' + s.sw + '. The switches are connected in a ring, so frames ran around it for ever: a broadcast storm.', tip: 'If everything breaks up at the same moment, think of a loop. Pull one cable of the ring, and the storm is over. Then look for the reason.',
    hints: s => ['Everything suffers at the same time. The switches form a ring: what must stop a loop?', 'Type `show spanning-tree summary` on each switch. Start with ' + s.sw + '.'] },
  wrongsource: { spots: lab => devices(lab).filter(d => lab.endpoints.find(e => e.name === d.name).wants).map(d => { const e = lab.endpoints.find(x => x.name === d.name), all = lab.endpoints.filter(x => x.sends.length); return { ...d, right: all.find(x => x.sends[0].group === e.wants).name, wrong: all.find(x => x.sends[0].group !== e.wants).name }; }),
    cut: s => ['tune ' + s.name + ' ' + s.wrong], mend: s => ['tune ' + s.name + ' ' + s.right], find: () => ['streams'], learn: [11, 12],
    what: s => s.name + ' asked for the stream of ' + s.wrong + ', and not for ' + s.right + '.', tip: 'This is no network fault. Each display asks for one multicast group. Compare that group with the plan.',
    hints: s => ['The network does what it was asked to do. Does each display ask for the right source?', 'Type `streams` and compare the group of ' + s.name + ' with the plan.'] },
  notsaved: { spots: lab => devices(lab).filter(d => d.vlan === VIDEO), cut: s => ['connect ' + s.sw], forgot: true, mend: s => typedAt(s.sw, '', 'write memory'), find: s => ['connect ' + s.sw, 'changes'], learn: [37, 41],
    what: s => 'Somebody had put the port of ' + s.name + ' into VLAN ' + VIDEO + ', but never saved it (' + portName(s) + '). The next restart would have turned that screen black.', tip: 'A real switch asks when you log out or restart. In this game, changes compares what runs with what is saved.',
    hints: s => ['Everything plays. Would it still play after a power cut?', 'Type `changes` on ' + s.sw + '. Is there a difference?'] },
  sleepy: { spots: lab => devices(lab).filter(d => lab.endpoints.find(e => e.name === d.name).plays), cut: s => onPort(s, 'green-mode eee'), mend: s => onPort(s, 'no green-mode eee'), find: s => ['connect ' + s.sw, 'enable', 'show green-mode'], learn: [32],
    what: s => 'The port of ' + s.name + ' was allowed to save energy (' + portName(s) + '). It fell asleep between two packets, and woke up too late.', tip: 'Turn green mode off on every port that carries sound.',
    hints: s => ['The sound arrives, but not in time. What can make a port slow for a moment?', 'Look at `show green-mode` on ' + s.sw + '.'] },
  openring: { spots: lab => Object.values(lab.switches).filter(sw => sw.stack).flatMap(sw => Object.keys(sw.stack.cables).map(port => ({ sw: sw.name, port }))), cut: s => ['connect ' + s.sw, 'pull ' + s.port], mend: s => ['connect ' + s.sw, 'plug ' + s.port], find: s => ['connect ' + s.sw, 'enable', 'show stack-port'], learn: [40, 41],
    what: s => 'One stack cable was not plugged in (stack port ' + s.port + ' of ' + s.sw + '). So the ring was only a chain.', tip: 'A chain works until the next cable breaks. show stack-port tells you if the ring is closed.',
    hints: s => ['Everything plays. But what happens if one more stack cable breaks?', 'Type `show stack-port` on ' + s.sw + '. Is every stack port up?'] },
  unitoff: { spots: lab => Object.values(lab.switches).filter(sw => sw.stack).flatMap(sw => Object.keys(sw.stack.units).slice(1).map(n => ({ sw: sw.name, n }))), cut: s => ['connect ' + s.sw, 'unit off ' + s.n], mend: s => ['connect ' + s.sw, 'unit on ' + s.n], find: s => ['connect ' + s.sw, 'enable', 'show switch'], learn: [40],
    what: s => 'Unit ' + s.n + ' of the stack had no power.', tip: 'What do all dark screens share? If all their ports begin with the same number, look at that unit first.',
    hints: s => ['What do all bad devices share? Look at the first number of their ports.', 'Type `show switch` on ' + s.sw + '. Is every unit there?'] },
  lagmode: { spots: lab => trunks(lab).filter(t => t.port.startsWith('lag')), cut: s => onPort(s, 'port-channel static'), mend: s => onPort(s, 'no port-channel static'), find: s => ['connect ' + s.sw, 'enable', 'show port-channel all'], learn: [17],
    what: s => 'The LAG between ' + s.sw + ' and ' + s.far + ' was static at ' + s.sw + ', and used LACP at the other end. So it did not come up.', tip: 'Both ends of a LAG must use the same type. If every cable has a link, but the LAG is down, compare the two ends.',
    hints: s => ['Every cable has a link, but one whole switch is cut off. What joins the two cables into one link?', 'Compare `show port-channel all` on ' + s.sw + ' and ' + s.far + '. Look at the type.'] }
};
const other = vlan => (vlan === 10 ? 20 : 10);
const ringed = lab => { const pairs = new Set(lab.links.map(l => [l.a[0], l.b[0]].sort().join('|'))); return pairs.size >= Object.keys(lab.switches).length; };
export const FAULT_KINDS = Object.keys(FAULTS);

// ---- the healthy network
const typeLines = (lab, lines) => {
  for (const l of lines) { const r = runLine(lab, l, {}); if (r.err) throw new Error(l + ': ' + r.err); lab = r.lab; }
  return lab;
};
const atRest = lab => {
  const first = Object.keys(lab.switches)[0];
  Object.assign(lab, { change: noChange(), drill: newDrill(), console: { sw: first, mode: 'user', ports: [] }, ...(lab.stackDrill && { stackDrill: newStackDrill() }) });
  return lab;
};
export function healthy(site) { const lab = makeLab(site); lab.bench = true; return atRest(simulate(lab, 60).lab); }

// Everything that a person can set or plug, and nothing about time.
const settingsOf = lab => JSON.stringify([Object.values(lab.switches).map(sw => [configOf(sw), sw.stack && Object.values(sw.stack.units).map(u => u.on), sw.stack && Object.values(sw.stack.cables)]),
  lab.links.map(l => [l.a, l.b, !!l.out, !!l.bad]), lab.endpoints.map(e => [e.sw, e.port, e.wants, !!e.out, !!e.bad])]);
function applyFault(lab, f) {
  lab = typeLines(lab, FAULTS[f.kind].cut(f.spot));
  const { sw, port } = f.spot;
  if (FAULTS[f.kind].damage) (lab.links.find(l => [l.a, l.b].some(e => e[0] === sw && e[1] === port)) || lab.endpoints.find(e => e.sw === sw && e.port === port)).bad = true;
  return lab;
}
// Whoever changed a setting also saved it. So a restart does not help.
const keepFaults = lab => { for (const sw of Object.values(lab.switches)) sw.files.startup = configOf(sw); return lab; };

// ---- what people notice
const SAYS = { none: 'the screen is black', frozen: 'the picture is frozen', degraded: 'the picture breaks up', source: 'it shows the wrong picture', clicks: 'the sound clicks', silent: 'there is no sound', link: 'it is dead', partner: 'it does not react' };
export function symptoms(site, lab) {
  const { streams, sounds } = evaluate(lab), bad = [];
  for (const e of lab.endpoints.filter(x => x.screen)) {
    const plan = site.setup.endpoints.find(x => x.name === e.name), status = streams.find(s => s.receiver === e.name)?.status, sound = sounds.find(s => s.name === e.name)?.sound;
    const kind = e.wants ? (status === 'none' ? (e.had ? 'frozen' : 'none') : status === 'degraded' ? 'degraded' : e.wants !== plan.wants ? 'source' : '') : e.plays ? (sound === 'clean' ? '' : sound) : !hasLink(lab, e) ? 'link' : trouble(lab, e) ? 'partner' : '';
    if (kind) bad.push({ name: e.name, screen: e.screen, kind, text: SAYS[kind] });
  }
  return bad;
}
const LOOK_AHEAD = 600;                             // seconds. Longer than the group membership interval

// What nobody sees yet, one line for each thing.
function hiddenProblems(site, lab, good) {
  const bad = [], full = l => l.tree.edges.map(e => [e.a, e.b, [...e.members].sort()].join(' ')).sort().join(' / ');
  if (full(lab) !== full(good) || lab.tree.storm.length) bad.push('links');
  if (lab.links.some(l => l.bad) || lab.endpoints.some(e => e.bad)) bad.push('cable');
  for (const [name, g] of Object.entries(good.switches)) {
    const sw = lab.switches[name];
    for (const t of trunks(good).filter(x => x.sw === name)) if (!g.ports[t.port].tagged.every(v => sw.ports[t.port].member.includes(v) && sw.ports[t.port].tagged.includes(v))) bad.push('trunk');
    if (!sw.stp.on || (sw.stack && !isRing(sw))) bad.push('ring');
    if (snoops(g, VIDEO) && !snoops(sw, VIDEO)) bad.push('snooping');
  }
  if (!Object.values(lab.switches).some(sw => queries(sw, VIDEO))) bad.push('querier');
  for (const e of lab.endpoints) if (!hasLink(lab, e) || vlanOf(lab, e) !== vlanOf(good, good.endpoints.find(x => x.name === e.name))) bad.push('device');
  return bad;
}
export const saysOf = list => list.map(s => s.screen + ': ' + s.text + '.');

// ---- the ticket
export const LEVELS = [
  { id: 0, title: 'Free practice', about: 'A healthy network. Pull cables, change settings, and see what happens.', faults: 0, xp: 0 },
  { id: 1, title: 'Easy', about: 'One fault, and people see it.', faults: 1, xp: 30 },
  { id: 2, title: 'Medium', about: 'Two faults.', faults: 2, xp: 60 },
  { id: 3, title: 'Hard', about: 'Three faults. At least one is silent.', faults: 3, xp: 100 }
];
const keyOf = f => f.kind + '|' + f.spot.sw + '|' + (f.spot.port || f.spot.n || '');
// Two faults never share a kind, a port or a cable, so each one has its own repair.
function clash(lab, f, g) {
  const ends = x => { const l = lab.links.find(k => [k.a, k.b].some(e => e[0] === x.spot.sw && e[1] === x.spot.port)); return [...(x.spot.port ? [x.spot.sw + '|' + x.spot.port] : []), ...(l ? [l.a.join('|'), l.b.join('|')] : []), ...(x.spot.name ? [x.spot.name] : [])]; };
  return f.kind === g.kind || ends(f).some(e => ends(g).includes(e));
}
function broken(good, faults) {
  const lab = keepFaults(faults.reduce(applyFault, clone(good)));
  for (const { kind, spot } of faults) if (FAULTS[kind].forgot) Object.assign(lab.switches[spot.sw].files.startup.ports[spot.port], { pvid: 1, member: [1], tagged: [] });
  return atRest(simulate(lab, LOOK_AHEAD).lab);
}

export function makeTicket(site, level, seed) {
  const good = healthy(site), want = LEVELS[level], roll = dice(seed * 10 + level), start = lab => ({ site: site.id, rev: site.rev, level, seed, lab });
  if (!want.faults) return { ...start(good), faults: [], says: [], silent: 0 };
  const kinds = FAULT_KINDS.filter(k => FAULTS[k].spots(good).length);
  for (let round = 0; round < 60; round++) {
    const faults = [];
    for (let tries = 0; faults.length < want.faults && tries < 40; tries++) {
      const kind = kinds[roll(kinds.length)], spots = FAULTS[kind].spots(good), f = { kind, spot: spots[roll(spots.length)] };
      if (!faults.some(g => clash(good, f, g))) faults.push(f);
    }
    if (faults.length < want.faults) continue;
    const silent = faults.filter(f => !symptoms(site, broken(good, [f])).length).length;
    if (level === 1 ? silent : silent === want.faults || (level === 3 && !silent)) continue;
    const lab = broken(good, faults), says = saysOf(symptoms(site, lab));
    if (!says.length || faults.some(f => !stillThere(lab, f))) continue;      // one fault can hide another: a missing cable ends a loop
    return { ...start(lab), faults, says, silent };
  }
  throw new Error('No ticket for ' + site.id + ', level ' + level + ', number ' + seed);
}
// Would the repair still change something? Then the fault is still there.
export function stillThere(lab, f) {
  if (FAULTS[f.kind].forgot) return unsaved(lab.switches[f.spot.sw]);
  let after = clone(lab);
  for (const l of FAULTS[f.kind].mend(f.spot)) after = runLine(after, l, {}).lab;      // "already in" is no problem here
  return settingsOf(after) !== settingsOf(lab);
}
export const repairOf = f => FAULTS[f.kind].mend(f.spot);
export const reportOf = f => ({ what: FAULTS[f.kind].what(f.spot), tip: FAULTS[f.kind].tip, find: FAULTS[f.kind].find(f.spot), mend: repairOf(f), learn: FAULTS[f.kind].learn });
export const HINTS_EACH = 3;
export const faultHint = (f, n) => n < 2 ? FAULTS[f.kind].hints(f.spot)[n] : FAULTS[f.kind].what(f.spot) + ' Type: ' + repairOf(f).map(l => '`' + l + '`').join(', ') + '.';
export const faultName = keyOf;

// Is it really repaired? What people see now, what they will see in ten minutes, what nobody sees, and what a restart would bring back.
export function checkUp(site, lab, faults = []) {
  const now = symptoms(site, lab);
  if (now.length && !symptoms(site, simulate(lab, 120).lab).length) return { ok: false, step: 'wait', lines: ['Nearly.', ...saysOf(now), 'The screens come back when the querier asks the next time. Type wait 1m, and check again.'] };
  if (now.length) return { ok: false, step: 'now', lines: ['Not yet.', ...saysOf(now)] };
  const later = symptoms(site, simulate(lab, LOOK_AHEAD).lab);
  if (later.length) return { ok: false, step: 'later', lines: ['Everything plays now. But I looked ten minutes ahead:', ...saysOf(later), 'Something still runs out.'] };
  const hidden = hiddenProblems(site, lab, healthy(site));
  if (hidden.length) { const left = Math.max(1, faults.filter(f => stillThere(lab, f)).length); return { ok: false, step: 'hidden', lines: ['Everything plays, and people are happy. But the network still hides ' + (left === 1 ? 'a fault' : left + ' faults') + ' that nobody sees.', 'Compare the network with the plan: links, VLANs, querier, snooping, counters.'] }; }
  const open = Object.values(lab.switches).filter(unsaved).map(sw => sw.name);
  if (open.length) return { ok: false, step: 'save', lines: ['Everything works. But a restart would bring the fault back: ' + open.join(' and ') + (open.length > 1 ? ' are' : ' is') + ' not saved.', 'Go to the # prompt there, and type write memory.'] };
  return { ok: true, step: 'done', lines: ['Everything works, now and in ten minutes, and it is saved.'] };
}

// ---- for the map
// One line for each cable: both ends, and how it looks. "spare" is a port that spanning tree blocks.
export function mapLinks(lab) {
  const between = lab.links.map((l, i) => {
    const up = !l.out && portUp(lab, ...l.a) && portUp(lab, ...l.b), lag = end => lab.switches[end[0]].ports[end[1]].lag;
    const works = up && [l.a, l.b].every(end => !lag(end) || activeMembers(lab, end[0], lag(end)).includes(end[1]));
    const spare = up && [l.a, l.b].find(end => lab.tree.blocked.includes(end[0] + '|' + (lag(end) || end[1])));
    return { id: 'link ' + i, type: 'link', a: l.a, b: l.b, out: !!l.out, state: !up ? 'down' : !works ? 'alone' : spare ? 'spare' : 'up', blocked: spare || null, lag: lag(l.a) };
  });
  const stack = Object.values(lab.switches).filter(sw => sw.stack).flatMap(sw => Object.entries(sw.stack.cables).map(([a, c]) => ({ id: 'stack ' + sw.name + ' ' + a, type: 'stack', a: [sw.name, a], b: [sw.name, c.to], out: c.out, state: !c.out && !c.bad && [a, c.to].every(p => sw.stack.units[p.split('/')[0]].on) ? 'up' : 'down', blocked: null, lag: null })));
  return [...between, ...stack, ...lab.endpoints.map(e => ({ id: 'device ' + e.name, type: 'device', a: [e.name, ''], b: [e.sw, e.port], out: !!e.out, state: hasLink(lab, e) ? 'up' : 'down', blocked: null, lag: null }))];
}
