// Commands that move between modes or change the switch.
import { expandPorts, MAX_POE } from '../state.js';
import { newQueues, QUEUES } from '../audio.js';
import { replugged } from '../traffic.js';
import { PRIORITIES, fed } from '../reach.js';
import { configOf, restart, BOOT_TIME, NO_FILES } from '../control.js';
import { NO_ERRORS } from '../errors.js';
import { newFace, newPool, sameNet, isHost } from '../ip.js';

const mode = (m, ports = []) => ({ lab }) => { lab.console.mode = m; lab.console.ports = ports; return {}; };
const without = (a, x) => a.filter(y => y !== x);
const eachPort = fn => (ctx, args) => {
  for (const p of ctx.lab.console.ports) fn(ctx.sw.ports[p], args[0], ctx, p);
  return {};
};
const needVlan = fn => (ctx, args) => ctx.sw.vlans[args[0]] ? fn(ctx, args) : { err: 'VLAN ' + args[0] + ' does not exist on this switch.' };
const pick = text => (ctx) => {
  const ports = expandPorts(text), missing = ports.find(p => !ctx.sw.ports[p]);
  if (!ports.length || missing) return { err: 'There is no port ' + (missing || text) + ' on ' + ctx.sw.name + '.' };
  return mode('if', ports)(ctx);
};
const snoopVlan = (sw, id) => sw.igmp.vlans[id] = sw.igmp.vlans[id] ||
  { snooping: false, fastLeave: false, membership: 260, maxResponse: 120, mrouterExpiry: 0, reportSuppression: false, reportFlood: false, excludeMrouter: false, plus: false };

