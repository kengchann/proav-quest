// Commands that move between modes or change the switch.
import { expandPorts } from '../state.js';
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

  { modes: ['if'], words: 'vlan participation include <vlan>', about: 'Make the port a member of a VLAN', run: needVlan(eachPort((p, id) => { if (!p.member.includes(id)) p.member.push(id); })) },
  { modes: ['if'], words: 'vlan participation exclude <vlan>', about: 'Take the port out of a VLAN', run: needVlan(eachPort((p, id) => { p.member = without(p.member, id); p.tagged = without(p.tagged, id); })) },
  { modes: ['if'], words: 'set igmp fast-leave', about: 'Stop a stream at once when a display on this port leaves', run: eachPort(p => { p.fastLeave = true; }) },
  { modes: ['if'], words: 'no set igmp fast-leave', about: 'Turn fast leave off for the port', run: eachPort(p => { p.fastLeave = false; }) },
  { modes: ['if'], words: 'no vlan pvid', about: 'Put untagged frames back in VLAN 1', run: eachPort(p => { p.pvid = 1; }) },
  { modes: ['if'], words: 'no vlan tagging <vlan>', about: 'Send this VLAN without a tag', run: needVlan(eachPort((p, id) => { p.tagged = without(p.tagged, id); })) },
  { modes: ['if'], words: 'vlan pvid <vlan>', about: 'The VLAN for untagged frames coming in', run: needVlan(eachPort((p, id) => { p.pvid = id; })) },
  { modes: ['if'], words: 'vlan tagging <vlan>', about: 'Send this VLAN with a tag', run: needVlan(eachPort((p, id) => { if (!p.tagged.includes(id)) p.tagged.push(id); })) },
  { modes: ['if'], words: 'shutdown', about: 'Turn the port off', run: eachPort(p => { p.admin = false; }) },
  { modes: ['if'], words: 'no shutdown', about: 'Turn the port on', run: eachPort((p, _, ctx, name) => { if (!p.admin) { p.admin = true; replugged(ctx.lab, ctx.sw.name, name); } }) }
];
