// Finds mistakes in the content before it reaches the game. Returns a list of plain messages.
import { checkUp, healthy } from '../src/engine/tickets.js';
import { makeLab, expandPorts } from '../src/engine/state.js';
import { simulate } from '../src/engine/traffic.js';
import { GOALS, SCENE_TYPES } from '../src/engine/checks.js';

import { SYSTEMS } from '../src/engine/audio.js';
import { PICTURES, DEVICES, lectureTime } from '../src/engine/lecture.js';

const isText = x => typeof x === 'string' && x.trim() !== '';
const isTextList = x => Array.isArray(x) && x.length > 0 && x.every(isText);

export function missionProblems(m, chapters) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); };
  need(Number.isInteger(m.id), 'id must be a whole number');
  need(Number.isInteger(m.rev), 'rev must be a whole number (raise it when the setup changes)');
  need(isText(m.title), 'title is missing');
  need(m.xp > 0, 'xp must be above 0');
  need(chapters.some(c => c.id === m.chapter), 'chapter "' + m.chapter + '" is not in chapters.json');
  for (const k of ['story', 'facts', 'commands', 'debrief']) need(isTextList(m[k]), k + ' must be a list of text');
  need(isTextList(m.hints) && m.hints.length === 3, 'there must be exactly 3 hints');
  need(isTextList(m.askCustomer) && m.askCustomer.length <= 2, 'askCustomer must have 1 or 2 questions');
  need(Array.isArray(m.goals) && m.goals.length >= 1 && m.goals.length <= 4, 'there must be 1 to 4 goals');
  for (const g of m.goals || []) {
    if (!GOALS[g.type]) { bad.push('goal type "' + g.type + '" does not exist'); continue; }
    need(isText(g.text), 'a ' + g.type + ' goal has no text');
    for (const k of GOALS[g.type].needs) need(g[k] !== undefined, 'the ' + g.type + ' goal needs "' + k + '"');
  }
  const s = m.setup;
  if (!s || !Array.isArray(s.switches) || !s.switches.length || !Array.isArray(s.endpoints)) return [...bad, 'setup needs switches and endpoints'];
  const has = (sw, port) => { const x = s.switches.find(y => y.name === sw); return !!x && expandPorts(x.ports).includes(port); };
  for (const sw of s.switches) {
    need(expandPorts(sw.ports).length > 0, sw.name + ': bad port list "' + sw.ports + '"');
    need(!!sw.igmp, sw.name + ': igmp is missing');
    need(sw.igmp?.querier?.interval > 0, sw.name + ': igmp.querier.interval must be above 0');
    for (const [id, list] of Object.entries(sw.access || {})) {
      need(id === '1' || (sw.vlans || {})[id], sw.name + ': VLAN ' + id + ' is used but not listed in vlans');
      for (const p of list.flatMap(expandPorts)) need(has(sw.name, p), sw.name + ': VLAN ' + id + ' uses port ' + p + ', which does not exist');
    }
  }
  // A stack: its cables join its own units, with ports that are not normal ports. It needs spanning tree, like every mission with LAGs.
  for (const x of s.switches.filter(y => y.stack)) {
    const { units = [], cables = [] } = x.stack, ends = cables.flatMap(c => [c.a, c.b]);
    need(!!x.stp && units.length > 1 && expandPorts(x.ports).every(p => units.includes(Number(p.split('/')[0]))), x.name + ': a stack needs "stp", two or more units, and ports that begin with the number of a unit');
    need(ends.every(p => units.includes(Number(String(p).split('/')[0])) && !has(x.name, p)) && new Set(ends).size === ends.length, x.name + ': a stack cable uses a port twice, a normal port, or a unit that does not exist');
  }
  for (const k of Object.keys(s.errors || {})) need(has(...k.split('|')), 'errors names ' + k + ', which does not exist');
  need(!!s.errors || ![...(s.links || []), ...s.endpoints].some(x => x.bad), 'a damaged cable needs "errors" in the setup');
  for (const p of s.profiles || []) need(isText(p.name) && !/\s/.test(p.name) && isText(p.about) && s.switches.every(x => p.vlan === 1 || (x.vlans || {})[p.vlan]), 'a profile needs a name of one word, "about", and a VLAN that every switch has');
  for (const e of s.endpoints) need(has(e.sw, e.port), e.name + ' is on ' + e.sw + ' port ' + e.port + ', which does not exist');
  for (const l of s.links || []) for (const x of [l.a, l.b]) need(has(...x), 'a link uses ' + x.join(' port ') + ', which does not exist');
  const names = s.endpoints.map(e => e.name);
  if (s.switches.some(x => x.stp)) for (const x of s.switches) need(!!x.stp && isText(x.mac), x.name + ': with spanning tree, every switch needs stp and mac');
  // With routing, every device needs a full address or DHCP, and every routed VLAN must exist.
  if (s.switches.some(x => x.l3)) for (const e of s.endpoints) need(e.dhcp === 1 ? !e.ip : isText(e.ip) && isText(e.mask) && isText(e.gw), e.name + ': with routing, a device needs ip, mask and gw, or "dhcp": 1');
  // With PTP, every switch says how it treats the messages, and every sound comes from a device with a clock.
  const ptp = s.endpoints.filter(e => e.ptp).map(e => e.name);
  if (ptp.length) for (const x of s.switches) need(!!x.ptp && (x.ptp.off || []).every(p => has(x.name, p)), x.name + ': with PTP devices, every switch needs "ptp", and its "off" ports must exist');
  for (const e of s.endpoints.filter(x => x.ptp)) need([e.ptp.domain, e.ptp.p1, e.ptp.class].every(Number.isInteger) && typeof e.ptp.lead === 'boolean' && isText(e.mac) && (!e.plays || ptp.includes(e.plays)), e.name + ': ptp needs lead, domain, p1 and class, and "plays" must name a PTP device');
  // NDI: a receiver names its source, and both have NDI settings. PoE with a budget, and 10G ports that exist.
  for (const e of s.endpoints.filter(x => x.views)) need(s.endpoints.some(x => x.name === e.views && x.ndi && x.ndi.mbps > 0) && !!e.ndi, e.name + ': "views" must name an NDI source, and both need "ndi"');
  for (const x of s.switches) need((x.fast || []).flatMap(expandPorts).every(p => has(x.name, p)) && (x.poe?.budget === undefined || x.poe.budget > 0), x.name + ': "fast" must list ports that exist, and poe.budget must be above 0');
  // Sound without PTP clocks: Dante and AES67 need switches with "qos", AVB needs switches with "avb".
  for (const e of s.endpoints.filter(x => x.plays && !x.ptp)) need(names.includes(e.plays) && Object.hasOwn(SYSTEMS, e.system) && s.switches.every(x => e.system === 'avb' ? x.avb : x.qos), e.name + ': "plays" must name a device, "system" must be ' + Object.keys(SYSTEMS).join(', ') + ', and every switch needs "qos" or "avb"');
  for (const e of s.endpoints) need(!e.copies || (names.includes(e.copies.to) && e.copies.mbps > 0), e.name + ': "copies" needs "to", a device, and "mbps"');
  for (const e of s.endpoints) need(!e.partner || names.includes(e.partner), e.name + ': its partner ' + e.partner + ' does not exist');
  for (const x of s.switches) for (const v of Object.keys(x.l3?.vlans || {})) need(v === '1' || !!(x.vlans || {})[v], x.name + ': VLAN ' + v + ' is routed but not listed in vlans');
  for (const e of s.endpoints) if (e.power) need(e.power.mw > 0 && !!s.switches.find(x => x.name === e.sw)?.poe, e.name + ' needs PoE, so its switch needs "poe": true');
  for (const g of m.goals || []) {
    for (const n of [...(g.names || []), ...Object.keys(g.labels || {}), ...(g.name ? [g.name] : [])]) need(names.includes(n) || (g.type === 'labels' && (s.links || []).some(l => l.b[0] === n)), 'the ' + g.type + ' goal names ' + n + ', which does not exist');
    for (const n of [...(g.pairs || []).flat(), ...(g.apart || []).flat(), ...Object.keys(g.homes || {})]) need(names.includes(n), 'the ' + g.type + ' goal names ' + n + ', which does not exist');
    if (g.type === 'clock') for (const n of [...g.names, g.leader, ...(g.backup ? [g.backup] : [])]) need(ptp.includes(n), 'the clock goal names ' + n + ', which has no PTP clock');
    for (const x of g.ends || []) need(has(...x), 'the ' + g.type + ' goal uses ' + x.join(' port ') + ', which does not exist');
    for (const n of [...(g.between || []), ...(g.sw ? [g.sw] : [])]) need(s.switches.some(x => x.name === n), 'the ' + g.type + ' goal names switch ' + n + ', which does not exist');
    for (const p of g.sw ? Array.isArray(g.ports) ? g.ports : Object.keys(g.ports || {}) : []) need(has(g.sw, p), 'the ' + g.type + ' goal uses ' + g.sw + ' port ' + p + ', which does not exist');
    const files = n => !!s.switches.find(x => x.name === n)?.files, reads = n => files(n) && !!s.switches.find(x => x.name === n).mgmt;
    if (['saved', 'restarted', 'safe'].includes(g.type)) need(g.sw ? files(g.sw) : s.switches.every(x => files(x.name)), 'the ' + g.type + ' goal needs a switch with "files"');
    if (['ring', 'outlived', 'twounits'].includes(g.type)) need(s.switches.some(x => x.stack && (!g.sw || x.name === g.sw) && (!/^unit/.test(g.what || '') || x.stack.units.includes(Number(g.what.slice(5))))), 'the ' + g.type + ' goal needs a stack');
    if (g.type === 'errorfree') need(!!s.errors && has(g.sw, g.port), 'the errorfree goal needs "errors" in the setup, and a port that exists');
    if (g.type === 'profiled') need((s.profiles || []).some(p => p.name === g.profile), 'the profiled goal names profile ' + g.profile + ', which does not exist');
    if (['syslog', 'snmp'].includes(g.type)) need((g.switches || [g.sw]).every(reads) && s.endpoints.some(e => e.ip === g.ip), 'the ' + g.type + ' goal needs switches with "files" and "mgmt", and a server with the address ' + g.ip);
    if (g.type === 'awake') need(s.endpoints.find(e => e.name === g.name)?.power?.at > 0, 'the awake goal needs a device with power.at and power.later');
    if (g.type === 'ping') need(!!s.switches.find(x => x.name === g.from)?.mgmt, 'the ping goal starts from ' + g.from + ', which has no mgmt address');
  }
  for (const sw of s.switches) if (sw.mgmt) need(isText(sw.mgmt.ip) && (sw.mgmt.vlan === 1 || !!(sw.vlans || {})[sw.mgmt.vlan]), sw.name + ': mgmt needs an ip and a VLAN that exists');
  need(new Set(names).size === names.length, 'two devices share a name');
  if (!bad.length) {
    try {
      const { lab } = simulate(makeLab(m));
      need(!m.goals.some(g => g.type !== 'answer' && GOALS[g.type].test(lab, g)), 'a goal is already met at the start');
    } catch (e) { bad.push('setup does not run: ' + e.message); }
  }
  return bad;
}

