// Commands that move between modes or change the switch.
import { expandPorts, MAX_POE } from '../state.js';
import { replugged } from '../traffic.js';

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
const unquote = t => t.replace(/^"|"$/g, '');
const ALL = ['user', 'priv', 'vlan', 'config', 'if'];
const UP = { user: 'user', priv: 'user', vlan: 'priv', config: 'priv', if: 'config' };

export const CONFIG = [
  { modes: ['user'], words: 'enable', about: 'Go to privileged mode, where you can make changes', run: mode('priv') },
  { modes: ['priv'], words: 'configure', about: 'Go to Config mode', run: mode('config') },
  { modes: ['priv'], words: 'vlan database', about: 'Go to VLAN mode', run: mode('vlan') },
  { modes: ALL, words: 'exit', about: 'Go back one mode', run: ctx => mode(UP[ctx.lab.console.mode])(ctx) },
  { modes: ['priv', 'vlan', 'config', 'if'], words: '^z', about: 'Ctrl-Z: back to privileged mode, or from there to user mode', run: ctx => mode(ctx.lab.console.mode === 'priv' ? 'user' : 'priv')(ctx) },
  { modes: ['vlan', 'config', 'if'], words: 'end', about: 'Same as Ctrl-Z. Not in the NETGEAR manual, so use exit or Ctrl-Z on a real switch', run: mode('priv') },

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

  { modes: ['config'], words: 'interface lag <number>', about: 'Work on a LAG: interface lag 1', run: needStp((ctx, [n]) => pick('lag ' + n)(ctx)) },
  { modes: ['config'], words: 'spanning-tree', about: 'Turn spanning tree on for the whole switch', run: needStp(({ sw }) => { sw.stp.on = true; }) },
  { modes: ['config'], words: 'no spanning-tree', about: 'Turn spanning tree off for the whole switch', run: needStp(({ sw }) => { sw.stp.on = false; }) },
  { modes: ['config'], words: 'spanning-tree mst priority <number> <number>', about: 'Bridge priority. The first number is always 0 here: spanning-tree mst priority 0 4096', run: needStp((ctx, [id, value]) => setPriority(ctx, id, value)) },
  { modes: ['config'], words: 'no spanning-tree mst priority <number>', about: 'Bridge priority back to 32768', run: needStp((ctx, [id]) => setPriority(ctx, id, 32768)) },
  { modes: ['config'], words: 'spanning-tree bpduguard', about: 'Turn off an edge port as soon as it hears another switch', run: needStp(({ sw }) => { sw.stp.guard = true; }) },
  { modes: ['config'], words: 'no spanning-tree bpduguard', about: 'Turn BPDU guard off', run: needStp(({ sw }) => { sw.stp.guard = false; }) },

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
  { modes: ['if'], words: 'shutdown', about: 'Turn the port off', run: eachPort(p => { p.admin = false; }) },
  { modes: ['if'], words: 'no shutdown', about: 'Turn the port on', run: eachPort((p, _, ctx, name) => { if (p.guarded) p.guarded = false; if (!p.admin) { p.admin = true; replugged(ctx.lab, ctx.sw.name, name); } }) }
];
