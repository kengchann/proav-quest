# To verify on a real switch or in the manual

Nothing in this list is confirmed. The game uses a reasonable guess for each and says "simulated" on every page. "Brief" means the point is stated in PROAV-QUEST-BRIEF.md; I did not open the NETGEAR articles or the CLI manual myself.

When you check an item, write down the model, firmware and what you saw, then move it to "Confirmed" at the bottom.

## 1. Check these first: mission 302 depends on them

| # | What the game assumes | If it is wrong |
|---|---|---|
| 1 | With snooping on and IGMP Plus off, multicast that no port has asked for is **dropped**, so a display freezes when its membership runs out | If the switch floods it instead, the displays keep playing and the story of 302 does not happen. The mission would need a different switch setting or a new story |
| 2 | The querier needs **both** `set igmp querier` in Config mode and `set igmp querier <vlan>` in VLAN mode | If one is enough, the game rejects a correct fix. The third hint and the goal check change |
| 3 | The querier has an address already set (10.20.0.1). The game avoids the question of what happens **without** one | Needed before a mission can use a missing address as a fault |
| 4 | The querier sends its first question as soon as it is turned on, and displays answer at once, so pictures return immediately | Real recovery could take up to one query interval, or need a decoder restart |
| 5 | A decoder does not repeat its join by itself. It answers only when asked | If some decoders repeat it, they would not freeze |
| 6 | Query interval is 60 seconds | Any value well under 600 gives the same result, but `show igmpsnooping querier` and the debrief ("every minute") show it |

## 2. Commands used in 302 whose form is not confirmed

| Command | What to check |
|---|---|
| `no set igmp <vlan>`, `no set igmp querier`, `no set igmp querier <vlan>` | That the `no` forms exist and work in the same modes |
| `end` | That it leaves VLAN mode, Config mode and Interface mode |
| `configure`, `enable`, `exit` | Prompts and whether `enable` asks for a password |
| `shutdown`, `no shutdown` | Interface mode wording |
| `show ...` from Config, VLAN and Interface mode | The game only allows `show` at the `>` and `#` prompts. A real switch may allow it elsewhere |
| `show vlan <vlan>` | Exact form |
| `show port all`, `show mac-addr-table` with no VLAN | Exact form |
| `\| include` | That it is supported, and how it treats capital letters |
| Prompts | `(FOH-SW1) >`, `#`, `(Vlan)#`, `(Config)#`, `(Interface 0/1)#` come from the brief |

## 3. Output layout: every `show` command

The values are always taken from the simulated switch. The **labels, columns and order** are my own unless noted.

| Command | Status |
|---|---|
| `show igmpsnooping <vlan>` | Field names come from the brief. Dots, order and units are not confirmed |
| `show igmpsnooping` | Labels are a guess |
| `show igmpsnooping querier` | Labels are a guess. The `<vlan>` form of this command is not in the game yet |
| `show igmpsnooping group` | Columns are a guess. "Seconds left" matters most: 302 uses it as evidence, and a real switch may not show it |
| `show igmpsnooping fast-leave` | Labels are a guess |
| `show vlan`, `show vlan <vlan>`, `show port all`, `show mac-addr-table` | Columns are a guess |

Values shown in 302 that need a check:

- Max Response Time 120 (from the brief's example) and Multicast Router Expiry Time 0
- Report Suppression, Report Flood and Exclude Mrouter all `Disable`
- Fast Leave `Enable` on VLAN 20
- Default group membership interval 600 seconds (brief, citing the M4300 12.x manual). Check that the M4250 matches

## 4. Simplifications in the traffic model

These are choices, not claims about the switch. Later missions rely on them.

| Topic | In the game | Used by |
|---|---|---|
| Joins between switches | Every snooping switch in the VLAN learns a join, without needing a querier or router port | 305, 306 |
| Traffic towards the querier | Streams are not sent to the querier's port as extra load | 306 |
| Leave without fast leave | The switch keeps sending for up to Max Response Time (120 s) | 303, 304 |
| Snooping per port | `set igmp interfacemode` is not in the game yet | 301 |
| Snooping for the whole switch | It is on. There is no command to change it in the game yet | 301 |
| Overload | A port over its speed breaks up every stream on it | 303, 306 |
| Untagged frames from a device | They enter the port's PVID, but only if the port is a member of that VLAN | 202, 306 |

## 5. Wording that is the game's own

Error messages ("is not in this simulator", "That needs more", "could be") are not copies of the switch's messages.

## Confirmed

Nothing yet.
