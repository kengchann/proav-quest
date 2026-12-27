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
| `vlan participation include`, `vlan pvid`, `vlan tagging`, in Interface mode | 543, 550, 551 |
| `show` works from every mode except the `>` prompt, where only some commands do, such as `show vlan <vlan>` | 14, 553 |
| `\| include "text"`, ignoring capital letters | 15, 253 |
| Short forms, Tab and `?` | 15, 17 |
| Layout of `show igmpsnooping <vlan>`, `show igmpsnooping fast-leave`, `show igmpsnooping group` (with its Timeout column) and `show port all`: the manual has an example of each | 781, 782, 783, 487 |

## 3. Output with no example in the manual

The manual lists the fields but shows no example, so order, spacing and Enable or Enabled are guesses: `show igmpsnooping`, `show igmpsnooping querier`, `show igmpsnooping querier vlan <vlan>`, `show vlan <vlan>`, `show vlan port`, `show mac-addr-table`.

Fields the manual lists and the game leaves out, because it does not simulate them:

- `show igmpsnooping`: Multicast Control Frame Count
- `show igmpsnooping querier vlan <vlan>`: max response time, election, VLAN address, version, last querier, and the settings of the whole switch

Fields shown with a fixed value: querier version 1 and timeout 60 (the manual's defaults), `IGMPv2` in the group table, Auto, Link Trap, LACP and Timeout in `show port all`, frame types, filtering, GVRP and priority in `show vlan port`, and Interface Index (the port's position).

## 4. Simplifications in the traffic model

These are choices, not claims about the switch. Later missions rely on them.

| Topic | In the game | Used by |
|---|---|---|
| Joins between switches | Every snooping switch in the VLAN learns a join, without needing a querier or router port | 305, 306 |
| Traffic towards the querier | Streams are not sent to the querier's port as extra load | 306 |
| Leave without fast leave | The switch keeps sending for up to Max Response Time (120 s) | 303, 304 |
| Fast leave | On if either the VLAN or the port has it. In the manual the port wins over the VLAN, and auto-assignment is on by default (p. 771). The game has auto-assignment off | 303, 304 |
| Querier version | Not simulated. The manual's default is 1, and fast leave needs IGMPv2 (p. 770) | 303 |
| Snooping per port | `set igmp interfacemode` is not in the game yet | 301 |
| Snooping for the whole switch | It is on. There is no command to change it in the game yet | 301 |
| Overload | A port over its speed breaks up every stream on it | 303, 306 |
| Untagged frames from a device | They enter the port's PVID, but only if the port is a member of that VLAN | 202, 306 |

## 5. Wording that is the game's own

Error messages ("is not in this simulator", "That needs more", "could be") are not copies of the switch's messages. The manual lists the real ones on p. 16.