// PoE commands: only where the switch can give power.
const poePort = fn => (ctx, args) => {
  if (ctx.lab.console.ports.some(p => !ctx.sw.ports[p].poe)) return { err: 'In this mission, ' + ctx.sw.name + ' does not give power over its ports.' };
  const err = fn && args.length && (args[0] < 3000 || args[0] > MAX_POE) && 'The limit goes from 3000 to ' + MAX_POE + ' milliwatts.';
  if (err) return { err };
  for (const p of ctx.lab.console.ports) { fn(ctx.sw.ports[p].poe, args[0]); replugged(ctx.lab, ctx.sw.name, p); }
  return {};
};
// The PoE budget and the speed of a port: only where the mission has them.
export const NO_BUDGET = { err: 'This mission does not simulate the PoE budget of the switch.' };
// A device that gets power by this change starts, and asks for its video.
const share = ({ lab, sw }, change) => {
  const before = fed(lab, sw.name);
  change();
  for (const n of fed(lab, sw.name).filter(x => !before.includes(x))) replugged(lab, sw.name, lab.endpoints.find(e => e.name === n).port);
  return {};
};
const priority = value => ctx => {
  const { lab, sw } = ctx, { ports } = lab.console, bad = ports.find(p => !sw.ports[p].poe);
  if (!sw.power) return NO_BUDGET;
  if (bad) return { err: 'Port ' + bad + ' does not give power.' };
  return share(ctx, () => ports.forEach(p => { sw.ports[p].poe.priority = value; }));
};
const usage = (ctx, [percent]) => {
  if (!ctx.sw.power) return NO_BUDGET;
  if (percent < 1 || percent > 100) return { err: 'The threshold goes from 1 to 100 percent.' };
  return share(ctx, () => { ctx.sw.power.threshold = percent; });
};
const PORT_SPEEDS = { 100: 100, 1000: 1000, '10g': 10000 };
const setSpeed = value => ctx => {
  const { ports } = ctx.lab.console, slow = ports.find(p => value > ctx.sw.ports[p].speed);
  if (ctx.sw.ports[ports[0]].fixed === undefined) return { err: 'This mission does not simulate the speed setting of a port.' };
  if (slow) return { err: 'Port ' + slow + ' cannot do that. Its highest speed is ' + ctx.sw.ports[slow].speed + ' Mbps.' };
  for (const p of ports) ctx.sw.ports[p].fixed = value;
  return {};
};
// Spanning tree and LAG commands: only where the mission has them.
const needStp = fn => (ctx, args) => ctx.sw.stp ? fn(ctx, args) || {} : { err: 'This mission does not simulate spanning tree or LAGs.' };
const lagName = t => 'lag ' + String(t).replace(/^3\//, '');       // 3/1 is another name for lag 1
const members = fn => needStp((ctx, [t]) => {
  const name = lagName(t), { ports } = ctx.lab.console;
  if (!ctx.sw.ports[name]) return { err: 'There is no ' + name + ' on ' + ctx.sw.name + '. Here: lag 1, lag 2.' };
  if (ports.some(p => p.startsWith('lag'))) return { err: 'Use this on the ports that go into the LAG, not on the LAG itself.' };
  for (const p of ports) fn(ctx.sw.ports[p], name);
});
const onLag = fn => needStp(ctx => {
  const { ports } = ctx.lab.console;
  if (!ports.every(p => p.startsWith('lag'))) return { err: 'This belongs to a LAG. In Config mode, type interface lag 1.' };
  for (const p of ports) fn(ctx.sw.ports[p]);
});
const stpPort = fn => needStp(ctx => { for (const p of ctx.lab.console.ports) fn(ctx.sw.ports[p]); });
const setPriority = (ctx, id, value) => {
  if (id !== 0) return { err: 'This simulator has one spanning tree: number 0.' };
  if (value > 61440) return { err: 'The priority goes from 0 to 61440, in steps of 4096.' };
  ctx.sw.stp.priority = Math.floor(value / 4096) * 4096;
};
// Routing, DHCP and multicast routing: only on a switch that routes in this mission.
const needL3 = fn => (ctx, args) => ctx.sw.l3 ? fn(ctx, args) || {} : { err: 'In this mission, ' + ctx.sw.name + ' does not route between VLANs.' };
const faceOf = ({ l3 }, vlan) => l3.vlans[vlan] = l3.vlans[vlan] || newFace();
const l3Set = (key, value) => needL3(({ sw }) => { sw.l3[key] = value; });
const onFace = fn => needL3((ctx, args) => fn(ctx.sw.l3.vlans[ctx.lab.console.ports[0]], args, ctx));
const inPool = fn => needL3((ctx, args) => fn(ctx.sw.l3.dhcp.pools[ctx.lab.console.ports[0]], args));
const setAddress = (f, [ip, mask], ctx) => {
  if (!isHost(ip, mask)) return { err: ip + ' is the first or the last address of its network. A device cannot use it.' };
  const mine = ctx.lab.console.ports[0], other = Object.keys(ctx.sw.l3.vlans).find(v => v !== mine && ctx.sw.l3.vlans[v].ip && (sameNet(ctx.sw.l3.vlans[v].ip, ip, mask) || sameNet(ctx.sw.l3.vlans[v].ip, ip, ctx.sw.l3.vlans[v].mask)));
  if (other) return { err: 'VLAN ' + other + ' already uses this network. Each VLAN needs its own.' };
  Object.assign(f, { ip, mask });
};
const addHelper = (box, ip, sw) => {
  if (Object.values(sw.l3.vlans).some(f => f.ip === ip)) return { err: ip + ' belongs to this switch. Give the address of the DHCP server.' };
  if (!box.helpers.includes(ip)) box.helpers.push(ip);
};
const dropHelper = (box, ip) => { box.helpers = without(box.helpers, ip); };
const exclude = needL3(({ sw }, [low, high = low]) => { sw.l3.dhcp.excluded.push([low, high]); });
const include = needL3(({ sw }, [low, high = low]) => { sw.l3.dhcp.excluded = sw.l3.dhcp.excluded.filter(([a, b]) => a !== low || b !== high); });
// PTP: only where the mission has clocks.
export const NO_PTP = { err: 'This mission does not simulate PTP.' };
const needPtp = fn => ctx => ctx.sw.ptp ? fn(ctx) || {} : NO_PTP;
const ptpAll = on => needPtp(({ sw }) => {
  if (on && sw.avb && sw.avb.as) return { err: 'The transparent clock and AVB cannot work together. Turn 802.1AS off first: no dot1as' };
  sw.ptp.on = on;
});
const ptpPort = on => needPtp(ctx => { for (const p of ctx.lab.console.ports) ctx.sw.ports[p].ptp = on; });
// QoS and energy saving: only where the mission has them.
export const NO_QOS = { err: 'This mission does not simulate QoS or energy saving.' };
const needQos = fn => (ctx, args) => ctx.sw.qos ? fn(ctx, args) || {} : NO_QOS;
// In Config mode, a setting goes to every port. In Interface mode, only to the ports you are on.
const qosPorts = ctx => ctx.lab.console.mode === 'config' ? [ctx.sw.qos, ...Object.values(ctx.sw.ports)] : ctx.lab.console.ports.map(p => ctx.sw.ports[p]);
const trustMark = value => needQos(ctx => { for (const p of qosPorts(ctx)) p.trust = value; });
const strict = on => needQos((ctx, list) => {
  if (list.some(q => q >= QUEUES)) return { err: 'The queues go from 0 to ' + (QUEUES - 1) + '.' };
  for (const p of qosPorts(ctx)) p.strict = on ? [...new Set([...p.strict, ...list])].sort() : p.strict.filter(q => !list.includes(q));
});
const queueFor = needQos(({ sw }, [dscp, queue]) => {
  if (queue >= QUEUES) return { err: 'The queues go from 0 to ' + (QUEUES - 1) + '.' };
  sw.qos.queues[dscp] = queue;
});
const DANTE_QUEUES = { 46: 5, 48: 5, 56: 6 };
const danteVlan = on => needQos(needVlan(({ sw }, [id]) => {
  for (const p of Object.values(sw.ports).filter(x => x.member.includes(id))) Object.assign(p, on ? { trust: 'ip-dscp', strict: [...new Set([...p.strict, 5, 6])].sort() } : { trust: 'dot1p', strict: [] });
}));
const saving = on => needQos(ctx => { for (const p of ctx.lab.console.ports) ctx.sw.ports[p].eee = on; });
// AVB: only where the mission has it.
export const NO_AVB = { err: 'This mission does not simulate AVB.' };
const needAvb = fn => ctx => ctx.sw.avb ? fn(ctx) || {} : NO_AVB;
const gptp = on => needAvb(({ sw }) => {
  if (on && sw.ptp && sw.ptp.on) return { err: 'AVB and the PTP transparent clock cannot work together. Turn the transparent clock off first: no ptp clock e2e-transparent' };
  sw.avb.as = on;
});
const msrpAll = on => needAvb(({ sw }) => { sw.avb.msrp = on; });
const msrpPort = on => needAvb(ctx => { for (const p of ctx.lab.console.ports) ctx.sw.ports[p].msrp = on; });
// Configuration files, syslog and SNMP: only where the mission has them.
const needFiles = fn => (ctx, args) => ctx.sw.files ? fn(ctx, args) || {} : NO_FILES;
const saveAll = needFiles(({ sw }) => { sw.files.startup = configOf(sw); return { out: 'Configuration Saved!' }; });
const copyFile = (from, to) => needFiles(({ sw }) => {
  if (!sw.files[from].ports) return { err: 'There is no ' + from + '-config on ' + sw.name + ' yet.' };
  sw.files[to] = structuredClone(sw.files[from]);
  return { out: 'Copied ' + from + '-config to ' + to + '-config.' };
});
const logHost = needFiles(({ sw }, [ip, port = 514, sev = 2]) => {
  const old = sw.mon.hosts.find(h => h.ip === ip);
  if (!old && sw.mon.hosts.length === 8) return { err: 'A switch can have eight logging hosts.' };
  if (old) Object.assign(old, { port, sev }); else sw.mon.hosts.push({ ip, port, sev });
});
const community = access => needFiles(({ sw }, [name]) => {
  const n = unquote(name).slice(0, 30);
  sw.mon.communities = [...sw.mon.communities.filter(c => c.name !== n), { name: n, access }];
});
const unquote = t => t.replace(/^"|"$/g, '');
const ALL = ['user', 'priv', 'vlan', 'config', 'if', 'ifvlan', 'pool'];
const UP = { user: 'user', priv: 'user', vlan: 'priv', config: 'priv', if: 'config', ifvlan: 'config', pool: 'config' };

export const CONFIG = [
  { modes: ['user'], words: 'enable', about: 'Go to privileged mode, where you can make changes', run: mode('priv') },
  { modes: ['priv'], words: 'configure', about: 'Go to Config mode', run: mode('config') },
  { modes: ['priv'], words: 'write memory', about: 'Save the running configuration, so that it is still there after a restart', run: saveAll },
  { modes: ['priv'], words: 'write memory confirm', about: 'The same, without the question that a real switch asks first', run: saveAll },
  { modes: ['priv'], words: 'copy system:running-config nvram:startup-config', about: 'The long form of write memory', run: saveAll },
  { modes: ['priv'], words: 'copy nvram:startup-config nvram:backup-config', about: 'Keep a copy of the saved configuration on the switch', run: copyFile('startup', 'backup') },
  { modes: ['priv'], words: 'copy nvram:backup-config nvram:startup-config', about: 'Bring that copy back. It counts after a reload', run: copyFile('backup', 'startup') },
  { modes: ['priv'], words: 'reload', about: 'Restart the switch. Everything stops for a moment, and what is not saved is lost', run: needFiles(({ lab, sw }) => { restart(lab, sw); return { out: sw.name + ' restarts. A real switch asks first if you are sure.', wait: BOOT_TIME }; }) },
  { modes: ['priv'], words: 'clear counters <port>', about: 'Set the counters of one port to zero, to see what is new', run: ({ lab, sw }, [p]) => {
    if (!lab.errors) return NO_ERRORS;
    if (!sw.ports[p]) return { err: 'There is no port ' + p + ' on ' + sw.name + '.' };
    lab.errors[sw.name + '|' + p] = { n: 0, since: lab.now };
    return {};
  } },
  { modes: ['priv'], words: 'clear counters all', about: 'The same, for all ports of this switch', run: ({ lab, sw }) => {
    if (!lab.errors) return NO_ERRORS;
    for (const p of Object.keys(sw.ports)) if (!p.startsWith('lag')) lab.errors[sw.name + '|' + p] = { n: 0, since: lab.now };
    return {};
  } },
  { modes: ['priv'], words: 'vlan database', about: 'Go to VLAN mode', run: mode('vlan') },
  { modes: ALL, words: 'exit', about: 'Go back one mode', run: ctx => mode(UP[ctx.lab.console.mode])(ctx) },
  { modes: ALL.slice(1), words: '^z', about: 'Ctrl-Z: back to privileged mode, or from there to user mode', run: ctx => mode(ctx.lab.console.mode === 'priv' ? 'user' : 'priv')(ctx) },
  { modes: ALL.slice(2), words: 'end', about: 'Same as Ctrl-Z. Not in the NETGEAR manual, so use exit or Ctrl-Z on a real switch', run: mode('priv') },

  { modes: ['vlan', 'config'], words: 'vlan <vlan>', about: 'Create a VLAN', run: ({ sw }, [id]) => { sw.vlans[id] = sw.vlans[id] || { name: 'VLAN' + id }; return {}; } },
  { modes: ['vlan'], words: 'vlan name <vlan> <name>', about: 'Give a VLAN a name. Put quotes around a name with spaces', run: needVlan(({ sw }, [id, name]) => { sw.vlans[id].name = unquote(name).slice(0, 32); return {}; }) },
  { modes: ['vlan'], words: 'set igmp <vlan>', about: 'Turn IGMP snooping on for a VLAN', run: needVlan(({ sw }, [id]) => { snoopVlan(sw, id).snooping = true; return {}; }) },
  { modes: ['vlan'], words: 'no set igmp <vlan>', about: 'Turn IGMP snooping off for a VLAN', run: needVlan(({ sw }, [id]) => { snoopVlan(sw, id).snooping = false; return {}; }) },
  { modes: ['vlan'], words: 'set igmp fast-leave <vlan>', about: 'Stop a stream at once when a display leaves, on every port of a VLAN', run: needVlan(({ sw }, [id]) => { snoopVlan(sw, id).fastLeave = true; return {}; }) },
  { modes: ['vlan'], words: 'no set igmp fast-leave <vlan>', about: 'Turn fast leave off for a VLAN', run: needVlan(({ sw }, [id]) => { snoopVlan(sw, id).fastLeave = false; return {}; }) },
  { modes: ['vlan'], words: 'set igmp querier <vlan>', about: 'Let the querier ask on this VLAN', run: needVlan(({ sw }, [id]) => { const q = sw.igmp.querier; if (!q.vlans.includes(id)) q.vlans.push(id); return {}; }) },
  { modes: ['vlan'], words: 'no set igmp querier <vlan>', about: 'Stop the querier on this VLAN', run: needVlan(({ sw }, [id]) => { sw.igmp.querier.vlans = without(sw.igmp.querier.vlans, id); return {}; }) },

  { modes: ['config'], words: 'set igmp', about: 'Turn IGMP snooping on for the whole switch', run: ({ sw }) => { sw.igmp.global = true; return {}; } },
  { modes: ['config'], words: 'no set igmp', about: 'Turn IGMP snooping off for the whole switch', run: ({ sw }) => { sw.igmp.global = false; return {}; } },
  { modes: ['config'], words: 'set igmp querier', about: 'Turn the querier on for the whole switch', run: ({ sw }) => { sw.igmp.querier.global = true; return {}; } },
  { modes: ['config'], words: 'no set igmp querier', about: 'Turn the querier off for the whole switch', run: ({ sw }) => { sw.igmp.querier.global = false; return {}; } },
  { modes: ['config'], words: 'set igmp querier address <ip>', about: 'The address the querier asks from', run: ({ sw }, [ip]) => { sw.igmp.querier.address = ip; return {}; } },
  { modes: ['config'], words: 'interface <range>', about: 'Work on one port, or several: interface 0/1-0/4', run: (ctx, [r]) => pick(r)(ctx) },

  { modes: ['vlan'], words: 'vlan routing <vlan>', about: 'Give a VLAN a routing interface, so it can have an IP address', run: needL3(needVlan(({ sw }, [id]) => { faceOf(sw, id).on = true; return {}; })) },
  { modes: ['vlan'], words: 'no vlan routing <vlan>', about: 'Take the routing interface of a VLAN away', run: needL3(needVlan(({ sw }, [id]) => { sw.l3.vlans[id] = newFace(); return {}; })) },
  { modes: ['config'], words: 'interface vlan <vlan>', about: 'Work on the routing interface of a VLAN', run: needL3(needVlan((ctx, [id]) => { faceOf(ctx.sw, id); return mode('ifvlan', [String(id)])(ctx); })) },
  { modes: ['config'], words: 'ip routing', about: 'Let the switch route between its networks', run: l3Set('routing', true) },
  { modes: ['config'], words: 'no ip routing', about: 'Stop routing', run: l3Set('routing', false) },
  { modes: ['config'], words: 'service dhcp', about: 'Turn the DHCP server of the switch on', run: needL3(({ sw }) => { sw.l3.dhcp.on = true; }) },
  { modes: ['config'], words: 'no service dhcp', about: 'Turn the DHCP server of the switch off', run: needL3(({ sw }) => { sw.l3.dhcp.on = false; }) },
  { modes: ['config'], words: 'ip dhcp pool <name>', about: 'Create a DHCP pool, or work on it', run: needL3((ctx, [name]) => { const n = unquote(name).slice(0, 31), { pools } = ctx.sw.l3.dhcp; if (!Object.hasOwn(pools, n)) pools[n] = newPool(); return mode('pool', [n])(ctx); }) },
  { modes: ['config'], words: 'ip dhcp excluded-address <ip>', about: 'Never give this address to a device', run: exclude },
  { modes: ['config'], words: 'ip dhcp excluded-address <ip> <ip>', about: 'Never give the addresses from the first to the last one', run: exclude },
  { modes: ['config'], words: 'no ip dhcp excluded-address <ip>', about: 'Allow this address again', run: include },
  { modes: ['config'], words: 'no ip dhcp excluded-address <ip> <ip>', about: 'Allow these addresses again', run: include },
  { modes: ['config'], words: 'ip helper enable', about: 'Let the switch pass DHCP questions on to a server in another VLAN', run: l3Set('helper', true) },
  { modes: ['config'], words: 'no ip helper enable', about: 'Stop passing them on', run: l3Set('helper', false) },
  { modes: ['config'], words: 'ip helper-address <ip> dhcp', about: 'The DHCP server, for all VLANs', run: needL3(({ sw }, [ip]) => addHelper(sw.l3, ip, sw)) },
  { modes: ['config'], words: 'no ip helper-address <ip> dhcp', about: 'Forget this server', run: needL3(({ sw }, [ip]) => dropHelper(sw.l3, ip)) },
  { modes: ['config'], words: 'ip multicast', about: 'Let the switch forward multicast between VLANs', run: l3Set('mcast', true) },
  { modes: ['config'], words: 'no ip multicast', about: 'Keep multicast inside its VLAN', run: l3Set('mcast', false) },
  { modes: ['config'], words: 'ip pim dense', about: 'Use PIM dense mode for the whole switch', run: l3Set('pim', 'dense') },
  { modes: ['config'], words: 'no ip pim dense', about: 'Turn PIM dense mode off', run: l3Set('pim', 'none') },
  { modes: ['config'], words: 'ip pim sparse', about: 'PIM sparse mode. It also needs a rendezvous point, which this simulator does not have', run: () => ({ err: 'Sparse mode also needs a rendezvous point, and this simulator does not have one. Use ip pim dense here.' }) },
  { modes: ['config'], words: 'ip igmp', about: 'Turn IGMP on for the router part of the switch', run: l3Set('igmp', true) },
  { modes: ['config'], words: 'no ip igmp', about: 'Turn it off', run: l3Set('igmp', false) },

  { modes: ['ifvlan'], words: 'routing', about: 'Turn routing on for this VLAN', run: onFace(f => { f.on = true; }) },
  { modes: ['ifvlan'], words: 'no routing', about: 'Turn routing off for this VLAN', run: onFace(f => { f.on = false; }) },
  { modes: ['ifvlan'], words: 'ip address <ip> <mask>', about: 'The address of the switch in this VLAN. It is the gateway for the devices', run: onFace(setAddress) },
  { modes: ['ifvlan'], words: 'no ip address', about: 'Remove the address', run: onFace(f => { Object.assign(f, { ip: '', mask: '' }); }) },
  { modes: ['ifvlan'], words: 'ip helper-address <ip> dhcp', about: 'The DHCP server for this VLAN', run: onFace((f, [ip], { sw }) => addHelper(f, ip, sw)) },
  { modes: ['ifvlan'], words: 'no ip helper-address <ip> dhcp', about: 'Forget this server', run: onFace((f, [ip]) => dropHelper(f, ip)) },
  { modes: ['ifvlan'], words: 'ip pim', about: 'Route multicast into and out of this VLAN', run: onFace(f => { f.pim = true; }) },
  { modes: ['ifvlan'], words: 'no ip pim', about: 'Do not route multicast here', run: onFace(f => { f.pim = false; }) },
  { modes: ['ifvlan'], words: 'ip igmp', about: 'Ask the displays in this VLAN what they want', run: onFace(f => { f.igmp = true; }) },
  { modes: ['ifvlan'], words: 'no ip igmp', about: 'Do not ask here', run: onFace(f => { f.igmp = false; }) },

  { modes: ['pool'], words: 'network <ip> <mask>', about: 'The network of the pool: network 10.30.0.0 255.255.255.0', run: inPool((p, [ip, mask]) => { Object.assign(p, { network: ip, mask }); }) },
  { modes: ['pool'], words: 'default-router <ip>', about: 'The gateway that the devices get', run: inPool((p, [ip]) => { p.router = ip; }) },
  { modes: ['pool'], words: 'no default-router', about: 'Give no gateway', run: inPool(p => { p.router = ''; }) },
  { modes: ['pool'], words: 'dns-server <ip>', about: 'The DNS server that the devices get', run: inPool((p, [ip]) => { p.dns = ip; }) },
  { modes: ['pool'], words: 'lease <number>', about: 'How many days a device may keep an address', run: inPool((p, [d]) => d <= 59 ? void (p.days = d) : { err: 'The lease goes from 0 to 59 days.' }) },

  { modes: ['config'], words: 'interface lag <number>', about: 'Work on a LAG: interface lag 1', run: needStp((ctx, [n]) => pick('lag ' + n)(ctx)) },
  { modes: ['config'], words: 'spanning-tree', about: 'Turn spanning tree on for the whole switch', run: needStp(({ sw }) => { sw.stp.on = true; }) },
  { modes: ['config'], words: 'no spanning-tree', about: 'Turn spanning tree off for the whole switch', run: needStp(({ sw }) => { sw.stp.on = false; }) },
  { modes: ['config'], words: 'spanning-tree mst priority <number> <number>', about: 'Bridge priority. The first number is always 0 here: spanning-tree mst priority 0 4096', run: needStp((ctx, [id, value]) => setPriority(ctx, id, value)) },
  { modes: ['config'], words: 'no spanning-tree mst priority <number>', about: 'Bridge priority back to 32768', run: needStp((ctx, [id]) => setPriority(ctx, id, 32768)) },
  { modes: ['config'], words: 'spanning-tree bpduguard', about: 'Turn off an edge port as soon as it hears another switch', run: needStp(({ sw }) => { sw.stp.guard = true; }) },
  { modes: ['config'], words: 'no spanning-tree bpduguard', about: 'Turn BPDU guard off', run: needStp(({ sw }) => { sw.stp.guard = false; }) },

  { modes: ['config'], words: 'ptp clock e2e-transparent', about: 'Let the switch measure how long it keeps each PTP message, and write that into the message', run: ptpAll(true) },
  { modes: ['config'], words: 'no ptp clock e2e-transparent', about: 'Turn the transparent clock off for the whole switch', run: ptpAll(false) },
  { modes: ['if'], words: 'ptp clock e2e-transparent', about: 'Use the transparent clock on this port', run: ptpPort(true) },
  { modes: ['if'], words: 'no ptp clock e2e-transparent', about: 'Do not use it on this port', run: ptpPort(false) },

  { modes: ['config'], words: 'dante', about: 'Prepare the switch for Dante: queues for its DSCP marks, and a query every 30 seconds', run: needQos(({ sw }) => { Object.assign(sw.qos.queues, DANTE_QUEUES); sw.igmp.querier.interval = 30; }) },
  { modes: ['config'], words: 'no dante', about: 'The DSCP queues and the query interval back to their defaults', run: needQos(({ sw }) => { sw.qos.queues = newQueues(); sw.igmp.querier.interval = 60; }) },
  { modes: ['config'], words: 'dante vlan <vlan>', about: 'On all ports of this VLAN: trust DSCP, and serve queues 5 and 6 first', run: danteVlan(true) },
  { modes: ['config'], words: 'no dante vlan <vlan>', about: 'On all ports of this VLAN: trust and queues back to their defaults', run: danteVlan(false) },
  { modes: ['config'], words: 'classofservice ip-dscp-mapping <dscp> <number>', about: 'The queue for a DSCP value: classofservice ip-dscp-mapping 46 5', run: queueFor },
  { modes: ['config'], words: 'no classofservice ip-dscp-mapping', about: 'All DSCP values back to their default queues', run: needQos(({ sw }) => { sw.qos.queues = newQueues(); }) },
  { modes: ['config', 'if'], words: 'classofservice trust ip-dscp', about: 'Believe the DSCP mark of incoming packets', run: trustMark('ip-dscp') },
  { modes: ['config', 'if'], words: 'classofservice trust dot1p', about: 'Believe the CoS value in the VLAN tag (the default)', run: trustMark('dot1p') },
  { modes: ['config', 'if'], words: 'classofservice trust untrusted', about: 'Believe no mark at all', run: trustMark('untrusted') },
  { modes: ['config', 'if'], words: 'no classofservice trust', about: 'Trust back to the default, dot1p', run: trustMark('dot1p') },
  ...['<number>', '<number> <number>', '<number> <number> <number>'].flatMap(q => [
    { modes: ['config', 'if'], words: 'cos-queue strict ' + q, about: 'Always serve these queues first: cos-queue strict 5 6', run: strict(true) },
    { modes: ['config', 'if'], words: 'no cos-queue strict ' + q, about: 'These queues share the port with the others again', run: strict(false) }]),
  { modes: ['if'], words: 'green-mode eee', about: 'Let the port save energy when little is sent (Energy Efficient Ethernet)', run: saving(true) },
  { modes: ['if'], words: 'no green-mode eee', about: 'Keep the port awake all the time', run: saving(false) },
  { modes: ['config'], words: 'logging syslog', about: 'Send log messages to the logging hosts', run: needFiles(({ sw }) => { sw.mon.syslog = true; }) },
  { modes: ['config'], words: 'no logging syslog', about: 'Stop sending them', run: needFiles(({ sw }) => { sw.mon.syslog = false; }) },
  { modes: ['config'], words: 'logging host <ip> ipv4', about: 'A syslog server. It gets severity 0 to 2, on port 514', run: logHost },
  { modes: ['config'], words: 'logging host <ip> ipv4 <number>', about: 'The same, with the port of the server', run: logHost },
  { modes: ['config'], words: 'logging host <ip> ipv4 <number> <sev>', about: 'The same, with the least important severity to send: logging host 10.10.0.50 ipv4 514 5', run: logHost },
  { modes: ['config'], words: 'logging host remove <number>', about: 'Forget a server. The number is the index in show logging hosts', run: needFiles(({ sw }, [n]) => sw.mon.hosts[n - 1] ? void sw.mon.hosts.splice(n - 1, 1) : { err: 'There is no logging host ' + n + '.' }) },
  { modes: ['config'], words: 'snmp-server community <name>', about: 'A password word for SNMP. Without more words, it may only read', run: community('ro') },
  ...[['ro', 'read'], ['rw', 'read and change']].map(([a, may]) => ({ modes: ['config'], words: 'snmp-server community <name> ' + a, about: 'An SNMP community that may ' + may, run: community(a) })),
  { modes: ['config'], words: 'no snmp-server community <name>', about: 'Remove an SNMP community', run: needFiles(({ sw }, [name]) => {
    const n = unquote(name), { mon } = sw;
    if (!mon.communities.some(c => c.name === n)) return { err: 'There is no community ' + n + ' on ' + sw.name + '.' };
    mon.communities = mon.communities.filter(c => c.name !== n);
  }) },
  { modes: ['config'], words: 'snmp-server host <ip> traps version 2 <name>', about: 'Send SNMP traps to this program, with this community', run: needFiles(({ sw }, [ip, name]) => { sw.mon.traps = [...sw.mon.traps.filter(t => t.ip !== ip), { ip, name: unquote(name).slice(0, 20) }]; }) },
  { modes: ['config'], words: 'no snmp-server host <ip> traps version 2', about: 'Stop sending traps to it', run: needFiles(({ sw }, [ip]) => { sw.mon.traps = sw.mon.traps.filter(t => t.ip !== ip); }) },
  { modes: ['config'], words: 'dot1as', about: 'AVB: turn 802.1AS on, the clock of AVB', run: gptp(true) },
  { modes: ['config'], words: 'no dot1as', about: 'Turn 802.1AS off', run: gptp(false) },
  { modes: ['config'], words: 'msrp', about: 'AVB: let the switch reserve bandwidth for streams', run: msrpAll(true) },
  { modes: ['config'], words: 'no msrp', about: 'Turn reservations off for the whole switch', run: msrpAll(false) },
  { modes: ['if'], words: 'msrp', about: 'AVB: allow reservations on this port', run: msrpPort(true) },
  { modes: ['if'], words: 'no msrp', about: 'No reservations on this port', run: msrpPort(false) },

  { modes: ['if'], words: 'spanning-tree edgeport', about: 'This port leads to a device, never to a switch', run: stpPort(p => { p.edge = true; }) },
  { modes: ['if'], words: 'no spanning-tree edgeport', about: 'This port may lead to a switch', run: stpPort(p => { p.edge = false; }) },
  { modes: ['if'], words: 'addport lag <number>', about: 'Put the port in a LAG: addport lag 1', run: members((p, name) => { p.lag = name; }) },
  { modes: ['if'], words: 'addport <port>', about: 'The same, with the other name of the LAG: 3/1 is lag 1', run: members((p, name) => { p.lag = name; }) },
  { modes: ['if'], words: 'deleteport lag <number>', about: 'Take the port out of a LAG', run: members((p, name) => { if (p.lag === name) p.lag = null; }) },
  { modes: ['if'], words: 'deleteport <port>', about: 'The same, with the other name of the LAG', run: members((p, name) => { if (p.lag === name) p.lag = null; }) },
  { modes: ['if'], words: 'port-channel static', about: 'The LAG works without LACP. Both ends must be static', run: onLag(p => { p.static = true; }) },
  { modes: ['if'], words: 'no port-channel static', about: 'The LAG uses LACP. Both ends must use it', run: onLag(p => { p.static = false; }) },

  { modes: ['if'], words: 'vlan participation include <vlan>', about: 'Make the port a member of a VLAN', run: needVlan(eachPort((p, id) => { if (!p.member.includes(id)) p.member.push(id); })) },
  { modes: ['if'], words: 'vlan participation exclude <vlan>', about: 'Take the port out of a VLAN', run: needVlan(eachPort((p, id) => { p.member = without(p.member, id); p.tagged = without(p.tagged, id); })) },
  { modes: ['if'], words: 'set igmp fast-leave', about: 'Stop a stream at once when a display on this port leaves', run: eachPort(p => { p.fastLeave = true; }) },
  { modes: ['if'], words: 'no set igmp fast-leave', about: 'Turn fast leave off for the port', run: eachPort(p => { p.fastLeave = false; }) },
  { modes: ['if'], words: 'no vlan pvid', about: 'Put untagged frames back in VLAN 1', run: eachPort(p => { p.pvid = 1; }) },
  { modes: ['if'], words: 'no vlan tagging <vlan>', about: 'Send this VLAN without a tag', run: needVlan(eachPort((p, id) => { p.tagged = without(p.tagged, id); })) },
  { modes: ['if'], words: 'vlan pvid <vlan>', about: 'The VLAN for untagged frames coming in', run: needVlan(eachPort((p, id) => { p.pvid = id; })) },
  { modes: ['if'], words: 'vlan tagging <vlan>', about: 'Send this VLAN with a tag', run: needVlan(eachPort((p, id) => { if (!p.tagged.includes(id)) p.tagged.push(id); })) },
  { modes: ['if'], words: 'description <name>', about: 'Label the port, for example: description Projector. Put quotes around spaces', run: eachPort((p, text) => { p.desc = unquote(text).slice(0, 64); }) },
  { modes: ['if'], words: 'poe', about: 'Let the port give power', run: poePort(p => { p.on = true; }) },
  { modes: ['if'], words: 'no poe', about: 'Stop the port from giving power', run: poePort(p => { p.on = false; }) },
  { modes: ['if'], words: 'poe reset', about: 'Start the power of the port again', run: poePort(() => {}) },
  { modes: ['if'], words: 'poe power limit user-defined <mw>', about: 'The most power the port may give, in milliwatts: 15000 is 15 watts', run: poePort((p, mw) => { p.limitType = 'user'; p.limit = mw; }) },
  { modes: ['if'], words: 'poe power limit class-based', about: 'Let the class of the device decide the limit (the default)', run: poePort(p => { p.limitType = 'class'; p.limit = MAX_POE; }) },
  { modes: ['if'], words: 'no poe power limit', about: 'Back to the default limit', run: poePort(p => { p.limitType = 'class'; p.limit = MAX_POE; }) },
  ...PRIORITIES.map(p => ({ modes: ['if'], words: 'poe priority ' + p, about: 'Who gets power when there is not enough for all: crit comes first, then high, medium and low', run: priority(p) })),
  { modes: ['if'], words: 'no poe priority', about: 'Priority back to low, the default', run: priority('low') },
  { modes: ['config'], words: 'poe usagethreshold <number>', about: 'How much of the PoE budget may be in use before the next device gets no power, in percent', run: usage },
  { modes: ['config'], words: 'no poe usagethreshold', about: 'Threshold back to 90 percent', run: ctx => usage(ctx, [90]) },
  { modes: ['if'], words: 'speed auto', about: 'Agree on the best speed with the other end (the default)', run: setSpeed(0) },
  ...Object.keys(PORT_SPEEDS).map(s => ({ modes: ['if'], words: 'speed ' + s + ' full-duplex', about: 'Set the speed of the port by hand, without auto-negotiation', run: setSpeed(PORT_SPEEDS[s]) })),
  { modes: ['if'], words: 'shutdown', about: 'Turn the port off', run: eachPort(p => { p.admin = false; }) },
  { modes: ['if'], words: 'no shutdown', about: 'Turn the port on', run: eachPort((p, _, ctx, name) => { if (p.guarded) p.guarded = false; if (!p.admin) { p.admin = true; replugged(ctx.lab, ctx.sw.name, name); } }) }
];
