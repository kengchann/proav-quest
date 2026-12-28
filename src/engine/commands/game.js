// Commands that belong to the game, not to a switch. They work in every mode and must be typed in full.
import { clockText, expandPorts } from '../state.js';
import { table } from './table.js';
import { activeMembers, newDrill } from '../tree.js';
import { hasLink } from '../reach.js';
import { routed, trouble, talks, faces, forget } from '../routing.js';
import { isHost } from '../ip.js';
import { timed, TIME_LIMIT } from '../clock.js';
import { listeners, SYSTEMS } from '../audio.js';
import { viewers, finds, setMode } from '../video.js';
import { applyProfile, configOf, configDiff, unsaved, NO_FILES } from '../control.js';
import { evaluate, moveEndpoint, changeSource, repatch, replugged, askAgain } from '../traffic.js';
import { stackCable, newStackDrill } from '../stack.js';
import { damaged, NO_ERRORS } from '../errors.js';

const LOOKS = { ok: 'playing', degraded: 'breaking up', flooding: 'playing' };
export const looks = (status, had) => LOOKS[status] || (had ? 'FROZEN' : 'no picture');
export function duration(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return [h && h + ' h', m && m + ' min', s && s + ' s'].filter(Boolean).join(' ') || '0 s';
}
// Less than a minute is no test.
const tooShort = lab => { if (lab.stackDrill.at !== null && lab.now - lab.stackDrill.at < 60) lab.stackDrill = newStackDrill(); };
// The cables between switches: pull one out, or put it back.
const cable = (lab, port, out) => {
  const { sw } = lab.console;
  if (!lab.tree) return { err: 'In this mission, the cables between the switches stay where they are.' };
  const own = stackCable(lab.switches[sw], port);
  if (own) {
    if (own.cable.out === out) return { err: 'That cable is already ' + (out ? 'out.' : 'in.') };
    own.cable.out = out;
    if (out) lab.stackDrill = { at: lab.now, what: 'cable' }; else tooShort(lab);
    askAgain(lab);
    return { out: 'The stack cable from ' + port + ' to ' + own.far + ' is ' + (out ? 'out. Put it back with: plug ' + port : 'in.') };
  }
  const link = lab.links.find(l => [l.a, l.b].some(e => e[0] === sw && e[1] === port) && (l.from === undefined || lab.now >= l.from));
  const dev = lab.bench && lab.endpoints.find(e => e.sw === sw && e.port === port);      // in the lab, also the cables of the devices
  if (dev) {
    if (!!dev.out === out) return { err: 'That cable is already ' + (out ? 'out.' : 'in.') };
    dev.out = out;
    if (!out) replugged(lab, sw, port);
    return { out: 'The cable from ' + port + ' to ' + dev.name + ' is ' + (out ? 'out. Put it back with: plug ' + port : 'in again.') };
  }
  if (!link) return { err: 'No cable to another switch on port ' + port + ' of ' + sw + '.' };
  if (!!link.out === out) return { err: 'That cable is already ' + (out ? 'out.' : 'in.') };
  const far = link.a[0] === sw && link.a[1] === port ? link.b : link.a, { lag } = lab.switches[sw].ports[port];
  if (out) lab.drill = { at: lab.now, lag: !!lag && activeMembers(lab, sw, lag).includes(port) };
  else if (lab.drill.at !== null && lab.now - lab.drill.at < 60) lab.drill = newDrill();
  link.out = out;
  return { out: 'The cable from ' + sw + ' port ' + port + ' to ' + far.join(' port ') + ' is ' + (out ? 'out. Put it back with: plug ' + port : 'in again.') };
};
// The network settings of a device: only in missions with routing.
const onDevice = fn => ({ lab }, [name, ...rest]) => {
  if (!routed(lab)) return { err: 'This mission does not simulate the IP settings of the devices.' };
  const ep = lab.endpoints.find(e => e.name.toLowerCase() === name.toLowerCase());
  return ep ? fn(lab, ep, rest) : { err: 'No device called ' + name + '. Here: ' + lab.endpoints.map(e => e.name).join(', ') };
};
const settings = ep => [ep.name + (ep.dhcp ? ', address from DHCP' + (ep.server ? ' (' + ep.server + ')' : '') : ', address set by hand'), '  IP address       ' + (ep.ip || 'none'), '  Subnet mask      ' + (ep.mask || 'none'), '  Default gateway  ' + (ep.gw || 'none')].join('\n');
const HEARD = { clean: 'clear sound', clicks: 'CLICKING', silent: 'no sound' };
const NO_CLOCKS = { err: 'This mission has no PTP clocks.' };
const SETTINGS = { priority: ['p1', 255], domain: ['domain', 127] };
const NO_NDI = { err: 'This mission has no NDI video.' };
const NDI_GROUP = '239.255.0.';
const MAX_WAIT = 4 * 3600;

