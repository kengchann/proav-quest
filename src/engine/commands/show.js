// "show" commands. Output is always built from the state of the switch.
// The layout of each one is not confirmed on a real switch: see docs/VERIFY.md.
import { portUp, vlanOf } from '../traffic.js';

const row = (label, value) => (label + ' ').padEnd(32, '.') + ' ' + value;
const onOff = b => b ? 'Enable' : 'Disable';
const table = (head, rows) => {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
  const line = r => r.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd();
  return [line(head), w.map(n => '-'.repeat(n)).join('  '), ...rows.map(line)].join('\n');
};
const list = a => a.length ? a.join(', ') : 'None';
const modes = ['user', 'priv'];
const noVlan = id => ({ err: 'VLAN ' + id + ' does not exist on this switch.' });
const macRows = (lab, sw, vlan) => lab.endpoints
  .filter(e => e.sw === sw.name && vlanOf(lab, e) !== null && (!vlan || vlanOf(lab, e) === vlan))
  .map(e => [vlanOf(lab, e), e.mac, e.port]);

export const SHOW = [
  { modes, words: 'show igmpsnooping', about: 'IGMP snooping: is it on, and for which VLANs', run: ({ sw }) => ({ out: [
    row('Admin Mode', onOff(sw.igmp.global)),
    row('VLANs with snooping on', list(Object.keys(sw.igmp.vlans).filter(v => sw.igmp.vlans[v].snooping)))
  ].join('\n') }) },

  { modes, words: 'show igmpsnooping <vlan>', about: 'Snooping settings and timers for one VLAN', run: ({ sw }, [id]) => {
    if (!sw.vlans[id]) return noVlan(id);
    const v = sw.igmp.vlans[id];
    if (!v) return { out: row('VLAN ID', id) + '\n' + row('IGMP Snooping Admin Mode', 'Disable') };
    return { out: [
      row('VLAN ID', id),
      row('IGMP Snooping Admin Mode', onOff(v.snooping)),
      row('Fast Leave Mode', onOff(v.fastLeave)),
      row('Group Membership Interval', v.membership),
      row('Max Response Time', v.maxResponse),
      row('Multicast Router Expiry Time', v.mrouterExpiry),
      row('Report Suppression Mode', onOff(v.reportSuppression)),
      row('Report Flood Mode', onOff(v.reportFlood)),
      row('Exclude Mrouter Interface Mode', onOff(v.excludeMrouter)),
      row('IGMP-Plus', onOff(v.plus))
    ].join('\n') };
  } },

  { modes, words: 'show igmpsnooping querier', about: 'Is this switch a querier, and for which VLANs', run: ({ sw }) => ({ out: [
    row('Querier Admin Mode', onOff(sw.igmp.querier.global)),
    row('Querier Address', sw.igmp.querier.address),
    row('Query Interval (seconds)', sw.igmp.querier.interval),
    row('VLANs with querier on', list(sw.igmp.querier.vlans))
  ].join('\n') }) },

  { modes, words: 'show igmpsnooping fast-leave', about: 'Fast leave on each VLAN and port', run: ({ sw }) => ({ out:
    Object.keys(sw.igmp.vlans).map(v => row('VLAN ' + v, onOff(sw.igmp.vlans[v].fastLeave))).join('\n') + '\n' +
    row('Ports with fast leave on', list(Object.keys(sw.ports).filter(p => sw.ports[p].fastLeave))) }) },

  { modes, words: 'show igmpsnooping group', about: 'Which ports asked for which group, and the time each has left', run: ({ lab, sw }) => {
    const rows = lab.memberships.filter(m => m.sw === sw.name)
      .sort((a, b) => a.group.localeCompare(b.group) || a.port.localeCompare(b.port, 'en', { numeric: true }))
      .map(m => [m.vlan, m.group, m.port, m.expires - lab.now]);
    return { out: rows.length ? table(['VLAN', 'Group', 'Port', 'Seconds left'], rows) : 'No groups. No port is asking for a stream.' };
  } },

  { modes, words: 'show vlan', about: 'The VLANs on this switch', run: ({ sw }) => ({ out:
    table(['VLAN', 'Name', 'Ports'], Object.keys(sw.vlans).map(v => [v, sw.vlans[v].name, Object.keys(sw.ports).filter(p => sw.ports[p].member.includes(Number(v))).length])) }) },

  { modes, words: 'show vlan <vlan>', about: 'The ports in one VLAN', run: ({ sw }, [id]) => {
    if (!sw.vlans[id]) return noVlan(id);
    const rows = Object.keys(sw.ports).filter(p => sw.ports[p].member.includes(id)).map(p => [p, sw.ports[p].tagged.includes(id) ? 'Tagged' : 'Untagged', sw.ports[p].pvid]);
    return { out: 'VLAN ' + id + ', ' + sw.vlans[id].name + '\n' + (rows.length ? table(['Port', 'Tagging', 'PVID'], rows) : 'No ports.') };
  } },

  { modes, words: 'show port all', about: 'Link and speed of every port', run: ({ lab, sw }) => ({ out:
    table(['Port', 'Admin', 'Link', 'Speed', 'PVID'], Object.entries(sw.ports).map(([p, x]) => { const up = portUp(lab, sw.name, p); return [p, onOff(x.admin), up ? 'Up' : 'Down', up ? x.speed : '-', x.pvid]; })) }) },

  { modes, words: 'show mac-addr-table', about: 'Which device is on which port', run: ({ lab, sw }) => ({ out: table(['VLAN', 'MAC address', 'Port'], macRows(lab, sw)) }) },
  { modes, words: 'show mac-addr-table vlan <vlan>', about: 'The same, for one VLAN', run: ({ lab, sw }, [id]) => sw.vlans[id] ? { out: table(['VLAN', 'MAC address', 'Port'], macRows(lab, sw, id)) } : noVlan(id) }
];
