// "show" commands. Output is always built from the state of the switch.
// Names, fields and layouts follow NETGEAR's M4250/M4350 CLI manual (202-12843-05). docs/VERIFY.md lists
// what the manual leaves open and the fields this simulator leaves out.
import { table } from './table.js';
import { portUp, vlanOf, powered, poeDraw, reachFrom, portRate, thresholdOf } from '../reach.js';
import { queries, subscribers, rates, answers, heardQuerier, neighbour, stpState } from '../traffic.js';
import { faces, faceUp, pimWorks, igmpWorks, routedTo } from '../routing.js';
import { maskBits, rangeOf, ipText } from '../ip.js';
import { configOf, configText, configBlocks, SEVERITIES, NO_FILES } from '../control.js';
import { clockText } from '../state.js';
import { corrects } from '../clock.js';
import { QUEUES } from '../audio.js';
import { NO_PTP, NO_QOS, NO_AVB, NO_BUDGET } from './config.js';
import { stackPorts, stackPortUp, standbyOf, unitsFrom, unitOf } from '../stack.js';
import { countOf, NO_ERRORS } from '../errors.js';
import { bridgeId, portId, rootSeen, activeMembers } from '../tree.js';

const row = (label, value) => label.padEnd(47, '.') + ' ' + value;
const onOff = b => b ? 'Enable' : 'Disable';
const enabled = b => b ? 'Enabled' : 'Disabled';
const list = a => a.length ? a.join(', ') : 'None';
// The manual: show works in privileged mode and every deeper mode. The show vlan commands also work at the > prompt.
const modes = ['priv', 'vlan', 'config', 'if', 'ifvlan', 'pool'], anyMode = ['user', ...modes];
const noVlan = id => ({ err: 'VLAN ' + id + ' does not exist on this switch.' });
const learned = (lab, sw) => lab.endpoints.filter(e => e.sw === sw.name && vlanOf(lab, e) !== null);
const groupMac = ip => { const [, b, c, d] = ip.split('.').map(Number); return '01:00:5E:' + [b & 127, c, d].map(n => n.toString(16).toUpperCase().padStart(2, '0')).join(':'); };
const noPort = (sw, p) => ({ err: 'There is no port ' + p + ' on ' + sw.name + '.' });
const poeInfo = (lab, sw, ports) => {
  if (!sw.ports[ports[0]].poe) return { err: 'In this mission, ' + sw.name + ' does not give power over its ports.' };
  return { out: table([['', 'High', 'Max', '', '', 'Output', 'Output', '', ''], ['', 'Power', 'Power', '', 'Power', 'Current', 'Voltage', '', 'Fault'], ['Intf', '', '(mW)', 'Class', '(mW)', '(mA)', '(V)', 'Status', 'Status']],
    ports.map(p => {
      const { poe, admin } = sw.ports[p], ep = lab.endpoints.find(e => e.sw === sw.name && e.port === p && e.power), ok = ep && powered(lab, ep), over = ep && poe.on && !ok;
      const mw = ok ? poeDraw(lab, ep) : 0;
      return [p, 'Yes', poe.limit, ok ? ep.power.class : 'Unknown', mw, Math.round(mw / 54), ok ? 54 : 0, !poe.on ? 'Disabled' : ok ? 'Delivering Power' : over ? 'Other Fault' : 'Searching', !over ? 'No Error' : poeDraw(lab, ep) > poe.limit ? 'Overload' : 'Power Denied'];
    })) };
};
const PRIORITY_NAMES = { crit: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
const poeSetup = (sw, ports) => !sw.power ? NO_BUDGET : { out: table([['', 'Admin', '', 'Power', 'Power Limit', 'High Power'], ['Intf', 'Mode', 'Priority', 'Limit (mW)', 'Type', 'Mode']],
  ports.filter(p => sw.ports[p].poe).map(p => { const { poe } = sw.ports[p]; return [p, onOff(poe.on), PRIORITY_NAMES[poe.priority], poe.limitType === 'user' ? poe.limit : 'N/A', poe.limitType === 'user' ? 'User Defined' : 'Class Based', 'Dot3at']; })) };
const speedText = n => (n === 10000 ? '10G' : n) + ' Full';
// Routing commands: only on a switch that routes in this mission.
const l3Show = fn => ctx => ctx.sw.l3 ? { out: fn(ctx) } : { err: 'In this mission, ' + ctx.sw.name + ' does not route between VLANs.' };
const face = v => 'vlan ' + v, facesOf = sw => Object.keys(sw.l3.vlans).filter(v => sw.l3.vlans[v].on);
const working = b => b ? 'Operational' : 'Non-Operational';
const helperRows = sw => [...facesOf(sw).flatMap(v => sw.l3.vlans[v].helpers.map(ip => [face(v), 'dhcp', 'No', ip])), ...sw.l3.helpers.map(ip => ['any', 'dhcp', 'No', ip])];
const NO_STP = { err: 'This mission does not simulate spanning tree or LAGs.' };
const stpPorts = (lab, sw, id, ports) => {
  if (!sw.stp) return NO_STP;
  if (id !== 0) return { err: 'This simulator has one spanning tree: number 0.' };
  return { out: row('MST Instance ID', 'CST') + '\n\n' + table([['', 'STP', '', 'STP', 'Port', ''], ['Interface', 'Mode', 'Type', 'State', 'Role', 'Desc']],
    ports.map(p => [p.replace('lag ', '3/'), enabled(sw.stp.on), '', ...stpState(lab, sw.name, p), ''])) };
};
const vlanPorts = (sw, ports) => ({ out: table(
  [['', 'Port VLAN ID', 'Port VLAN ID', 'Acceptable', 'Ingress', '', 'Default'], ['Interface', 'Configured', 'Current', 'Frame Types', 'Filtering', 'GVRP', 'Priority']],
  ports.map(p => [p, sw.ports[p].pvid, sw.ports[p].pvid, 'Admit All', 'Disable', 'Disable', 0])) });

// QoS, energy saving and AVB: only where the mission has them.
const TRUSTS = { dot1p: 'Dot1P', 'ip-dscp': 'IP DSCP', untrusted: 'Untrusted' };
const qosShow = fn => (ctx, [p]) => !ctx.sw.qos ? NO_QOS : p && !ctx.sw.ports[p] ? noPort(ctx.sw, p) : { out: fn(ctx, p, p ? ctx.sw.ports[p] : ctx.sw.qos) };
const trustOut = qosShow((ctx, p, x) => row('Class of Service Trust Mode', TRUSTS[x.trust]));
const queueOut = qosShow((ctx, p, x) => (p ? row('Interface', p) : 'Global Configuration') + '\n' + row('Interface Shaping Rate', 0) + '\n\n' +
  table([['Queue Id', 'Minimum Bandwidth', 'Maximum Bandwidth', 'Scheduler Type', 'Queue Management Type']], Array.from({ length: QUEUES }, (_, q) => [q, 0, 0, x.strict.includes(q) ? 'Strict' : 'Weighted', 'Tail Drop'])));
const avbShow = fn => ctx => ctx.sw.avb ? { out: fn(ctx) } : NO_AVB;

// Counters and stacks: only where the mission has them.
const ago = s => Math.floor(s / 86400) + ' day ' + Math.floor(s / 3600) % 24 + ' hr ' + Math.floor(s / 60) % 60 + ' min ' + s % 60 + ' sec';
const errorRows = (lab, sw, p) => { const c = countOf(lab, sw.name, p); return [row('Packets Received With Error', c.n), row('Time Since Counters Last Cleared', ago(lab.now - c.since))]; };
export const NO_STACK = { err: 'This switch is not a stack. The manual: M4350 switches can stack, M4250 switches cannot.' };

const fileShow = fn => (ctx, args) => { if (!ctx.sw.files) return NO_FILES; const r = fn(ctx, args); return typeof r === 'string' ? { out: r } : r; };
const showFile = which => fileShow(({ sw }) => sw.files[which].ports ? configText(sw.files[which], sw.model) : { err: 'There is no ' + which + '-config on ' + sw.name + ' yet.' });

export const SHOW = [
  { modes: ['priv'], words: 'show running-config', about: 'All settings that work right now, as commands. Only what is not a default', run: fileShow(({ sw }) => configText(configOf(sw), sw.model)) },
  { modes: ['priv'], words: 'show running-config interface <port>', about: 'The same, for one port', run: fileShow(({ sw }, [p]) => sw.ports[p] ? ['interface ' + p, ...(configBlocks(configOf(sw)).find(([t]) => t === 'interface ' + p)?.[1] || []), 'exit'].join('\n') : noPort(sw, p)) },
  { modes: ['priv'], words: 'show startup-config', about: 'The saved settings, which the switch reads when it starts', run: showFile('startup') },
  { modes: ['priv'], words: 'show backup-config', about: 'The copy that somebody kept on the switch', run: showFile('backup') },
  { modes: ['priv'], words: 'show logging', about: 'Where log messages go', run: fileShow(({ sw }) => [row('Logging Client Local Port', 514), row('Console Logging', 'enabled'), row('Console Logging Severity Filter', 'error'),
    row('Buffered Logging', 'enabled'), row('Buffered Logging Severity Filter', 'notice'), row('Syslog Logging', sw.mon.syslog ? 'enabled' : 'disabled')].join('\n')) },
  { modes: ['priv'], words: 'show logging buffered', about: 'The log in the memory of the switch, newest line first. A restart clears it', run: fileShow(({ lab, sw }) => [row('Buffered (In-Memory) Logging', 'enabled'), row('Buffered Log Count', sw.log.length), '',
    ...sw.log.map(l => '<' + l.sev + '> ' + (l.time || clockText(lab, l.at)) + '  ' + SEVERITIES[l.sev].padEnd(9) + '  ' + l.text)].join('\n')) },
  { modes: ['priv'], words: 'show logging hosts', about: 'The syslog servers', run: fileShow(({ sw }) => table([['Index', 'IP Address/Hostname', 'Severity', 'Port', 'Status', 'Mode']], sw.mon.hosts.map((h, i) => [i + 1, h.ip, SEVERITIES[h.sev], h.port, 'Active', 'udp']))) },
  { modes: ['priv'], words: 'show snmp', about: 'Who may read the switch with SNMP, and who gets its traps', run: fileShow(({ sw }) => table([['Community-String', 'Community-Access', 'IP Address']], sw.mon.communities.map(c => [c.name, c.access === 'ro' ? 'Read only' : 'Read write', 'All'])) + '\n\n' +
    table([['Target Address', 'Type', 'Community', 'Version', 'UDP Port']], sw.mon.traps.map(t => [t.ip, 'Trap', t.name, 2, 162]))) },

  { modes, words: 'show igmpsnooping', about: 'IGMP snooping: is it on, and for which VLANs', run: ({ sw }) => ({ out: [
    row('Admin Mode', onOff(sw.igmp.global)),
    row('Interfaces Enabled for IGMP Snooping', 'None'),
    row('VLANS Enabled for IGMP Snooping', list(Object.keys(sw.igmp.vlans).filter(v => sw.igmp.vlans[v].snooping)))
  ].join('\n') }) },

  { modes, words: 'show igmpsnooping <vlan>', about: 'Snooping settings and timers for one VLAN', run: ({ sw }, [id]) => {
    if (!sw.vlans[id]) return noVlan(id);
    const v = sw.igmp.vlans[id];
    if (!v) return { out: row('VLAN ID', id) + '\n' + row('IGMP Snooping Admin Mode', 'Disabled') };
    return { out: [
      row('VLAN ID', id),
      row('IGMP Snooping Admin Mode', enabled(v.snooping)),
      row('Fast Leave Mode', enabled(v.fastLeave)),
      row('Group Membership Interval (secs)', v.membership),
      row('Max Response Time (secs)', v.maxResponse),
      row('Multicast Router Expiry Time (secs)', v.mrouterExpiry),
      row('Report Suppression Mode', enabled(v.reportSuppression)),
      row('Report Flood Mode', enabled(v.reportFlood)),
      row('Exclude Mrouter Interface Mode', enabled(v.excludeMrouter)),
      row('IGMP-Plus', enabled(v.plus))
    ].join('\n') };
  } },

  // Version 1 and a 60 second timeout are the manual's defaults. The simulator does not use them.
  { modes, words: 'show igmpsnooping querier', about: 'The querier settings of the whole switch', run: ({ sw }) => ({ out: [
    row('Admin Mode', onOff(sw.igmp.querier.global)),
    row('Admin Version', 1),
    row('Querier Address', sw.igmp.querier.address),
    row('Query Interval', sw.igmp.querier.interval),
    row('Querier Timeout', 60)
  ].join('\n') }) },

  { modes, words: 'show igmpsnooping querier vlan <vlan>', about: 'Is this switch the querier on one VLAN', run: ({ lab, sw }, [id]) => sw.vlans[id] ? { out: [
    row('VLAN ID', id),
    row('VLAN Admin Mode', onOff(sw.igmp.querier.vlans.includes(id))),
    row('VLAN Operational State', queries(sw, id) ? 'Querier' : 'Non-Querier'),
    row('Last Querier Address', heardQuerier(lab, sw.name, id) || 'None')
  ].join('\n') } : noVlan(id) },

  { modes, words: 'show igmpsnooping fast-leave', about: 'Fast leave on each port. For a VLAN, use show igmpsnooping and its number', run: ({ sw }) => ({ out:
    row('Fast Leave Auto-Assignment Mode', 'Disable') + '\n\n' +
    table([['Interface', 'Fast-Leave Admin Mode', 'Fast-Leave Operational Mode']], Object.keys(sw.ports).map(p => [p, onOff(sw.ports[p].fastLeave), onOff(sw.ports[p].fastLeave)])) }) },

  { modes, words: 'show igmpsnooping group', about: 'Which ports asked for which group, and the seconds each has left', run: ({ lab, sw }) => {
    const rows = lab.memberships.filter(m => m.sw === sw.name)
      .sort((a, b) => a.group.localeCompare(b.group) || a.port.localeCompare(b.port, 'en', { numeric: true }))
      .flatMap(m => {
        const [first, ...more] = subscribers(lab, m).map(e => e.ip + '/' + e.mac.toUpperCase());
        return [[m.vlan, first || '', m.group + '/' + groupMac(m.group), m.port, 'IGMPv2', m.expires - lab.now], ...more.map(s => ['', s, '', '', '', ''])];
      });
    return { out: rows.length ? table([['VLAN ID', 'Subscriber', 'MC Group', 'Interface', 'Type', 'Timeout(Sec)']], rows) : 'No groups. No port is asking for a stream.' };
  } },

  { modes: anyMode, words: 'show vlan', about: 'The VLANs on this switch. The NETGEAR manual only shows it with a VLAN number', run: ({ sw }) => ({ out:
    table([['VLAN ID', 'VLAN Name', 'VLAN Type']], Object.keys(sw.vlans).map(v => [v, sw.vlans[v].name, v === '1' ? 'Default' : 'Static'])) }) },

  { modes: anyMode, words: 'show vlan <vlan>', about: 'The ports in one VLAN', run: ({ sw }, [id]) => {
    if (!sw.vlans[id]) return noVlan(id);
    const rows = Object.entries(sw.ports).map(([p, x]) => { const part = x.member.includes(id) ? 'Include' : 'Exclude'; return [p, part, part, x.tagged.includes(id) ? 'Tagged' : 'Untagged']; });
    return { out: 'VLAN ID: ' + id + '\nVLAN Name: ' + sw.vlans[id].name + '\nVLAN Type: ' + (id === 1 ? 'Default' : 'Static') + '\n\n' + table([['Interface', 'Current', 'Configured', 'Tagging']], rows) };
  } },
  { modes: anyMode, words: 'show vlan port all', about: 'The VLAN each port uses for untagged frames', run: ({ sw }) => vlanPorts(sw, Object.keys(sw.ports)) },
  { modes: anyMode, words: 'show vlan port <port>', about: 'The same, for one port', run: ({ sw }, [p]) => sw.ports[p] ? vlanPorts(sw, [p]) : { err: 'There is no port ' + p + ' on ' + sw.name + '.' } },

  { modes, words: 'show port all', about: 'Link and speed of every port', run: ({ lab, sw }) => ({ out: table(
    [['', '', 'Admin', 'Physical', 'Physical', 'Link', 'Link', 'LACP', 'Actor'], ['Intf', 'Type', 'Mode', 'Mode', 'Status', 'Status', 'Trap', 'Mode', 'Timeout']],
    Object.entries(sw.ports).map(([p, x]) => { const up = portUp(lab, sw.name, p); return [p, x.lag ? 'PC Mbr' : '', onOff(x.admin), p.startsWith('lag') ? '' : x.fixed ? speedText(x.fixed) : 'Auto', up && !p.startsWith('lag') ? speedText(portRate(lab, sw.name, p)) : '', up ? 'Up' : 'Down', 'Enable', 'Enable', 'long']; })) }) },

  { modes, words: 'show version', about: 'What kind of switch this is, and the version of its software', run: ({ sw }) => ({ out: [
    row('System Description', sw.model + ' simulated switch'), row('Machine Model', sw.model), row('Software Version', sw.version || '1.0.0.0')
  ].join('\n') }) },
  { modes, words: 'show port description <port>', about: 'The label that somebody gave to one port', run: ({ sw }, [p]) => sw.ports[p] ? { out: [
    row('Interface', p), row('ifIndex', Object.keys(sw.ports).indexOf(p) + 1), row('Description', sw.ports[p].desc)
  ].join('\n') } : noPort(sw, p) },
  { modes: anyMode, words: 'show poe port info all', about: 'The power that each port gives', run: ({ lab, sw }) => poeInfo(lab, sw, Object.keys(sw.ports).filter((p, i) => !i || sw.ports[p].poe)) },
  { modes: anyMode, words: 'show poe port info <port>', about: 'The same, for one port', run: ({ lab, sw }, [p]) => sw.ports[p] ? poeInfo(lab, sw, [p]) : noPort(sw, p) },
  { modes: anyMode, words: 'show poe', about: 'The PoE budget of the switch, and how much of it is in use', run: ({ lab, sw }) => {
    if (!sw.power) return NO_BUDGET;
    const watts = mw => (mw / 1000).toFixed(1) + ' Watts', used = lab.endpoints.filter(e => e.sw === sw.name && e.power && powered(lab, e)).reduce((sum, e) => sum + poeDraw(lab, e), 0);
    return { out: [row('PSE Main Operational Status', used ? 'ON' : 'OFF'), row('Total Power Available', watts(sw.power.budget)), row('Threshold Power', watts(thresholdOf(sw))), row('Total Power Consumed', watts(used)),
      row('Usage Threshold', sw.power.threshold), row('Power Management Mode', 'Dynamic'), row('Traps', 'Enable')].join('\n') };
  } },
  { modes: anyMode, words: 'show poe port configuration all', about: 'The PoE settings of each port, with its priority', run: ({ sw }) => poeSetup(sw, Object.keys(sw.ports)) },
  { modes: anyMode, words: 'show poe port configuration <port>', about: 'The same, for one port', run: ({ sw }, [p]) => !sw.ports[p] ? noPort(sw, p) : sw.power && !sw.ports[p].poe ? { err: 'Port ' + p + ' does not give power.' } : poeSetup(sw, [p]) },
  { modes, words: 'show lldp remote-device all', about: 'The neighbours that say who they are, with LLDP', run: ({ lab, sw }) => ({ out: 'LLDP Remote Device Summary\n\n' +
    table([['Local', '', '', '', ''], ['Interface', 'RemID', 'Chassis ID', 'Port ID', 'System Name']], Object.keys(sw.ports).map(p => {
      const far = neighbour(lab, sw.name, p), it = far && lab.switches[far[0]];
      return it && it.mac ? [p, 1, it.mac.toUpperCase(), far[1], it.name] : [p, '', '', '', ''];
    })) }) },

  { modes, words: 'show interface <port>', about: 'How much one port is sending and receiving', run: ({ lab, sw }, [p]) => {
    if (!sw.ports[p]) return { err: 'There is no port ' + p + ' on ' + sw.name + '.' };
    const { tx, rx } = rates(lab, sw.name, p);
    return { out: [row('Received Rate (Mbps)', rx), row('Transmitted Rate (Mbps)', tx), ...(lab.errors && !p.startsWith('lag') ? errorRows(lab, sw, p) : [])].join('\n') };
  } },

  { modes: ['priv'], words: 'show interface ethernet <port>', about: 'The counters of one port in detail: damaged frames that arrived here', run: ({ lab, sw }, [p]) => {
    if (!lab.errors) return NO_ERRORS;
    if (!sw.ports[p]) return noPort(sw, p);
    const c = countOf(lab, sw.name, p);
    return { out: [row('Total Packets Received with MAC Errors', c.n), row('Jabbers Received', 0), row('Fragments/Undersize Received', 0), row('Alignment Errors', 0), row('FCS Errors', c.n), row('Overruns', 0), row('Time Since Counters Last Cleared', ago(lab.now - c.since))].join('\n') };
  } },
  { modes: ['priv'], words: 'cablestatus <port>', about: 'Test the copper cable on a port. The link can go down during the test', run: ({ lab, sw }, [p]) => {
    if (!lab.errors) return NO_ERRORS;
    if (!sw.ports[p]) return noPort(sw, p);
    const used = lab.endpoints.some(e => e.sw === sw.name && e.port === p) || lab.links.some(l => !l.out && [l.a, l.b].some(e => e[0] === sw.name && e[1] === p));
    return { out: row('Cable Status', used ? 'Normal' : 'Open') + '\n' + row('Cable Length', 'Unknown') };
  } },
  { modes: ['priv'], words: 'show switch', about: 'All units of a stack: which one is the manager, and which one is missing', run: ({ sw }) => {
    if (!sw.stack) return NO_STACK;
    const { units, manager } = sw.stack, here = unitsFrom(sw.stack, manager), spare = standbyOf(sw.stack);
    return { out: table([['', 'Management', 'Standby', 'Preconfig', 'Plugged-in', 'Switch', 'Code'], ['SW', 'Switch', 'Status', 'Model ID', 'Model ID', 'Status', 'Version']], Object.keys(units).map(Number).map(u => here.includes(u)
      ? [u, u === manager ? 'Mgmt Sw' : 'Stack Mbr', u === spare ? 'Oper Stby' : '', sw.model, sw.model, 'OK', sw.version || '1.0.0.0'] : [u, 'Unassigned', '', sw.model, '', 'Not Present', '0.0.0.0'])) };
  } },
  { modes: ['priv'], words: 'show stack-port', about: 'The ports that hold a stack together, and their links', run: ({ sw }) => !sw.stack ? NO_STACK : { out: table(
    [['', '', 'Configured', 'Running', '', ''], ['', '', 'Stack', 'Stack', 'Link', 'Link'], ['Unit', 'Interface', 'Mode', 'Mode', 'Status', 'Speed (Gb/s)']],
    stackPorts(sw).filter(p => unitsFrom(sw.stack, sw.stack.manager).includes(unitOf(p))).map(p => { const up = stackPortUp(sw, p); return [unitOf(p), p.slice(p.indexOf('/') + 1), 'Stack', 'Stack', 'Link ' + (up ? 'Up' : 'Down'), up ? 10 : 0]; })) } },
  { modes: anyMode, words: 'show ip interface brief', about: 'The routing interfaces: address, mask, and if they work', run: l3Show(({ sw }) =>
    table([['Interface', 'State', 'IP Address', 'IP Mask', 'Method']], facesOf(sw).map(v => { const f = sw.l3.vlans[v]; return [face(v), faceUp(sw, v) ? 'Up' : 'Down', f.ip || '0.0.0.0', f.mask || '0.0.0.0', f.ip ? 'Manual' : 'None']; }))) },
  { modes: anyMode, words: 'show ip route', about: 'The routing table: the networks this switch can reach', run: l3Show(({ lab, sw }) => ['Route Codes: R - RIP Derived, C - Connected, S - Static', '',
    ...faces(lab).filter(f => f.sw === sw.name).map(f => 'C ' + ipText(rangeOf(f.ip, f.mask)[0]) + '/' + maskBits(f.mask) + ' [0/1] directly connected, ' + face(f.vlan))].join('\n').trimEnd()) },
  { modes: anyMode, words: 'show ip dhcp global configuration', about: 'Is the DHCP server of the switch on', run: l3Show(({ sw }) => row('Service DHCP', onOff(sw.l3.dhcp.on))) },
  { modes: anyMode, words: 'show ip dhcp pool configuration all', about: 'The DHCP pools', run: l3Show(({ sw }) => Object.entries(sw.l3.dhcp.pools).map(([name, p]) => [
    'Pool: ' + name, row('Pool Type', 'Dynamic'), row('Network', p.network ? p.network + ' ' + p.mask : ''), row('Lease Time', p.days + ' days 0 hrs 0 mins'), row('DNS Servers', p.dns), row('Default Routers', p.router)
  ].map(l => l.trimEnd()).join('\n')).join('\n\n') || 'There is no DHCP pool.') },
  { modes: anyMode, words: 'show ip dhcp binding', about: 'Which device has which address from this switch', run: l3Show(({ lab, sw }) =>
    table([['IP address', 'Hardware Address', 'Type']], lab.endpoints.filter(e => e.server === sw.name).map(e => [e.ip, e.mac.toUpperCase(), 'Automatic']))) },
  { modes, words: 'show ip helper-address', about: 'Which DHCP server gets the questions of which VLAN', run: l3Show(({ sw }) =>
    'IP helper is ' + (sw.l3.helper ? 'enabled' : 'disabled') + '\n\n' + table([['Interface', 'UDP Port', 'Discard', 'Server Address']], helperRows(sw))) },
  { modes: anyMode, words: 'show ip mcast', about: 'Does this switch forward multicast between VLANs', run: l3Show(({ sw }) => [
    row('Admin Mode', enabled(sw.l3.mcast)), row('Protocol State', working(facesOf(sw).some(v => pimWorks(sw, v)))), row('Protocol', sw.l3.pim === 'dense' ? 'PIMDM' : 'No Protocol Enabled')].join('\n')) },
  { modes: anyMode, words: 'show ip pim', about: 'PIM: its mode, and the VLANs that use it', run: l3Show(({ sw }) => {
    const { pim, vlans } = sw.l3;
    return 'PIM Mode ' + (pim === 'dense' ? 'Dense' : 'None') + '\n\n' + (facesOf(sw).some(v => vlans[v].pim) ? table([['Interface', 'Interface-Mode', 'Operational-Status']], facesOf(sw).map(v => [face(v), enabled(vlans[v].pim), working(pimWorks(sw, v))])) : 'None of the routing interfaces are enabled for PIM.');
  }) },
  { modes: anyMode, words: 'show ip igmp', about: 'IGMP on the routing interfaces', run: l3Show(({ sw }) =>
    row('IGMP Admin Mode', enabled(sw.l3.igmp)) + '\n\n' + table([['Interface', 'Interface-Mode', 'Protocol-State']], facesOf(sw).map(v => [face(v), enabled(sw.l3.vlans[v].igmp), working(igmpWorks(sw, v))]))) },
  { modes: anyMode, words: 'show ip mroute summary', about: 'Which multicast goes from which VLAN to which other VLANs', run: l3Show(({ lab, sw }) =>
    table([['Source IP', 'Group IP', 'Protocol', 'Incoming Interface', 'Outgoing Interface List']], lab.endpoints.flatMap(e => e.sends.flatMap(s => reachFrom(lab, e).filter(at => at.sw === sw.name && pimWorks(sw, at.vlan)).map(at =>
      [e.ip, s.group, 'PIMDM', face(at.vlan), routedTo(lab, sw.name, at.vlan, e, s.group).map(face).join(', ')]))))) },

  { modes, words: 'show ptp clock e2e-transparent', about: 'Is the PTP transparent clock on, for the switch and for each port', run: ({ lab, sw }) => sw.ptp ? { out:
    row('PTP TC mode', enabled(sw.ptp.on)) + '\n\n' + table([['Interface', 'Configured Mode', 'Operational Mode']], Object.keys(sw.ports).map(p => [p, enabled(sw.ports[p].ptp), enabled(corrects(sw, p) && portUp(lab, sw.name, p))])) } : NO_PTP },

  { modes, words: 'show classofservice ip-dscp-mapping', about: 'Which queue each DSCP value goes to', run: qosShow(({ sw }) => table([['IP DSCP', 'Traffic Class']], sw.qos.queues.map((q, d) => [d, q]))) },
  { modes, words: 'show classofservice trust', about: 'Which mark the switch believes. This is the setting of the whole switch', run: trustOut },
  { modes, words: 'show classofservice trust <port>', about: 'The same, for one port', run: trustOut },
  { modes, words: 'show interfaces cos-queue', about: 'How the queues are served. This is the setting of the whole switch', run: queueOut },
  { modes, words: 'show interfaces cos-queue <port>', about: 'The same, for one port', run: queueOut },
  { modes, words: 'show green-mode', about: 'Which ports save energy', run: qosShow(({ sw }) => 'Unit    Green Ethernet Features Supported\n----    ---------------------------------\n1       Energy-Detect EEE\n\n' +
    table([['Interface', 'Energy-Detect', '', 'EEE'], ['', 'Config', 'Opr', 'Config']], Object.keys(sw.ports).map(p => [p, 'Disabled', 'Inactive', enabled(sw.ports[p].eee)]))) },
  { modes, words: 'show dot1as summary', about: 'AVB: is 802.1AS on, the clock of AVB', run: avbShow(({ sw }) => row('802.1AS Global Admin Mode', enabled(sw.avb.as)) + '\n' + row('Grandmaster Capable', sw.avb.as ? 'Yes' : 'No')) },
  { modes, words: 'show msrp summary', about: 'AVB: does this switch reserve bandwidth for streams', run: avbShow(({ sw }) => [
    row('MSRP Global Admin Mode', enabled(sw.avb.msrp)), row('MSRP Talker Pruning', 'Disabled'), row('MSRP Maximum Fan-in Ports', Object.keys(sw.ports).length), row('MSRP Boundary Propagation', 'Disabled'),
    row('QAV class A priority', 3), row('QAV class A remap priority', 1), row('QAV class B priority', 2), row('QAV class B remap priority', 1)].join('\n')) },
  { modes, words: 'show msrp interface summary', about: 'The same, for each port', run: avbShow(({ sw }) =>
    table([['Intf', 'Mode', 'SrPVID', 'A-Prio', 'A-Remap', 'B-Prio', 'B-Remap']], Object.keys(sw.ports).map(p => [p, enabled(sw.ports[p].msrp), 2, 3, 1, 2, 1]))) },

  { modes: anyMode, words: 'show spanning-tree', about: 'Spanning tree on this switch: its bridge ID, and who the root is', run: ({ lab, sw }) => {
    if (!sw.stp) return NO_STP;
    const me = bridgeId(sw), seen = rootSeen(lab, sw.name) || { root: sw.name, cost: 0, port: null }, root = bridgeId(lab.switches[seen.root]);
    return { out: [
      row('Bridge Priority', sw.stp.priority), row('Bridge Identifier', me), row('Designated Root', root), row('Root Path Cost', seen.cost),
      row('Root Port Identifier', seen.port ? portId(lab, sw.name, seen.port) : '00:00'), row('Bridge Max Age', 20), row('Bridge Max Hops', 20), row('Bridge Tx Hold Count', 6),
      row('Bridge Forwarding Delay', 15), row('Hello Time', 2), row('Bridge Hold Time', 6), row('CST Regional Root', me), row('Regional Root Path Cost', 0)
    ].join('\n') };
  } },
  { modes: anyMode, words: 'show spanning-tree summary', about: 'Is spanning tree on, and is BPDU guard on', run: ({ sw }) => sw.stp ? { out: [
    row('Spanning Tree Adminmode', enabled(sw.stp.on)), row('Spanning Tree Version', 'IEEE 802.1w'), row('BPDU Guard Mode', enabled(sw.stp.guard)), row('BPDU Filter Mode', 'Disabled')
  ].join('\n') } : NO_STP },
  { modes: anyMode, words: 'show spanning-tree mst port summary <number> all', about: 'State and role of every port. The number is 0', run: ({ lab, sw }, [id]) => stpPorts(lab, sw, id, Object.keys(sw.ports)) },
  { modes: anyMode, words: 'show spanning-tree mst port summary <number> <port>', about: 'The same, for one port', run: ({ lab, sw }, [id, p]) => sw.ports[p] ? stpPorts(lab, sw, id, [p]) : noPort(sw, p) },
  { modes, words: 'show interfaces status err-disabled', about: 'Ports that the switch turned off to protect the network', run: ({ sw }) => {
    const rows = Object.entries(sw.ports).filter(([, x]) => x.guarded).map(([p]) => [p, 'bpduguard', '']);
    return { out: rows.length ? table([['Interface', 'Errdisable Reason', 'Auto-Recovery Time Left(sec)']], rows) : 'No port is disabled by an error.' };
  } },
  { modes, words: 'show port-channel all', about: 'The LAGs, their member ports, and which of them are active', run: ({ lab, sw }) => {
    if (!sw.stp) return NO_STP;
    return { out: table([['Log.', 'Channel', '', '', 'Admin', '', 'Mbr', 'Port', 'Port'], ['Intf', 'Name', 'Min', 'Link', 'Mode', 'Type', 'Ports', 'Speed', 'Active']],
      Object.keys(sw.ports).filter(p => p.startsWith('lag')).flatMap(p => {
        const x = sw.ports[p], active = activeMembers(lab, sw.name, p), mine = Object.keys(sw.ports).filter(q => sw.ports[q].lag === p);
        const cells = q => q ? [q, sw.ports[q].speed + ' Full', active.includes(q) ? 'True' : 'False'] : ['', '', ''];
        return [[p, 'ch' + p.slice(4), 1, active.length ? 'Up' : 'Down', x.admin ? 'En.' : 'Dis.', x.static ? 'Static' : 'Dyn.', ...cells(mine[0])], ...mine.slice(1).map(q => ['', '', '', '', '', '', ...cells(q)])];
      })) };
  } },

  { modes: ['user', 'priv'], words: 'ping <ip>', about: 'Ask one address for an answer. This is ordinary traffic, not multicast', run: ({ lab, sw }, [ip]) => {
    if (!sw.mgmt) return { err: 'In this mission the switch has no IP address, so it cannot ping.' };
    const ok = answers(lab, sw.name, ip), ms = ok ? 1 : 0;
    return { out: 'Pinging ' + ip + ' with 0 bytes of data:\n' + (ok ? 'Received response for icmp_seq = 0. time = 1000 usec\n' : '') + '----' + ip + ' PING statistics----\n1 packets transmitted, ' +
      (ok ? '1 packets received, 0% packet loss' : '0 packets received, 100% packet loss') + '\nround-trip (msec) min/avg/max = ' + [ms, ms, ms].join('/') };
  } },

  { modes, words: 'show mac-addr-table', about: 'Which device is on which port', run: ({ lab, sw }) => ({ out:
    table([['VLAN ID', 'MAC Address', 'Interface', 'Interface Index', 'Status']], learned(lab, sw).map(e => [vlanOf(lab, e), e.mac.toUpperCase(), e.port, Object.keys(sw.ports).indexOf(e.port) + 1, 'Learned'])) }) },
  { modes, words: 'show mac-addr-table vlan <vlan>', about: 'The same, for one VLAN', run: ({ lab, sw }, [id]) => sw.vlans[id] ? { out:
    table([['MAC Address', 'Interface', 'Status']], learned(lab, sw).filter(e => vlanOf(lab, e) === id).map(e => [e.mac.toUpperCase(), e.port, 'Learned'])) } : noVlan(id) }
];