// A network for the lab. Its setup follows the rules of a mission, everything works, and every device has a place on the map.
const EMPTY = { id: 1, rev: 1, title: 'x', xp: 1, chapter: 'x', story: ['x'], facts: ['x'], commands: ['x'], debrief: ['x'], hints: ['x', 'x', 'x'], askCustomer: ['x'], goals: [{ type: 'answer', text: 'x', value: 'x' }] };
export function siteProblems(s, lectures) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); };
  need(/^[a-z]+$/.test(s.id || '') && Number.isInteger(s.rev) && Number.isInteger(s.order) && isText(s.title) && isText(s.about), 'a site needs id, rev, order, title and about');
  need(isTextList(s.commands) && Array.isArray(s.learn) && s.learn.every(id => lectures.includes(id)), 'a site needs commands, and "learn" with lectures that exist');
  bad.push(...missionProblems({ ...EMPTY, setup: s.setup }, [{ id: 'x' }]));
  if (bad.length) return bad;
  need(s.setup.switches.every(x => x.stp && x.files && x.mgmt) && !!s.setup.errors, 'every switch of the lab needs stp, files and mgmt, and the setup needs errors');
  const places = [...s.setup.endpoints.map(e => e.name), ...s.setup.switches.flatMap(x => x.stack ? x.stack.units.map(u => x.name + '/' + u) : [x.name])];
  for (const n of places) { const at = (s.map || {})[n]; need(Array.isArray(at) && at[0] >= 20 && at[0] <= 380 && at[1] >= 20 && at[1] <= 480, n + ' needs a place on the map'); }
  if (!bad.length) { const r = checkUp(s, healthy(s)); need(r.ok, 'the network is not healthy: ' + r.lines.join(' ')); }
  return bad;
}
export function lessonProblems(l) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); };
  need(isText(l.title), 'title is missing');
  need(Array.isArray(l.scenes) && l.scenes.length >= 3 && l.scenes.length <= 5, 'there must be 3 to 5 scenes');
  (l.scenes || []).forEach((s, i) => {
    need(isText(s.say), 'scene ' + (i + 1) + ' has no text');
    need(s.see && SCENE_TYPES.includes(s.see.type), 'scene ' + (i + 1) + ' has an unknown type "' + (s.see && s.see.type) + '"');
    if (s.see?.type === 'pic') pictureProblems(s.see.pic || {}, 1, 'scene ' + (i + 1) + ': ', need);
  });
  const q = l.quiz;
  need(q && isText(q.q) && isText(q.why) && isTextList(q.options) && !!q.options[q.answer], 'the quiz needs q, options, answer and why');
  return bad;
}

