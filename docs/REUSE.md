# What carries over from Port Nimbus

Stage 1 of the build brief (kept out of the repository). Based on reading `../port-nimbus` at commit `bd1e233`. Line numbers refer to its `index.html` (4,899 lines). That folder is read-only: nothing in it is changed or imported at build time.

## In short

- **About a third of the program carries over**: the shell around the game (header, briefing, lesson player, hints, XP, review, phone keys, saving). It is already free of any framework.
- **The Linux half does not.** Lines 554 to 802, 870 to 3615 and 3731 to 3774 are a filesystem, a bash interpreter, an AWS simulator, Linux tools and a text editor. None of it helps a switch CLI.
- **All content is new.** Lessons, missions, lectures and drills are written from scratch.

The code cannot be copied file for file. Everything shares one global scope and calls each other directly, so each part is lifted, split into modules and freed from Linux assumptions.

## Carry over, with small edits

| Part | Where | What changes |
|---|---|---|
| Page layout: header, briefing, terminal, dialogs, tab bar | 391-543 | New names, no editor, no sign-in button, no Docker line |
| Streak and dates | 822-828 | None |
| Sounds | 830-847 | None |
| Terminal printing, tap an old command to reuse it | 849-868, 4100-4107 | New prompt; drop the colour markers |
| `submit`, wrong answers, exam score, hints | 3777-3847 | Same rules (start 100, hint -15, wrong -10, floor 40, pass 70) |
| Completion dialog and XP | 3808-3829 | Debrief gains "What to ask a real customer" |
| Header, briefing and toasts | 3862-3906, 3918-3922 | New rank names |
| Focus timer | 3923-3933 | None |
| Lesson and lecture player, quiz | 4167-4174, 4479-4598 | Player stays, scene types are new |
| `term`, `list`, `cards`, `flow` scenes | 4207, 4392, 4453, 4462 | `term` needs the switch prompt |
| Daily review | 4599-4720 | None in the logic |
| Phone keys, views, cursor moves | 4746-4870 | New key set: `?`, `/`, `Tab`, `show` |
| Install button and offline helper | 4722-4744, `sw.js` | New names; drop the Firebase and font patterns |

## Needs a redesign, not a copy

| Part | Why |
|---|---|
| **Goal checks** (`checkObj`, 646; `autoCheck`, 3802) | Port Nimbus ticks a goal the first time it is true and never unticks it. Mission 302 starts with working pictures, so "streams ok" would pass at once. Goals here need conditions over time, such as "ok for the whole of a 30-minute wait". |
| **Mission setup** (`applySetup`, 624) | All its missions share one disk. Here each mission owns its own switches, devices and clock, so one mission cannot break another and Reset is exact. |
| **Saving** (3935-3960) | Mixed with account sync. Rewrite as local storage plus export and import, with a check that rejects damaged data. |
| **Unlocking and labels** (806-821) | Port Nimbus labels every id above 100 as a separate course (`101` shows as `L1`). ProAV ids start at 101, so this must go. Test-out is new. |
| **Tab completion** (4083) | Completes file names. Here it completes command words for the current mode. |
| **Drills** (3667-3729) | The idea stays (compare resulting state and output with a model answer). The part that compares disks is replaced by one that compares switches. |
| **Map** (3872) | Same behaviour, new artwork: racks instead of lanterns. |

## Must be new

- Switch state and `show` output rendered from it
- CLI modes, abbreviations, `?`, `| include`
- Traffic model: VLANs, snooping, membership ageing, querier, fast leave, link load
- Simulated clock (`wait`), `streams`, `connect`, `move`
- Lesson scenes `switch`, `flood`, `join`, `querier`, `leave`, `trunk`, `load`
- Build script, content checks and tests. Port Nimbus has none of these.
- Venue artwork and palette

## Leave behind

- Firebase configuration and Google sign-in (3990-4052), Claude account sync (3936-3989), the hot-reload hook (4894)
- Docker lab line, AWS simulator, nano editor, bash interpreter
- All lesson, mission, lecture and drill text

## Things to avoid repeating

1. **Fonts come from Google.** The first offline visit depends on them being cached. ProAV Quest uses system fonts at first, then font files in the repo at stage 7 if wanted.
2. **Content on one 375 KB line** (546). Already solved by the brief's folder layout.
3. **Shared address.** Port Nimbus only deletes caches starting with `nimbus-`, so it will not touch `proavquest-`. ProAV Quest must follow the same rule in return, and use only its own storage key.

## Questions this raised for mission 302

The mission depends on facts about the real switch that I have not confirmed. They will go in `docs/VERIFY.md` in stage 2.

1. **Does the picture really freeze when a membership expires?** It does only if the switch drops multicast that no port has asked for. If it floods it instead, the displays would keep playing. The brief's story assumes it drops. This is the most important one to check.
2. **What must be set for a working querier?** Brief section 4 lists a Config-mode command, a VLAN-mode command and an address. Is the address required, or does the switch fall back to something else?
3. **What does IGMP Plus change?** The brief says to model only what you have confirmed. Mission 302 will state that it is off.
4. **Exact layout of `show igmpsnooping querier` and `... group`.** The field names for `show igmpsnooping <vlan>` are in the brief; the other two are not.