export const GAME = [
  { words: 'wait <time>', about: 'Let time pass, for example: wait 10m', run: (ctx, [sec]) =>
    sec < 1 || sec > MAX_WAIT ? { err: 'Wait between 1 second and 4 hours, for example: wait 10m' } : { wait: sec } },
  { words: 'streams', about: 'What the audience sees and hears', run: ({ lab }) => {
    const { streams, swamped, sounds, copies } = evaluate(lab), others = lab.endpoints.filter(e => e.screen && !e.wants && !e.plays && !e.copies && !e.views);
    return { out: ['Time ' + clockText(lab),
      ...streams.map(s => { const e = lab.endpoints.find(x => x.name === s.receiver); return s.receiver.padEnd(12) + s.group.padEnd(13) + looks(s.status, e.had); }),
      ...sounds.map(c => c.name.padEnd(12) + lab.endpoints.find(e => e.name === c.name).plays.padEnd(13) + HEARD[c.sound]),
      ...copies.map(c => c.name.padEnd(12) + 'copy job'.padEnd(13) + (c.ok ? 'running' : 'STOPPED')),
      ...others.map(e => e.name.padEnd(12) + 'no video'.padEnd(13) + (!hasLink(lab, e) ? 'no link' : trouble(lab, e) ? trouble(lab, e) : swamped.includes(e.name) ? 'crawling' : 'working normally'))].join('\n') };
  } },
  { words: 'tune <name> <name>', usage: 'tune <display> <source>', about: 'Change the source of a display, for example: tune DEC-1 ENC-2', run: ({ lab }, [name, source]) => {
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const ep = lab.endpoints.find(e => e.wants && same(e.name, name)), src = lab.endpoints.find(e => e.sends.length && same(e.name, source));
    if (!ep) return { err: 'No display called ' + name + '. Here: ' + lab.endpoints.filter(e => e.wants).map(e => e.name).join(', ') };
    if (!src) return { err: 'No source called ' + source + '. Here: ' + lab.endpoints.filter(e => e.sends.length).map(e => e.name).join(', ') };
    if (ep.wants === src.sends[0].group) return { err: ep.name + ' is already on ' + src.name + '.' };
    changeSource(lab, ep.name, src.sends[0].group);
    return { out: ep.name + ' now asks for ' + src.name + ' (' + src.sends[0].group + ').' };
  } },
  { words: 'connect <name>', about: 'Move the console to another switch', run: ({ lab }, [name]) => {
    const ours = Object.keys(lab.switches).filter(n => !lab.switches[n].guest), sw = ours.find(n => n.toLowerCase() === name.toLowerCase());
    if (!sw) return { err: 'No switch called ' + name + '. Here: ' + ours.join(', ') };
    lab.console = { sw, mode: 'user', ports: [] };
    return { out: 'Console connected to ' + sw + '.' };
  } },
  { words: 'move <name> <port>', about: 'Unplug a device and patch it into a port (the same port restarts its link)', run: ({ lab }, [name, port]) => {
    const ep = lab.endpoints.find(e => e.name.toLowerCase() === name.toLowerCase());
    if (!ep) return { err: 'No device called ' + name + '. Here: ' + lab.endpoints.map(e => e.name).join(', ') };
    if (!lab.switches[ep.sw].ports[port]) return { err: 'There is no port ' + port + ' on ' + ep.sw + '.' };
    const other = lab.endpoints.find(e => e !== ep && e.sw === ep.sw && e.port === port);
    if (other || lab.links.some(l => [l.a, l.b].some(x => x[0] === ep.sw && x[1] === port))) return { err: 'Port ' + port + ' is already in use' + (other ? ' by ' + other.name : '') + '.' };
    moveEndpoint(lab, ep.name, port);
    return { out: ep.name + ' is patched into ' + port + '.' };
  } },
  { words: 'ipconfig <name>', usage: 'ipconfig <device>', about: 'The IP settings of a device', run: onDevice((lab, ep) => ({ out: settings(ep) })) },
  { words: 'test <name> <name>', usage: 'test <device> <device or address>', about: 'Ping from one device to another: test PANEL-1 SRV-1', run: onDevice((lab, ep, [target]) => {
    const other = lab.endpoints.find(e => e.name.toLowerCase() === target.toLowerCase()), ip = other ? other.ip : target;
    if (!other && !/^\d{1,3}(\.\d{1,3}){3}$/.test(target)) return { err: 'No device called ' + target + '. Give a device or an IP address.' };
    if (!ep.ip) return { out: ep.name + ' has no IP address, so it cannot send anything.' };
    if (!ip) return { out: other.name + ' has no IP address, so nobody can reach it.' };
    const ok = talks(lab, ep, ip);
    return { out: ep.name + ' (' + ep.ip + ') pings ' + (other ? other.name + ' (' + ip + ')' : ip) + ': 4 sent, ' + (ok ? '4 received. It works.' : '0 received. No answer.') };
  }) },
  { words: 'setip <name> <ip> <mask> <ip>', usage: 'setip <device> <address> <mask> <gateway>', about: 'Set the IP address of a device by hand', run: onDevice((lab, ep, [ip, mask, gw]) => {
    if (!isHost(ip, mask)) return { err: ip + ' is the first or the last address of its network. A device cannot use it.' };
    const owner = lab.endpoints.find(e => e !== ep && e.ip === ip) || faces(lab).find(f => f.ip === ip);
    if (owner) return { err: ip + ' already belongs to ' + (owner.name || owner.sw) + '.' };
    Object.assign(ep, { ip, mask, gw, dhcp: 0, server: '' });
    return { out: settings(ep) };
  }) },
  { words: 'renew <name>', usage: 'renew <device>', about: 'Let a device ask for a new address with DHCP', run: onDevice((lab, ep) => { ep.dhcp = 1; forget(ep); return { out: ep.name + ' gives its address back and asks for a new one.' }; }) },
  { words: 'clocks', about: 'PTP: which clock each device follows, and how far off it may be', run: ({ lab }) => {
    if (!timed(lab)) return NO_CLOCKS;
    const rows = evaluate(lab).clocks.map(c => { const { ptp } = lab.endpoints.find(e => e.name === c.name); return [c.name, c.leader === c.name ? 'itself' : c.leader || 'nobody', c.leader && c.leader !== c.name ? c.off.toFixed(2) + ' us' : c.leader ? 'leader' : '', ptp.domain, ptp.p1, ptp.class]; });
    return { out: table([['Device', 'Follows', 'Off by', 'Domain', 'Priority 1', 'Class']], rows) + '\nSound needs ' + TIME_LIMIT + ' us (microsecond) or better.' };
  } },
  { words: 'setclock <name> <name> <number>', usage: 'setclock <device> priority <0-255>, or setclock <device> domain <0-127>', about: 'Change the PTP settings of a device, as you would in its own app', run: ({ lab }, [name, what, value]) => {
    if (!timed(lab)) return NO_CLOCKS;
    const ep = lab.endpoints.find(e => e.ptp && e.name.toLowerCase() === name.toLowerCase()), set = Object.hasOwn(SETTINGS, what.toLowerCase()) && SETTINGS[what.toLowerCase()];
    if (!ep) return { err: 'No PTP device called ' + name + '. Here: ' + lab.endpoints.filter(e => e.ptp).map(e => e.name).join(', ') };
    if (!set) return { err: 'You can set priority or domain. For example: setclock ' + ep.name + ' priority 128' };
    if (value > set[1]) return { err: 'The ' + what.toLowerCase() + ' goes from 0 to ' + set[1] + '.' };
    ep.ptp[set[0]] = value;
    return { out: ep.name + ': PTP ' + what.toLowerCase() + ' is now ' + value + '.' };
  } },
  { words: 'sounds', about: 'The speakers: where their sound comes from, how its packets are marked (DSCP), and how it sounds', run: ({ lab }) => {
    const all = listeners(lab), { sounds } = evaluate(lab);
    if (!all.length) return { err: 'This mission has no Dante, AES67 or AVB sound.' };
    return { out: table([['Device', 'Sound', 'From', 'System', 'DSCP sound', 'DSCP clock']], all.map(e => { const s = SYSTEMS[e.system]; return [e.name, HEARD[sounds.find(x => x.name === e.name).sound], e.plays, s.label, s.sound ?? 'none', s.clock ?? 'none']; })) };
  } },
  { words: 'ndi', about: 'NDI video: who watches which source, does it find the source, and one copy for each or multicast', run: ({ lab }) => {
    const all = viewers(lab), { streams } = evaluate(lab);
    if (!all.length) return NO_NDI;
    const sources = lab.endpoints.filter(e => e.ndi && !e.views), found = e => finds(lab, e) ? 'yes' : 'NO', copies = s => s.ndi.group ? 1 : streams.filter(x => x.group === s.name && x.status !== 'none').length;
    return { out: table([['Source', 'Mbps', 'Copies', 'Mode', 'Server']], sources.map(s => [s.name, s.ndi.mbps, copies(s), s.ndi.group ? 'multicast' : 'unicast', s.ndi.server || 'mDNS'])) + '\n\n' +
      table([['Receiver', 'Watches', 'Finds it', 'Picture', 'Server']], all.map(e => [e.name, e.views, found(e), looks(streams.find(s => s.receiver === e.name).status, e.had), e.ndi.server || 'mDNS'])) };
  } },
  { words: 'setndi <name> <name> <name>', usage: 'setndi <source> mode <unicast or multicast>, or setndi <device> server <address or none>', about: 'Change the NDI settings of a device, as you would in its own app', run: ({ lab }, [name, what, value]) => {
    if (!viewers(lab).length) return NO_NDI;
    const ep = lab.endpoints.find(e => e.ndi && e.name.toLowerCase() === name.toLowerCase()), key = what.toLowerCase(), v = value.toLowerCase();
    if (!ep) return { err: 'No NDI device called ' + name + '. Here: ' + lab.endpoints.filter(e => e.ndi).map(e => e.name).join(', ') };
    if (key === 'server') {
      if (v !== 'none' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return { err: 'Give the IP address of the discovery server, or none.' };
      ep.ndi.server = v === 'none' ? '' : v;
      return { out: ep.name + (ep.ndi.server ? ' now uses the discovery server ' + v + '.' : ' now uses mDNS.') };
    }
    if (key !== 'mode' || !['unicast', 'multicast'].includes(v)) return { err: 'Use it like this: setndi CAM-1 mode multicast, or setndi CAM-1 server 10.40.0.5' };
    if (ep.views) return { err: ep.name + ' is a receiver. The mode belongs to the source, ' + ep.views + '.' };
    setMode(lab, ep, v === 'multicast' ? NDI_GROUP + ep.ip.split('.')[3] : '');
    for (const e of lab.endpoints.filter(x => x.views === ep.name && x.wants)) changeSource(lab, e.name, e.wants);
    return { out: ep.name + ' now sends ' + (ep.ndi.group ? 'one multicast stream, to ' + ep.ndi.group + '.' : 'one unicast copy to each receiver.') };
  } },
  { words: 'patch <port> <port>', about: 'Move the cable to another switch from one port to another, at the switch you are on: patch 0/10 0/11', run: ({ lab }, [from, to]) => {
    const { sw } = lab.console, { ports } = lab.switches[sw];
    if (!lab.switches[sw].stack && (lab.tree || ports[from]?.fixed === undefined)) return { err: lab.tree || ports[from] ? 'In this mission, the cables between the switches stay where they are.' : 'There is no port ' + from + ' on ' + sw + '.' };
    const end = lab.links.flatMap(l => [l.a, l.b]).find(e => e[0] === sw && e[1] === from);
    if (!end) return { err: 'No cable to another switch on port ' + from + ' of ' + sw + '.' };
    if (!ports[to]) return { err: 'There is no port ' + to + ' on ' + sw + '.' };
    if (lab.endpoints.some(e => e.sw === sw && e.port === to) || lab.links.some(l => [l.a, l.b].some(e => e[0] === sw && e[1] === to))) return { err: 'Port ' + to + ' is already in use.' };
    repatch(lab, end, to);
    return { out: 'At ' + sw + ', the cable is now in port ' + to + '.' };
  } },
  { words: 'changes', about: 'Compare the running configuration of this switch with the saved one', run: ({ sw }) => {
    if (!sw.files) return NO_FILES;
    const d = configDiff(configOf(sw), sw.files.startup), show = (title, l) => l.length ? [title, ...l.map(x => '  ' + x)] : [];
    return { out: d.unsaved.length + d.missing.length ? [...show('Only in running-config (a restart loses this):', d.unsaved), ...show('Only in startup-config (a restart brings this back):', d.missing)].join('\n') : 'No difference. Everything on ' + sw.name + ' is saved.' };
  } },
  { words: 'profile <name> <name>', usage: 'profile <profile> <ports>', about: 'What the Apply button of the control page does: profile Video 0/1-0/4', run: ({ lab, sw }, [name, text]) => {
    if (!lab.profiles) return { err: 'This mission has no control page.' };
    const p = lab.profiles.find(x => x.name.toLowerCase() === name.toLowerCase()), ports = [...new Set(text.split(',').flatMap(expandPorts))], bad = ports.find(x => !sw.ports[x]);
    if (!p) return { err: 'No profile called ' + name + '. Here: ' + lab.profiles.map(x => x.name).join(', ') };
    if (!ports.length || bad) return { err: 'There is no port ' + (bad || text) + ' on ' + sw.name + '.' };
    applyProfile(sw, p, ports);
    for (const x of ports) replugged(lab, sw.name, x);
    return { out: sw.name + ': ' + ports.join(', ') + (ports.length > 1 ? ' now have' : ' now has') + ' the profile ' + p.name + ' (VLAN ' + p.vlan + ').' + (unsaved(sw) ? ' This is not saved yet.' : '') };
  } },
  { words: 'pull <port>', about: 'Unplug a cable between two switches, at the switch you are on. In the lab, any cable', run: ({ lab }, [p]) => cable(lab, p, true) },
  { words: 'plug <port>', about: 'Put that cable back', run: ({ lab }, [p]) => cable(lab, p, false) },
  { words: 'unit <name> <number>', usage: 'unit <off or on> <number>', about: 'Turn one switch of a stack off or on: unit off 2', run: ({ lab, sw }, [what, n]) => {
    const on = what.toLowerCase() === 'on';
    if (!sw.stack) return { err: sw.name + ' is not a stack.' };
    if (!on && what.toLowerCase() !== 'off') return { err: 'Use it like this: unit off 2, or unit on 2' };
    if (!sw.stack.units[n]) return { err: sw.name + ' has no unit ' + n + '. Here: ' + Object.keys(sw.stack.units).join(', ') + '.' };
    if (sw.stack.units[n].on === on) return { err: 'Unit ' + n + ' is already ' + (on ? 'on.' : 'off.') };
    if (!on && Object.values(sw.stack.units).filter(u => u.on).length === 1) return { err: 'That is the last unit that is still on.' };
    sw.stack.units[n].on = on;
    if (on) tooShort(lab); else lab.stackDrill = { at: lab.now, what: 'unit ' + n };
    askAgain(lab);
    return { out: 'Unit ' + n + ' of ' + sw.name + ' is ' + (on ? 'on again. A real switch needs a few minutes to start.' : 'off. Turn it on with: unit on ' + n) };
  } },
  { words: 'newcable <port>', about: 'Replace the cable on a port, or on a stack port, with a new one', run: ({ lab, sw }, [port]) => {
    const own = stackCable(sw, port), hit = !own && damaged(lab, sw.name, port);
    if (!own && !lab.errors) return NO_ERRORS;
    if (!own && !sw.ports[port]) return { err: 'There is no port ' + port + ' on ' + sw.name + '.' };
    if (own) { own.cable.bad = false; askAgain(lab); return { out: 'A new stack cable goes from ' + port + ' to ' + own.far + '.' }; }
    const link = lab.links.find(l => [l.a, l.b].some(e => e[0] === sw.name && e[1] === port)), dev = lab.endpoints.find(e => e.sw === sw.name && e.port === port);
    if (!link && !dev) return { err: 'There is no cable in port ' + port + ' of ' + sw.name + '.' };
    if (hit) hit.bad = false;
    replugged(lab, sw.name, port);
    return { out: 'Port ' + port + ' of ' + sw.name + ' has a new cable, to ' + (dev ? dev.name : (link.a[0] === sw.name ? link.b : link.a).join(' port ')) + '.' };
  } },
  { words: 'submit <text>', about: 'Answer a goal that asks for one', run: ({ game }, [a]) => game.submit(a) },
  { words: 'check', about: 'In the lab: is everything repaired?', run: ({ game }) => game.check ? game.check() : { err: 'Only the lab has a check. In a mission, look at your goals.' } },
  { words: 'hint', about: 'Show the next hint', run: ({ game }) => game.hint() },
  { words: 'lesson', about: 'Watch the lesson again', run: ({ game }) => game.lesson() }
];