const quizOk = q => q && isText(q.q) && isText(q.why) && isTextList(q.options) && !!q.options[q.answer];
// One picture: the right parts, times that exist, and devices that exist. "lines" is the number of sentences.
function pictureProblems(see, lines, at, need) {
  if (!PICTURES[see.type]) return need(false, at + 'unknown picture type "' + see.type + '"');
  for (const k of PICTURES[see.type]) need(see[k] !== undefined, at + 'the picture needs "' + k + '"');
  for (const list of Object.values(see).filter(Array.isArray)) for (const x of list) {
    for (const k of ['at', 'to']) if (typeof x === 'object' && x[k] !== undefined && !Array.isArray(x)) need(x[k] >= 1 && x[k] <= lines, at + '"' + k + '": ' + x[k] + ' points at a sentence that does not exist');
  }
  if (see.type !== 'net') return;
  const ids = (see.nodes || []).map(n => n.id);
  need(new Set(ids).size === ids.length, at + 'two devices share an id');
  for (const n of see.nodes || []) need(DEVICES.includes(n.kind) && n.x >= 60 && n.x <= 740 && n.y >= 50 && n.y <= 390, at + n.id + ' has an unknown kind or is off the picture');
  // An option that the drawing does not know would be ignored without a word.
  const known = { nodes: 'id kind x y label sub at to', links: 'a b at to off shift radio', flows: 'path text at to tone then shift', notes: 'x y text at to tone' };
  for (const [part, words] of Object.entries(known)) for (const x of see[part] || []) for (const k of Object.keys(x)) need(words.split(' ').includes(k), at + 'the drawing does not know "' + k + '" in ' + part);
  for (const k of see.links || []) need(ids.includes(k.a) && ids.includes(k.b), at + 'a link uses a device that does not exist');
  for (const f of see.flows || []) need(f.path.length > 1 && f.path.every(p => ids.includes(p)) && isText(f.text), at + 'a flow uses a device that does not exist, or has no text');
}
export function lectureProblems(l, missions) {
  const bad = [], need = (ok, msg) => { if (!ok) bad.push(msg); };
  need(Number.isInteger(l.id), 'id must be a whole number');
  need(Number.isInteger(l.order), '"order" (the place in the course) must be a whole number');
  need(isText(l.title) && isText(l.about) && isText(l.part), 'title, about and part are needed');
  need(Array.isArray(l.terms) && l.terms.length >= 3 && l.terms.every(t => isTextList(t) && t.length === 2), 'terms must be a list of at least 3 pairs: the term and what it means');
  need(Array.isArray(l.questions) && l.questions.length === 3 && l.questions.every(quizOk), 'there must be 3 questions, each with q, options, answer and why');
  for (const id of l.before || []) need(missions.includes(id), '"before" names mission ' + id + ', which does not exist');
  if (!Array.isArray(l.scenes) || !l.scenes.length || !l.scenes.every(s => isTextList(s.say) && s.see)) return [...bad, 'every scene needs "say" (a list of sentences) and "see"'];
  l.scenes.forEach((s, i) => pictureProblems(s.see, s.say.length, 'scene ' + (i + 1) + ': ', need));
  const secs = lectureTime(l);
  need(secs >= 60 && secs <= 300, 'a lecture must take 1 to 5 minutes, this one takes ' + Math.round(secs) + ' seconds');
  return bad;
}
