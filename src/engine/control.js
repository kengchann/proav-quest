// Configuration files, network profiles and monitoring: what somebody in the control room works with.
const copyOf = x => JSON.parse(JSON.stringify(x));
export const BOOT_TIME = 90;                        // seconds a restart takes in this game

// ---- the running configuration, and the files on the switch
const NOT_CONFIG = ['name', 'model', 'version', 'mac', 'files', 'log', 'back', 'stack'];
export const configOf = sw => copyOf(Object.fromEntries(Object.entries(sw).filter(([k]) => !NOT_CONFIG.includes(k))));
export const newMonitor = () => ({ syslog: false, hosts: [], communities: [], traps: [] });

const quoted = t => '"' + t + '"';
const vlanIds = c => Object.keys(c.vlans).filter(v => v !== '1');
// The settings of a switch as commands, in blocks: [[title, lines]]. Only what differs from the default, like on a real switch.
export function configBlocks(c) {
  const q = c.igmp.querier, m = c.mon || newMonitor(), ids = vlanIds(c), snoop = Object.entries(c.igmp.vlans);
  const vlan = [...(ids.length ? ['vlan ' + ids.join(',')] : []), ...ids.filter(v => c.vlans[v].name !== 'VLAN' + v).map(v => 'vlan name ' + v + ' ' + quoted(c.vlans[v].name)),
    ...snoop.filter(([, s]) => s.snooping).map(([v]) => 'set igmp ' + v), ...snoop.filter(([, s]) => s.fastLeave).map(([v]) => 'set igmp fast-leave ' + v), ...[...q.vlans].sort((a, b) => a - b).map(v => 'set igmp querier ' + v)];
  const all = [...(c.igmp.global ? ['set igmp'] : []), ...(q.global ? ['set igmp querier'] : []), ...(q.address && q.address !== '0.0.0.0' ? ['set igmp querier address ' + q.address] : []),
    ...(m.syslog ? ['logging syslog'] : []), ...m.hosts.map(h => 'logging host ' + h.ip + ' ipv4 ' + h.port + ' ' + h.sev),
    ...m.communities.map(x => 'snmp-server community ' + quoted(x.name) + ' ' + x.access), ...m.traps.map(t => 'snmp-server host ' + t.ip + ' traps version 2 ' + quoted(t.name))];
  if (c.stp) all.push(...(c.stp.on ? [] : ['no spanning-tree']), ...(c.stp.priority !== 32768 ? ['spanning-tree mst priority 0 ' + c.stp.priority] : []), ...(c.stp.guard ? ['spanning-tree bpduguard'] : []));
  return [['vlan database', vlan], ['configure', all], ...Object.entries(c.ports).map(([p, x]) => ['interface ' + p, portLines(x)])].filter(([, lines]) => lines.length);
}
const portLines = x => [...(x.admin ? [] : ['shutdown']), ...(x.desc ? ['description ' + quoted(x.desc)] : []), ...(x.pvid !== 1 ? ['vlan pvid ' + x.pvid] : []),
  ...(x.member.includes(1) ? [] : ['vlan participation exclude 1']), ...x.member.filter(v => v !== 1).sort((a, b) => a - b).map(v => 'vlan participation include ' + v),
  ...[...x.tagged].sort((a, b) => a - b).map(v => 'vlan tagging ' + v), ...(x.fastLeave ? ['set igmp fast-leave'] : []),
  ...(x.poe && !x.poe.on ? ['no poe'] : []), ...(x.eee ? ['green-mode eee'] : []), ...(x.trust === 'ip-dscp' ? ['classofservice trust ip-dscp'] : []), ...(x.strict?.length ? ['cos-queue strict ' + x.strict.join(' ')] : []),
  ...(x.lag ? ['addport ' + x.lag] : []), ...(x.edge ? ['spanning-tree edgeport'] : []), ...(x.static ? ['port-channel static'] : [])];
export function configText(c, model) {
  const [first, ...rest] = configBlocks(c), out = ['!Current Configuration:', '!', '!System Description ' + quoted(model + ' simulated switch'), '!'];
  const vlanFirst = first && first[0] === 'vlan database', inside = vlanFirst ? rest : [first, ...rest].filter(Boolean);
  if (vlanFirst) out.push('vlan database', ...first[1], 'exit');
  out.push('configure');
  for (const [title, lines] of inside) out.push(...(title === 'configure' ? lines : [title, ...lines, 'exit']));
  return [...out, 'exit'].join('\n');
}
const flat = c => configBlocks(c).flatMap(([title, lines]) => lines.map(l => title + ': ' + l));
export const sameConfig = (a, b) => flat(a).join('\n') === flat(b).join('\n');
// What stands in only one of two configurations.
export function configDiff(running, saved) {
  const a = flat(running), b = flat(saved);
  return { unsaved: a.filter(l => !b.includes(l)), missing: b.filter(l => !a.includes(l)) };
}
export const unsaved = sw => !!sw.files && !sameConfig(configOf(sw), sw.files.startup);
export const booting = (lab, sw) => lab.switches[sw].back > lab.now;
// A restart: the switch forgets the running configuration and its log, and reads the startup configuration.
export function restart(lab, sw) {
  Object.assign(sw, copyOf(sw.files.startup));
  sw.files.boots++;
  sw.back = lab.now + BOOT_TIME;
  sw.log = [{ at: sw.back, sev: 5, text: 'The switch has started.' }];
  lab.memberships = lab.memberships.filter(m => m.sw !== sw.name);
  lab.console = { sw: sw.name, mode: 'user', ports: [] };
}

// ---- monitoring
export const SEVERITIES = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'];
export const NO_FILES = { err: 'This mission does not simulate configuration files and monitoring.' };

// ---- network profiles: a name for a set of port settings
export function applyProfile(sw, p, ports) {
  sw.vlans[p.vlan] = sw.vlans[p.vlan] || { name: p.name };
  if (p.video) {
    sw.igmp.global = true;
    sw.igmp.vlans[p.vlan] = { ...sw.igmp.vlans[p.vlan], ...p.video, snooping: true, fastLeave: true };
    sw.igmp.querier.global = true;
    if (!sw.igmp.querier.vlans.includes(p.vlan)) sw.igmp.querier.vlans.push(p.vlan);
  }
  for (const n of ports) Object.assign(sw.ports[n], { admin: true, pvid: p.vlan, member: [p.vlan], tagged: [] });
}
// The profile whose settings a port has. Two people can reach the same settings in two ways, so only the settings count.
export function profileOf(lab, sw, port) {
  const s = lab.switches[sw], x = s.ports[port];
  return (lab.profiles || []).find(p => s.vlans[p.vlan] && x.pvid === p.vlan && x.member.length === 1 && x.member[0] === p.vlan && !x.tagged.length &&
    (!p.video || (s.igmp.global && !!s.igmp.vlans[p.vlan]?.snooping))) || null;
}
