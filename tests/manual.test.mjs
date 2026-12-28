// The game against NETGEAR's CLI Command Reference Manual for the M4250 and M4350 (202-12843-05, September 2026).
// Page numbers are the ones printed in that manual.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runLine } from '../src/engine/cli.js';
import { mission, begin, play, errorOf } from './helpers.mjs';

const start = () => begin(mission(302));
const MODE = { user: [], priv: ['enable'], vlan: ['enable', 'vlan database'], config: ['enable', 'configure'], if: ['enable', 'configure', 'interface 0/1'] };
const worksIn = line => Object.keys(MODE).filter(k => runLine(play(start(), MODE[k]).lab, line, {}).err === '');

const DEEP = ['priv', 'vlan', 'config', 'if'];
for (const [line, modes, page] of [
  ['configure', ['priv'], 23], ['vlan database', ['priv'], 23],
  ['set igmp 20', ['vlan'], 768], ['no set igmp 20', ['vlan'], 769],
  ['set igmp', ['config'], 768], ['no set igmp', ['config'], 769],
  ['set igmp fast-leave 20', ['vlan'], 770], ['no set igmp fast-leave 20', ['vlan'], 770], ['set igmp fast-leave', ['if'], 770], ['no set igmp fast-leave', ['if'], 770],
  ['vlan participation exclude 20', ['if'], 543], ['no vlan pvid', ['if'], 551], ['no vlan tagging 20', ['if'], 551], ['show interface 0/1', DEEP, 261],
  ['set igmp querier', ['config'], 786], ['no set igmp querier', ['config'], 786],
  ['set igmp querier 20', ['vlan'], 786], ['no set igmp querier 20', ['vlan'], 786],
  ['set igmp querier address 10.20.0.9', ['config'], 786],
  ['interface 0/2', ['config'], 23], ['interface 0/2-0/4', ['config'], 23],
  ['shutdown', ['if'], 484], ['no shutdown', ['if'], 484],
  ['vlan participation include 20', ['if'], 543], ['vlan pvid 20', ['if'], 550], ['vlan tagging 20', ['if'], 551],
  ['show igmpsnooping', DEEP, 779], ['show igmpsnooping 20', DEEP, 779], ['show igmpsnooping fast-leave', DEEP, 781],
  ['show igmpsnooping group', DEEP, 782], ['show igmpsnooping querier', DEEP, 789], ['show igmpsnooping querier vlan 20', DEEP, 789],
  ['show port all', DEEP, 486], ['show mac-addr-table', DEEP, 279], ['show mac-addr-table vlan 20', DEEP, 279],
  ['show vlan 20', ['user', ...DEEP], 553], ['show vlan port all', ['user', ...DEEP], 555], ['show vlan port 0/1', ['user', ...DEEP], 555]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(worksIn(line), modes));

// The basics missions: PoE, labels and neighbours.
const worksAt = (id, line) => Object.keys(MODE).filter(k => runLine(play(begin(mission(id)), MODE[k]).lab, line, {}).err === '');
for (const [line, modes, page] of [
  ['show version', DEEP, 260], ['show port description 0/1', DEEP, 489], ['show lldp remote-device all', DEEP, 827], ['description Server', ['if'], 483],
  ['show poe port info all', Object.keys(MODE), 1482], ['show poe port info 0/1', Object.keys(MODE), 1482], ['poe', ['if'], 1472], ['no poe', ['if'], 1472], ['poe reset', ['if'], 1478],
  ['poe power limit user-defined 20000', ['if'], 1474], ['poe power limit class-based', ['if'], 1474], ['no poe power limit', ['if'], 1475], ['vlan name 1 "Old name"', ['vlan'], 543]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(worksAt(105, line), modes));
// Chapter 4: spanning tree and LAGs.
const LOW = Object.keys(MODE);      // manual p. 14: show works in every configuration mode
for (const [line, modes, page] of [
  ['spanning-tree', ['config'], 496], ['no spanning-tree', ['config'], 497], ['spanning-tree bpduguard', ['config'], 500], ['no spanning-tree bpduguard', ['config'], 500],
  ['spanning-tree edgeport', ['if'], 503], ['no spanning-tree edgeport', ['if'], 503], ['spanning-tree mst priority 0 4096', ['config'], 507], ['no spanning-tree mst priority 0', ['config'], 508],
  ['show spanning-tree', LOW, 517], ['show spanning-tree summary', LOW, 532], ['show spanning-tree mst port summary 0 all', LOW, 529], ['show spanning-tree mst port summary 0 0/1', LOW, 529],
  ['interface lag 1', ['config'], 20], ['addport lag 1', ['if'], 674], ['addport 3/1', ['if'], 674], ['deleteport lag 1', ['if'], 675], ['deleteport 3/1', ['if'], 675],
  ['show port-channel all', DEEP, 693], ['show interfaces status err-disabled', DEEP, 868]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(worksAt(404, line), modes));

// Chapter 5: routing, DHCP and multicast routing. These commands have modes of their own.
const PLACE = { ...MODE, ifvlan: ['enable', 'configure', 'interface vlan 40'], pool: ['enable', 'configure', 'ip dhcp pool CONF'] };
const routeAt = line => Object.keys(PLACE).filter(k => runLine(play(begin(mission(503)), PLACE[k]).lab, line, {}).err === '');
for (const [line, modes, page] of [
  ['vlan routing 40', ['vlan'], 977], ['no vlan routing 40', ['vlan'], 977], ['ip routing', ['config'], 929], ['no ip routing', ['config'], 929], ['interface vlan 40', ['config'], 979],
  ['routing', ['ifvlan'], 928], ['no routing', ['ifvlan'], 929], ['ip address 10.40.0.1 255.255.255.0', ['ifvlan'], 930], ['ip address 10.40.0.1 /24', ['ifvlan'], 930], ['no ip address', ['ifvlan'], 930],
  ['service dhcp', ['config'], 361], ['no service dhcp', ['config'], 361], ['ip dhcp pool CONF', ['config'], 349], ['ip dhcp excluded-address 10.40.0.1 10.40.0.20', ['config'], 359], ['no ip dhcp excluded-address 10.40.0.1', ['config'], 360],
  ['network 10.40.0.0 255.255.255.0', ['pool'], 353], ['default-router 10.40.0.1', ['pool'], 351], ['no default-router', ['pool'], 351], ['dns-server 10.10.0.5', ['pool'], 351], ['lease 2', ['pool'], 353],
  ['ip helper enable', ['config'], 1023], ['no ip helper enable', ['config'], 1023], ['ip helper-address 10.30.0.5 dhcp', ['config', 'ifvlan'], 1021], ['no ip helper-address 10.30.0.5 dhcp', ['config', 'ifvlan'], 1021],
  ['ip multicast', ['config'], 1382], ['ip pim dense', ['config'], 1395], ['no ip pim dense', ['config'], 1395], ['ip pim', ['ifvlan'], 1396], ['no ip pim', ['ifvlan'], 1396], ['ip igmp', ['config', 'ifvlan'], 1415], ['no ip igmp', ['config', 'ifvlan'], 1415],
  ['show ip interface brief', Object.keys(PLACE), 948], ['show ip route', Object.keys(PLACE), 950], ['show ip dhcp binding', Object.keys(PLACE), 367], ['show ip dhcp global configuration', Object.keys(PLACE), 367], ['show ip dhcp pool configuration all', Object.keys(PLACE), 368],
  ['show ip helper-address', Object.keys(PLACE).slice(1), 1024], ['show ip mcast', Object.keys(PLACE), 1383], ['show ip pim', Object.keys(PLACE), 1405], ['show ip igmp', Object.keys(PLACE), 1420], ['show ip mroute summary', Object.keys(PLACE), 1385]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(routeAt(line), modes));

// Chapter 6: PTP.
for (const [line, modes, page] of [['ptp clock e2e-transparent', ['config', 'if'], 594], ['no ptp clock e2e-transparent', ['config', 'if'], 595], ['show ptp clock e2e-transparent', DEEP, 595]]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(worksAt(601, line), modes));

// Chapter 9: configuration files, logs and SNMP.
for (const [line, modes, page] of [
  ['show running-config', ['priv'], 286], ['show running-config interface 0/1', ['priv'], 288], ['show startup-config', ['priv'], 288], ['write memory', ['priv'], 331], ['write memory confirm', ['priv'], 331], ['reload', ['priv'], 331],
  ['copy system:running-config nvram:startup-config', ['priv'], 317], ['copy nvram:startup-config nvram:backup-config', ['priv'], 317],
  ['logging syslog', ['config'], 301], ['logging host 10.10.0.50 ipv4', ['config'], 300], ['logging host 10.10.0.50 ipv4 514 5', ['config'], 300], ['show logging', ['priv'], 303], ['show logging buffered', ['priv'], 305], ['show logging hosts', ['priv'], 305],
  ['snmp-server community meridian-ro ro', ['config'], 163], ['no snmp-server community public', ['config'], 164], ['snmp-server host 10.10.0.50 traps version 2 meridian-ro', ['config'], 165], ['no snmp-server host 10.10.0.50 traps version 2', ['config'], 165], ['show snmp', ['priv'], 178]
]) test('manual p. ' + page + ': ' + line, () => assert.deepEqual(worksAt(905, line), modes));

test('PoE commands say so when a switch gives no power', () => { for (const l of ['show poe port info all', 'show poe port info 0/1']) assert.match(errorOf(begin(mission(101)), l), /does not give power/); });

test('manual p. 327: ping works at the > and # prompts', () => {
  const lab = begin(mission(305));
  assert.deepEqual(Object.keys(MODE).filter(k => runLine(play(lab, MODE[k]).lab, 'ping 10.20.0.11', {}).err === ''), ['user', 'priv']);
  assert.match(play(lab, ['ping 10.20.0.99']).out, /^Pinging 10\.20\.0\.99 with 0 bytes of data:\n----10\.20\.0\.99 PING statistics----\n1 packets transmitted, 0 packets received, 100% packet loss\nround-trip \(msec\) min\/avg\/max = 0\/0\/0$/);
});
test('forms the manual does not have are refused', () => {
  for (const [mode, line] of [['config', 'interface range 0/1-0/4'], ['priv', 'show igmpsnooping querier 20'], ['priv', 'set igmp querier'], ['vlan', 'set igmp querier']]) errorOf(play(start(), MODE[mode]).lab, line);
});
test('manual p. 781: show igmpsnooping <vlan> looks like the example', () => {
  const lab = play(start(), MODE.priv).lab;
  assert.equal(play(lab, ['show igmpsnooping 20']).out, [
    'VLAN ID........................................ 20',
    'IGMP Snooping Admin Mode....................... Enabled',
    'Fast Leave Mode................................ Enabled',
    'Group Membership Interval (secs)............... 600',
    'Max Response Time (secs)....................... 120',
    'Multicast Router Expiry Time (secs)............ 0',
    'Report Suppression Mode........................ Disabled',
    'Report Flood Mode.............................. Disabled',
    'Exclude Mrouter Interface Mode................. Disabled',
    'IGMP-Plus...................................... Disabled'
  ].join('\n'));
});
test('manual p. 783: the group table has the same columns, and lists every subscriber', () => {
  const lines = play(start(), ['enable', 'show igmpsnooping group']).out.split('\n');
  assert.deepEqual(lines[0].split(/ {2,}/), ['VLAN ID', 'Subscriber', 'MC Group', 'Interface', 'Type', 'Timeout(Sec)']);
  assert.deepEqual(lines[2].split(/ {2,}/), ['20', '10.20.0.21/02:20:00:00:00:21', '239.1.1.1/01:00:5E:01:01:01', '0/5', 'IGMPv2', '600']);
  assert.equal(lines.length, 6);
});
test('manual p. 772: a VLAN gets a 260 second membership interval by default', () =>
  assert.match(play(start(), [...MODE.vlan, 'vlan 30', 'set igmp 30', 'show igmpsnooping 30']).out, /Interval \(secs\)\.+ 260\n/));
test('manual p. 786: with snooping off on the VLAN, its querier does nothing', () => {
  const on = play(start(), ['enable', 'configure', 'set igmp querier', 'exit', 'vlan database', 'set igmp querier 20']).lab;
  assert.match(play(on, ['show igmpsnooping querier vlan 20']).out, /State\.+ Querier$/m);
  assert.match(play(on, ['no set igmp 20', 'show igmpsnooping querier vlan 20']).out, /State\.+ Non-Querier$/m);
});
for (const [id, line, page] of [[1002, 'show interface ethernet 0/10', 264], [1002, 'clear counters 0/10', 324], [1002, 'clear counters all', 324], [1002, 'cablestatus 0/10', 426], [1004, 'show switch', 39], [1004, 'show stack-port', 43]])
  test('manual p. ' + page + ': ' + line, () => assert.deepEqual(['user', 'priv', 'vlan', 'config'].filter(k => runLine(play(begin(mission(id)), MODE[k]).lab, line, {}).err === ''), ['priv']));
test('manual p. 40: show switch has the columns of the example', () => {
  const lines = play(begin(mission(1005)), ['connect HALL-STK', 'enable', 'show switch']).out.split('\n');
  assert.deepEqual(lines.slice(0, 2).map(l => l.trim().split(/ {2,}/)), [['Management', 'Standby', 'Preconfig', 'Plugged-in', 'Switch', 'Code'], ['SW', 'Switch', 'Status', 'Model ID', 'Model ID', 'Status', 'Version']]);
});
