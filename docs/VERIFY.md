# Checked against the manual, and still open

**Manual:** NETGEAR, *CLI Command Reference Manual, Fully Managed Switches M4250 and M4350 Series*, September 2026, 202-12843-05. It covers M4250 firmware 13.0.0 and later. [PDF on NETGEAR's server](https://www.downloads.netgear.com/files/GDC/M4250/M4250_CLI_Manual_EN.pdf). Page numbers below are the ones printed in it.
**Article:** [NETGEAR KB 21777](https://kb.netgear.com/21777/How-do-I-enable-Internet-Group-Management-Protocol-IGMP-snooping-querier-using-CLI-commands-on-my-NETGEAR-fully-managed-switch), which lists the M4250.

Nothing here has been tried on a real switch. When you try something, write down the model, the firmware and what you saw. `tests/manual.test.mjs` keeps the game in step with the manual.

## 1. Still open: try these on a switch

| # | What the game assumes | What the sources say |
|---|---|---|
| 1 | The querier needs **both** `set igmp querier` in Config mode and `set igmp querier <vlan>` in VLAN mode | The article does both, and the manual has a setting for each (p. 786, 789). Neither says in words that one alone is not enough |
| 2 | The querier works with an address set (10.20.0.1). What happens without one is not in the game | The manual gives 0.0.0.0 as the value after a reset (p. 786), not what a querier then does |
| 3 | The querier asks as soon as it is turned on and displays answer at once | Not stated. Real recovery could take up to one query interval |
| 4 | A decoder does not repeat its join by itself | Depends on the decoder, not on the switch |
| 5 | `end` leaves any mode. The game accepts it and says it is not in the manual | Not in the manual. It gives `exit` and Ctrl-Z (p. 23) |
| 6 | `show vlan` with no number lists the VLANs. The game accepts it and says so | The manual only shows it with a VLAN number or `private-vlan` (p. 553) |
| 7 | `vlan <number>` works in both Config and VLAN mode | The command page says Config mode (p. 540). A sample configuration in the same manual uses it in VLAN mode |
| 8 | With auto-assignment off, fast leave can be on for one port and off for the next (303, 304, 306) | Port and VLAN commands exist (p. 770). How a port with fast leave off behaves on a VLAN with it on is not spelled out, so no mission depends on it |
| 9 | A laptop or touch panel becomes slow when hundreds of Mbps of unwanted video reach it (301) | Depends on the device. The flooding itself follows from p. 768 |
| 10 | A switch can ping from its own address on VLAN 20 (305, 306) | `ping` is on p. 327. The missions assume that management runs on VLAN 20 |
| 11 | A camera that needs more than the limit of its port goes off, and stays off until the limit is raised (104) | The manual describes the limit (p. 1473, 1474), not what happens above it. A real camera may start again and again |
| 12 | `show poe port info` then says `Other Fault` and `Overload` (104) | `Other Fault` is in the list of states (p. 1482). `Overload` as fault status is a guess |
| 13 | Without `poe power limit user-defined`, a port can give 32000 mW | From the example on p. 1482. It depends on the model and on the class of the device |
| 14 | `show version` prints System Description, Machine Model and Software Version in this way (101) | The manual lists the fields without an example (p. 260). The version in the game is made up |
| 15 | A name with spaces needs quotes in `description` and `vlan name` | The sample configuration in the manual shows VLAN names in quotes. The command pages do not say it |
| 16 | A new LAG uses LACP, and shows `Dyn.` (404, 406) | Page 683 says that a new port-channel is static, and lists "Default: Disabled" for static mode right below. The example on p. 693 shows `Dyn.` Mission 404 passes with either type. Missions 405 and 406 set the type at the start and ask for LACP |
| 17 | A LAG that is static at one end and uses LACP at the other end does not come up at either end (405) | Not stated. The static end of a real LAG may show its ports as active and send traffic into nowhere. The result for the video is the same |
| 18 | `addport lag 1` puts a port in a LAG, and `addport 3/1` does the same (404, 406) | The text on p. 674 allows both. The examples only show `addport 3/1` (p. 288) |
| 19 | The bridge priority goes up to 61440 | The command page says 0 to 4094 (p. 507), which cannot be right with a default of 32768. The page of `show spanning-tree` says 0 to 61440 (p. 517) |
| 20 | `show spanning-tree summary` says `IEEE 802.1w` when the mode is RSTP | The manual lists the three possible values, and its example shows `IEEE 802.1s` (p. 532) |
| 21 | A port that BPDU guard turned off stays off (403) | True without auto recovery (p. 866). The example on p. 867 shows it as Disabled for `bpduguard`, but the default is not stated in words. With auto recovery, the port tries again after 300 seconds |
| 22 | With two streams, each one uses its own cable of the LAG (404) | It depends on the hash (p. 686). The addresses in the mission are chosen so that it works out. On a real switch, both may share one cable |
| 23 | A VLAN interface works after `vlan routing <vlan>` or after `routing` in its interface mode (501) | Both commands exist (p. 928, 977). Whether one of them alone is always enough is not stated |
| 24 | VLAN interfaces are shown as `vlan 40` in `show ip interface brief`, `show ip route`, `show ip pim` and others | The examples show ports such as `0/11`. A real switch may show a logical port, such as `0/4/1` |
| 25 | IGMP for the router part needs `ip igmp` in Config mode and on the VLAN of the display (505, 506) | The command works in both modes and is off by default (p. 1415). That both are needed is an assumption |
| 26 | Multicast between two VLANs of one switch needs `ip multicast`, `ip pim dense`, and `ip pim` on both VLANs (505, 506) | All four are off by default (p. 1382, 1395, 1396). The manual does not list them as one procedure |
| 27 | `show ip mcast` says `No Protocol Enabled` without PIM. The table in `show ip igmp` and `show ip mroute summary` | The manual lists the fields without an example (p. 1383, 1385, 1420) |
| 28 | The DHCP server gives the lowest free address, and never one that a device in the game is using | The manual mentions a ping before an address is given (p. 368), not the order |
| 29 | `show ip helper-address` says `disabled` when the relay is off | The example only shows `IP helper is enabled` (p. 1024) |
| 30 | The transparent clock works for a message only if it is on for the switch and on both ports that the message uses (603) | The setting exists for the switch and for each port, and a port can be turned off by itself (p. 594). That both ports count is an assumption |
| 31 | `ptp clock e2e-transparent` in Config mode does not turn on a port that was turned off by itself (603) | The manual says that the command in Config mode "applies the PTP transparent clock configuration to all physical ports and LAGs" (p. 594). A real switch may turn that port on again |
| 32 | Operational Mode in `show ptp clock e2e-transparent` is Enabled only for a port with a link | The example shows Enabled as Configured Mode and Disabled as Operational Mode for all ports, without a reason (p. 595) |
| 33 | PTP messages to 224.0.1.129 are filtered by IGMP snooping like any other group (604, 606) | Follows from p. 768, which excepts only 224.0.0.x. PTP is not named there |
| 34 | The default queue for each DSCP value (0 to 7 in queue 1, 8 to 23 in 0, 24 to 31 in 1, 32 to 47 in 2, 48 to 63 in 3), and queue 1 for packets without a trusted mark (702 to 706) | The manual gives no table. Only one thing matters for the missions: DSCP 34 and 46 are not in queue 5 or 6 by default |
| 35 | `dante vlan <vlan>` sets the ports that are in the VLAN at that moment, not ports that join later (703, 706). **The story of 703 depends on this** | "configures ... for all member ports of a particular VLAN" (p. 1289). It does not say what happens to a port that joins later |
| 36 | A new M4250 has no queue with strict priority (702) | "restores the default weighted scheduler mode" (p. 1292). A factory configuration may differ |
| 37 | `dot1as` and `ptp clock e2e-transparent` refuse each other with a message (705) | They are "mutually exclusive" (p. 572, 885). The reaction of a real switch is not described |
| 38 | `dot1as` in Config mode is enough, and all ports take part (705) | p. 887 has only the global form. The table on p. 894 shows a mode for each port |
| 39 | The VLAN for AVB must be on the ports and uplinks by hand (705) | The default VLAN for AVB streams is 2 (p. 913). Whether the switch adds it to the ports by itself, for example with MVRP, is not checked |
| 40 | An M4250 can need a licence or a special firmware for AVB | Not found in the CLI manual. Check the data sheet |
| 41 | Two ends with different speed settings still have a link, at the slower speed (802, 806) | The manual does not say (p. 485). On real 10G SFP+ links, different settings often mean no link at all. The debrief of 802 says so |
| 42 | `speed auto` on an SFP+ port gives 10G with a 10G module (802, 806) | Auto-negotiation is the default (p. 485). Which speeds an SFP+ port takes depends on the module and the model |
| 43 | A device that needs more power than is left goes dark, and the switch gives power again in the order of the priorities (805, 806) | p. 1477 describes only a new device on a port with a higher priority. What happens when devices that are already on need more power is not described |
| 44 | A device with a smaller need may still start when a bigger one did not fit (805, 806) | Not in the manual |
| 45 | `show poe port info` shows Other Fault and Power Denied for a port without enough power (805, 806) | Only "Power Denied Counter" is in the example (p. 1484). The words in the table are a guess |
| 46 | The names Critical, High and Medium in `show poe port configuration` | Only "Low" is in the example (p. 1482) |
| 47 | The lines of `show logging buffered`: severity, time, name and text, such as "Link Down: 0/4" (905) | The manual gives only the names of the heading fields (p. 305). The layout of a line, the texts and the severity 5 for a link change are a guess |
| 48 | `write memory` answers "Configuration Saved!" and asks nothing. `reload` and `copy` also ask nothing (901, 902, 906) | A real switch asks for a confirmation, except with `write memory confirm` (p. 331). The text of the answer is not in the manual |
| 49 | The backup of a switch is a file, and it counts only after it is copied to startup-config and the switch restarts (902, 906) | The copies are in the table (p. 316, 317). `reload` "uses the stored configuration" (p. 331) |
| 50 | The order of the lines in `show running-config` | From the example (p. 289), but the game shows fewer lines, and only settings that it knows |
| 51 | The control page, the profiles Video and Control and what they set (904, 906) are made for this game | The CLI manual has no command for network profiles. That the AV web page has templates with ports, VLAN and name is in the [Dante guide](https://www.downloads.netgear.com/files/GDC/Managed_Switches/Documents/Configuring-Dante.pdf). Which settings each template writes is not confirmed |
| 52 | A community `public` with write access on the switch (905) | Made up for the story. It is not said to be a default |
| 53 | Words in `show switch` that the manual's example does not show: `Oper Stby` for the standby, `Unassigned` and `0.0.0.0` for a missing unit (1004, 1005) | `Mgmt Sw`, `Stack Mbr` and the columns are in the example (p. 40), `Not Present` in the list of states |
| 54 | A unit without a way to the manager is `Not Present`, but its own ports keep working (1004) | Not in the manual. On a real stack, that unit may restart, or become the manager of its own small stack |
| 55 | When the manager fails, the other units keep sending without a break (1005) | The manual says "at most a subsecond interruption" with nonstop forwarding (p. 53), which is on by default where the hardware supports it (p. 54). The game shows no break at all |
| 56 | The unit with the lowest number becomes the next manager, and the old one comes back as a member (1005) | The manual has a priority and a standby that you can set (p. 30, 31). Which unit wins with the defaults is not there |
| 57 | `cablestatus` says `Normal` for a cable that damages some frames (1002) | The manual lists the four results (p. 427), not how good the test is. That such a cable can pass comes from general experience |
| 58 | The two stack ports of each unit, 0/9 and 0/10, and the speed in `show stack-port` (1004 to 1006) | Made up. The real ports and speeds depend on the model |
| 59 | Where `no poe`, `green-mode eee`, `classofservice trust` and `cos-queue strict` stand in `show running-config` (Lab) | The commands are real. Their place and order in the output are a guess |

Some settings are **on by default** on a real switch, and the missions say that they are off: IGMP Plus (p. 778), fast leave auto-assignment (p. 771), Auto-Trunk (p. 539), Auto-LAG (p. 669), proxy ARP (p. 920, mission 502), broadcast storm control (p. 655) and the PTP transparent clock (p. 594, missions 602, 603 and 606). With them on, several of these faults would not happen in the first place.

The manual disagrees with itself in two places:

- **Membership interval:** the default is given as 260 seconds (p. 772), but the `show igmpsnooping 1` example shows 600 (p. 781). The game uses 260 for a new VLAN. Mission 302 sets 600 itself, which is inside the allowed range of 2 to 3600.
- **Max response time:** the default is given as 600, with an allowed range of 1 to 300 (p. 772). The game uses 120, as in the example.

## 2. Confirmed in the manual

| Point | Page |
|---|---|
| With snooping on, multicast nobody asked for is filtered on that VLAN, except 224.0.0.x. **Mission 302 depends on this** | 768 |
| Without fresh membership reports, the switch stops sending to that port. **Mission 302 depends on this** | 785 |
| A querier does nothing on a VLAN where snooping is off | 786 |
| Query interval is 60 seconds by default | 787 |
| `set igmp <vlan>`, `set igmp querier <vlan>` and their `no` forms, in VLAN mode | 768, 769, 786 |
| `set igmp querier`, `no set igmp querier`, `set igmp querier address <ip>`, in Config mode | 786 |
| `enable`, `configure`, `vlan database`, `exit`, Ctrl-Z, and the prompts | 20, 23 |
| `interface 0/2` and `interface 0/2-0/4`. There is no `interface range` | 23 |
| `shutdown`, `no shutdown` | 484 |
| `set igmp fast-leave` and its `no` form on a port, and with a VLAN number in VLAN mode. Use it only where one host is connected to each port. **Missions 303 and 304 depend on this** | 770 |
| After a leave, a switch without fast leave waits for the max response time before it removes the port. **Mission 303 depends on this** | 789 |
| `set igmp`, `no set igmp` in Config mode | 768, 769 |
| `vlan participation exclude`, `no vlan pvid`, `no vlan tagging` | 543, 551 |
| `ping <ip>` at the `>` and `#` prompts, with an example of a timeout | 327, 329 |
| `show interface <port>`, with received and transmitted rates in Mbps | 261, 262 |
| `vlan participation include`, `vlan pvid`, `vlan tagging`, in Interface mode | 543, 550, 551 |
| `poe`, `no poe`, on a port | 1472 |
| `poe power limit user-defined <mW>`, from 3000 to 32000 on the M4250, `class-based`, and `no poe power limit`. **Mission 104 depends on this** | 1473 to 1475 |
| `poe reset` | 1478 |
| `show poe port info all` and for one port, at the `>` and `#` prompts. **Missions 104 and 105 depend on this** | 1482, 1483 |
| `show lldp remote-device all`, with its columns. **Mission 105 depends on this** | 827, 828 |
| `description <text>` on a port, `show port description <port>` | 483, 489 |
| `vlan name <vlan> <name>`, in VLAN mode | 543 |
| `show version`, in privileged mode | 260 |
| `show` works from every configuration mode. At the `>` prompt only some of them do, such as `show vlan <vlan>` | 14, 553 |
| `\| include "text"`, ignoring capital letters | 15, 253 |
| Short forms, Tab and `?` | 15, 17 |
| `spanning-tree`, `no spanning-tree`, on by default, in Config mode. **Mission 401 depends on this** | 496, 497 |
| `spanning-tree mst priority 0 <value>` and its `no` form, default 32768, rounded down to a step of 4096. **Mission 402 depends on this** | 507, 508 |
| `spanning-tree bpduguard` for the whole switch, off by default, and `spanning-tree edgeport` on a port. **Mission 403 depends on this** | 500, 503 |
| `no shutdown` brings back a port that was turned off by an error | 866 |
| `show spanning-tree`, `show spanning-tree summary` and `show spanning-tree mst port summary 0 all`, at the `>` and `#` prompts | 517, 529, 532 |
| `show interfaces status err-disabled`, with `bpduguard` as a reason | 868 |
| `interface lag 1` | 20 |
| `addport` and `deleteport` on a port or a range of ports. **Missions 404 and 406 depend on this** | 674, 675 |
| `port-channel static` and its `no` form, on the LAG. **Mission 405 depends on this** | 683 |
| `show port-channel all`, with its columns. A member port shows `PC Mbr` in `show port all` | 693, 486 |
| `ip routing`, `vlan routing`, `routing`, `interface vlan <vlan>`, `ip address <ip> <mask>` or `/24`. **Missions 501 and 506 depend on this** | 929, 977, 928, 979, 930 |
| `service dhcp`, off by default. `ip dhcp pool`, `network`, `default-router`, `dns-server`, `lease`, `ip dhcp excluded-address`. **Mission 503 depends on this** | 361, 349 to 359 |
| `ip helper enable`, off by default. `ip helper-address <server> dhcp`, for one interface or for all. The relay sends to a server that is not an address of the switch itself. **Missions 504 and 506 depend on this** | 1019 to 1023 |
| `ip multicast`, `ip pim dense`, `ip pim`, `ip igmp`, all off by default. **Missions 505 and 506 depend on this** | 1382, 1395, 1396, 1415 |
| Layout of `show ip route`, `show ip interface brief`, `show ip pim` and `show ip helper-address` | 951, 948, 1406, 1024 |
| `ptp clock e2e-transparent` and its `no` form, in Config mode and on a port, on by default. All M4250 and M4350 models have it. **Missions 602, 603 and 606 depend on this** | 572, 594, 595 |
| `show ptp clock e2e-transparent`, with an example of its layout | 595 |
| Boundary clocks (`ptp domain` and its settings) exist only on some M4350 models, so the game does not have them | 572, 573 |
| `dante`: query interval 30, DSCP 46 and 48 to queue 5, 56 to queue 6. `dante vlan <vlan>`: trust ip-dscp, and strict priority for queues 5 and 6. **Missions 702 to 704 and 706 depend on this** | 1288, 1289 |
| `classofservice ip-dscp-mapping`, `classofservice trust` (default dot1p), `cos-queue strict`, queues 0 to 7 on M4250. **Missions 702 to 704 and 706 depend on this** | 1287 to 1292 |
| `green-mode eee`, on a port, off by default. **Missions 701 and 706 depend on this** | 445 |
| `dot1as`, `msrp` for the switch and for a port, all off by default. AVB and the PTP transparent clock exclude each other. **Mission 705 depends on this** | 885, 887, 910 |
| Layout of `show green-mode`, `show dot1as summary`, `show msrp summary` and `show msrp interface summary`: the manual has an example of each | 448, 449, 892, 915 |
| The prompts `(Interface vlan 40)#` and `(Config-dhcp-pool)#` | 20 to 22 |
| Layout of `show igmpsnooping <vlan>`, `show igmpsnooping fast-leave`, `show igmpsnooping group` (with its Timeout column) and `show port all`: the manual has an example of each | 781, 782, 783, 487 |
| `speed auto`, `speed {10G, 1000, 100} full-duplex` | 485 |
| `poe priority {crit, high, medium, low}`, default low, and the lower port number first | 1477 |
| `poe usagethreshold`, default 90, M4250 form without a unit | 1479 |
| `show poe`, `show poe port configuration` | 1480 to 1482 |
| Stacking is only for the M4350 series, not for the M4250. Units 1 to 8. **Missions 1004 to 1006 depend on this** | 28, 43 |
| When the manager fails, the backup unit takes over with the running configuration, and a LAG should use two or more units. **Mission 1005 depends on this** | 53 |
| `show switch` (layout from the example), `show stack-port` (fields only) | 39, 40, 43 |
| All units need the same firmware, or the stack brings them to the version of the manager | 40, 49 |
| `show interface ethernet <port>` and its error counters, `clear counters <port>`, `clear counters all`. **Missions 1002 and 1006 depend on this** | 264 to 266, 324 |
| `cablestatus <port>`: copper only, and the link can go down during the test | 426, 427 |

## 3. Output with no example in the manual

The manual lists the fields but shows no example, so order, spacing and Enable or Enabled are guesses: `show igmpsnooping`, `show igmpsnooping querier`, `show igmpsnooping querier vlan <vlan>`, `show vlan <vlan>`, `show vlan port`, `show mac-addr-table`, `show classofservice trust`, `show classofservice ip-dscp-mapping`, `show interfaces cos-queue`.

Fields the manual lists and the game leaves out, because it does not simulate them:

- `show version`: serial number, MAC address, boot code and CPLD version, Java plugin, current time
- `show port description`: MAC address and bit offset
- `show ip dhcp global configuration`: everything except Service DHCP
- `show ip dhcp binding`: the lease expiration
- `show ip route`: the line with the default gateway, because the game has none
- `show ip helper-address`: the hit count
- `show ip mcast`: the table size and the number of entries
- `show spanning-tree`: time since the last change, and the number of changes
- `show spanning-tree summary`: configuration name, revision, key and format, and the list of instances
- `show port-channel all`: load balance and the timeouts
- `show interfaces status err-disabled`: the time left is empty, because there is no auto recovery in the game
- `show igmpsnooping`: Multicast Control Frame Count
- `show interface ethernet <port>`: everything except the MAC errors, their parts, and the time since the counters were cleared. All damaged frames count as FCS errors
- `show interface <port>`: everything except the two rates, and in 1002 and 1006 the packets with errors and the time since the counters were cleared. The manual's own example does not show the rates, only its list of fields does
- `show interfaces cos-queue`: the WRED decay exponent
- `show green-mode`: power consumption and energy saving, and the LPI and LLDP features
- `show dot1as summary`: everything about the best clock and the local clock
- `show msrp interface summary`: the column Boundary
- `show igmpsnooping querier vlan <vlan>`: max response time, election, VLAN address, version of the last querier, and the settings of the whole switch

Fields shown with a fixed value: querier version 1 and timeout 60 (the manual's defaults), `IGMPv2` in the group table, Auto, Link Trap, LACP and Timeout in `show port all`, frame types, filtering, GVRP and priority in `show vlan port`, Interface Index (the port's position), and the ping time. `None` as the last querier address is a guess.

## 4. Simplifications in the traffic model

These are choices, not claims about the switch. Later missions rely on them.

| Topic | In the game | Used by |
|---|---|---|
| Joins between switches | Every snooping switch in the VLAN learns a join, without needing a querier or router port | 305, 306 |
| Traffic towards the querier | Streams are not sent to the querier's port as extra load | 306 |
| Leave without fast leave | The switch keeps sending for up to Max Response Time (120 s) | 303, 304 |
| Fast leave | On if either the VLAN or the port has it. In the manual the port wins over the VLAN (p. 771). The game has auto-assignment off | 303, 304 |
| Querier version | Not simulated. The manual's default is 1, and fast leave needs IGMPv2 (p. 770) | 303 |
| Snooping per port | `set igmp interfacemode` is not in the game yet | none |
| Two devices on one port | The unmanaged switch between them passes everything on and adds no delay or limit of its own | 304, 306 |
| Tags and devices | A port that tags a VLAN does not work for a normal device in that VLAN | 201 to 205 |
| PoE limit of a port | In 104 and 105, only the limit of each port counts, not the total of the switch. Voltage is always 54 V | 104, 105 |
| LLDP | Only switches send it, and it is on. On a real port, sending is off by default (p. 819) | 105 |
| MAC address table | A device is in the table as soon as it has a link, and never ages out. The switch's own address and addresses behind an uplink are not shown | 102, 105, 202 |
| Overload | A port over its speed breaks up every stream on it | 303, 306 |
| Spanning tree | One tree for all VLANs. It is worked out at once after every change. In missions 101 to 306 there are no loops, and it is not simulated | 401 to 406 |
| A change of the path | A picture that moves to another path stops for 2 seconds. If a LAG only loses a cable, nothing stops | 402, 406 |
| Broadcast storm | A loop in a VLAN fills every port of every switch that it reaches. All pictures break up, and `ping` fails | 401 |
| Path cost | By speed: 20000 for 1 Gbps, 200000 for 100 Mbps. A LAG counts the speed of all its cables | 402, 406 |
| LAG | Two per switch. The cable for a stream follows from the MAC address of the sender and the group | 404, 406 |
| LACP | Works when both ends use it. Its messages, keys and timers are not simulated | 405, 406 |
| Routing | One routing switch per mission, connected networks only. No static routes, no routing protocols, no access lists | 501 to 506 |
| ARP | Not simulated by itself. A ping works when the way there and the way back exist | 501 to 506 |
| DHCP | A device without an address gets one as soon as a server can answer. It keeps it until `renew`, or until its cable is moved. The time of the lease does not count down | 503, 504, 506 |
| IP address of a display | Without an address, a display cannot ask for video. This matters only in missions with routing | 506 |
| PIM | Dense mode only, between the VLANs of one switch, without flood and prune. The encoders are on the routing switch, so snooping switches in between do not matter | 505, 506 |
| IGMP on a routing interface | Acts as a querier for that VLAN, every 60 seconds. The default in the manual is 125 seconds (p. 1415 to 1417) | 505, 506 |
| PTP: choosing the leader | Priority 1, then the class, then the MAC address. Accuracy, variance and priority 2 are left out. A new leader is chosen at once, without the timeout of the Announce messages | 601 to 606 |
| PTP: the size of the error | A switch without correction adds 0.3 microseconds when the port is idle, and up to 12 more when it is full. A corrected one adds 0.02. These numbers are made up to show the effect | 602, 603, 606 |
| PTP: when sound clicks | At once, when a speaker and its mixer follow different clocks, or when one of them is off by more than 1 microsecond. Real devices have their own limits, and two free clocks need some time to drift apart | 601 to 606 |
| PTP: a poor clock | A laptop or a stage box that leads adds an error of 3 or 4 microseconds for everybody. A made-up number | 601, 606 |
| PTP: version | Version 2 only. Dante by itself uses version 1, with other groups, and the transparent clock does not help it | 601 to 606 |
| Sound | Unicast from the mixer to each speaker. It needs a way at layer 2, and uses no bandwidth in the game | 601 to 606 |
| `setclock` | A command of the game. On real devices, the priority and the domain are set in the app of the device, if it lets you | 601, 605, 606 |
| Dante and AES67: when sound clicks | At once, when a port on the way is at least 90% full and does not serve sound and clock first, or when a port on the way uses EEE. Higher weights without strict priority do not help in the game | 701 to 706 |
| Dante and AES67: the clock | PTP errors are not worked out in these missions. The clock only needs the right queue, like the sound | 701 to 706 |
| Dante and AES67: the packets | Unicast from the sender to each speaker, also for AES67, which is usually multicast. They use no bandwidth in the game | 701 to 706 |
| EEE | A port with the setting always disturbs the sound. On a real link, both ends must support EEE | 701, 706 |
| Copy jobs | A copy takes all the room that is left at 940 Mbps, in one direction. It never slows down the sound that goes first | 702 to 706 |
| AVB | A stream plays when every switch has 802.1AS and MSRP on, and both ports of the way too. The limit of 75% is not simulated, and the clock has no leader | 705 |
| `sounds` | A command of the game. Real apps show the DSCP marks in their documentation, not in a list | 701 to 706 |
| Speed of a link | The slower end counts. 1G ports cannot be set above 1000 | 801, 802, 806 |
| `patch` | A command of the game. It moves one end of the cable between two switches, and brings the right SFP+ module | 801, 802, 804, 806 |
| Too many streams | Every stream on a port above its speed breaks up at once. The headroom of about 25% in the texts is a planning rule, not a limit of the game | 801 to 806 |
| PoE budget | Worked out again at once after every change: highest priority first, then the lower port number, until the threshold is reached. The other PoE missions (104, 105) have no budget | 805, 806 |
| NDI: finding | mDNS works inside one VLAN, also when snooping is on. A source with a server does not answer mDNS. A receiver that loses its source loses the picture at once. On real devices, a running picture often continues | 803, 806 |
| NDI: sending | One unicast copy for each receiver, at a fixed bit rate, or one multicast stream. The game does not simulate the return traffic, such as tally and control | 803, 804, 806 |
| `ndi` and `setndi` | Commands of the game. On real devices, these settings are in the app or on the web page of the device | 803, 804, 806 |
| Untagged frames from a device | They enter the port's PVID, but only if the port is a member of that VLAN | 202, 306 |
| Restart | Takes 90 seconds, and all ports of the switch are down in that time. A real switch usually takes longer. The log in memory starts empty | 901 to 906 |
| Damaged cables | A bad cable breaks up every picture that crosses it, and adds 7 damaged frames per second at the end that receives. A switch does not see damage on the way to a screen | 1002, 1006 |
| Counters | Nobody has cleared them for 40 days at the start of a mission | 1002, 1006 |
| Stack | Units find each other at once, and a unit that is turned on works at once. Real units need a few minutes. The stack cables are never full. Priority, `standby`, `member` and firmware are not simulated | 1004 to 1006 |
| `unit`, `newcable`, and `pull`, `plug` and `patch` on a stack | Commands of the game | 1002, 1004 to 1006 |
| The lab: tickets | Faults are made with commands of this simulator, and saved. The check looks ten minutes ahead. `check`, and `pull` and `plug` for the cable of a device, are commands of the game | Lab |
| The lab: map | The map sees every link at once, and marks devices with a problem. A real network has no such map without a monitoring system. The lines that move show the way of one stream, not single packets | Lab |
| The lab: a new cable or a repaired path | The picture returns at the next question of the querier, at most one minute later | Lab |

## 5. Wording that is the game's own

Error messages ("is not in this simulator", "That needs more", "could be") are not copies of the switch's messages. The manual lists the real ones on p. 16.

## Lectures: Part 2, and PTP in Part 3

What the lectures say about M4250 switches, with the page in the NETGEAR manual named above:

| Statement | Page |
|---|---|
| STP is on by default for the switch, its ports and LAGs | 496 |
| RSTP is the default mode | 505 |
| Bridge priority is 32768 by default, and is set in steps of 4096 | 507, 508 |
| BPDU guard is off by default. `spanning-tree edgeport` lets a port forward without delay | 500, 503 |
| A LAG is also called a port-channel. VLANs belong on the LAG | 669 |
| MLAG is called VPC, and works only on certain M4350 models | 697 |
| The hash of a LAG can use different address fields | 686, 687 |
| A port trusts 802.1p (`dot1p`) by default | 1289, 1290 |
| Broadcast storm control is on by default | 655 |
| Sending LLDP is off by default on a port | 819 |
| `write memory` saves the configuration | 331 |
| M4250 switches have an end-to-end PTP transparent clock, for the switch and for each port | 594 |
| Boundary clocks: some M4350 models, not the M4250 | 572 |

Not settled:

- **PTP lectures.** How PTP, the BMCA, domains, versions and the correction field work, the group 224.0.1.129, and what Dante and AES67 use, come from general knowledge of IEEE 1588. They were not checked against a document. The manual confirms only that a lower priority 1 and then a lower priority 2 win (p. 578, 579).
- **Dante, AES67 and AVB lectures.** Checked on the web in December 2026:
  - DSCP marks of Dante, clock 56 and sound 46: [Audinate](https://audinate.com/faq/how-does-dante-use-dscp-diffserv-priority-values-when-configuring-qos). Audinate says there that Dante software for computers does not mark its packets.
  - DSCP marks of AES67, clock 46 and sound 34: [Shure](https://service.shure.com/articles/en_US/Knowledge/QOS-In-Depth), [Q-SYS](https://help.qsys.com/Content/Networking/QoS.htm). The marks can be different on some devices.
  - No EEE with Dante: [Audinate](https://www.audinate.com/learning/faqs/can-i-use-eee-energy-efficient-ethernet-or-green-ethernet-in-my-dante-network).
  - Latency of 1 ms by default, enough for up to 10 hops: [Audinate](https://dev.audinate.com/GA/dante-controller/userguide/webhelp/content/latency.htm).
  - AVB books up to 75% of a link: [Luminex](https://support.luminex.be/portal/en/kb/articles/avb-terms-and-definitions), and the default of 75 for class A in the manual (p. 914). Milan as rules on top of AVB: [Meyer Sound](https://docs.meyersound.com/products/en/avb-and-milan-overview.html).
  - Not confirmed by a source: that a switch without AVB on the way means no sound at all. It follows from how MSRP books on each switch.
- **Video, NDI and PoE lectures.** Checked on the web in December 2026:
  - NDI for 4K at 60 frames per second: up to about 250 Mbps, and each unicast receiver gets its own copy: [NDI](https://docs.ndi.video/all/developing-with-ndi/ndi-certified/certification-process/testing-methods/network-switch). Full HD at about 125 Mbps, and 250 to 300 for 4K: [NDI community](https://community.ndi.video/course/view.php?id=36). Other sources give 100 to 150 for Full HD.
  - mDNS uses 224.0.0.251 and stays in the local network, and a source with a discovery server does not answer mDNS: [NDI, mDNS](https://docs.ndi.video/all/getting-started/white-paper/discovery-and-registration/mdns), [NDI, discovery](https://docs.ndi.video/all/getting-started/white-paper/discovery-and-registration/discovery-service).
  - Multicast NDI needs IGMP snooping and a querier: [NDI, multicast](https://docs.ndi.video/all/getting-started/white-paper/multicast).
  - 4K60 on 10G systems needs only light compression: [Christie](https://christiedigital.com:443/globalassets/help-center/whitepapers/documents/uncompromised-av-over-ip-experience.pdf). That 1G systems use between 400 and 700 Mbps for one stream is an example, not a value from a source.
  - PoE standards, 15.4, 30, 60 and 90 W at the switch: [NETGEAR](https://kb.netgear.com/209/What-is-PoE-Power-over-Ethernet).
  - The budgets of 110 W and 65 W in the missions are made up. They are not the values of a real model.
  - Not from a source: planning a link to about three quarters. It is a common habit.
- **Change control, profiles and monitoring lectures.** Severities 0 to 7, port 514 and the default severity 2 for a logging host are in the manual (p. 297, 300). SNMP trap port 162 is there too (p. 165). Checked on the web in December 2026: severities in [RFC 5424](https://datatracker.ietf.org/doc/html/rfc5424), profile templates in [NETGEAR's overview](https://kb.netgear.com/000070430/Overview-of-preconfigured-AV-profile-templates). Polling, traps, SNMP version 3 and the advice about change control come from general knowledge.
- **Stacking, silent failures and show day lectures.** Which models stack, the manager ("primary management unit"), the standby, nonstop forwarding and firmware come from the manual (p. 28 to 55), and so does a LAG over two or more units (p. 53). That a stack should be a ring, the length of a soak test, known good parts, the change freeze and escalation after ten minutes are common practice, not from a source.
- **Default type of a new LAG.** Page 683 says in its text that a new port-channel is static, and lists "Default: Disabled" for static mode right below. The lecture only says to check the type.
- **General facts** (how STP, RSTP, LACP, OSPF, NAT, QoS and Wi-Fi work) come from general knowledge. STP timers, RSTP port states, one flow per LAG member, DSCP and CoS ranges, longest prefix match and the 2.4 GHz channels were also checked against vendor documentation. The rest was not.
- **Recovery time of RSTP** ("often less than a second, up to a few seconds") depends on the network.
