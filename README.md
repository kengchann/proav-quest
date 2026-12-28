# ProAV Quest

A free, game-like way to learn ProAV networking on a simulated switch.

**Play: https://kengchann.github.io/proav-quest/** (phone or PC). 42 short lectures that start from zero, as a talk between King, who asks, and Carol, who explains; pause one to move the packets yourself (how data travels, frames and packets, OSI model, IP addresses, VLANs, STP, LAG, routing, QoS, security, then multicast, IGMP, PTP clocks, Dante, AES67, AVB, NDI and PoE planning for ProAV, and change control, network profiles, monitoring and show day), then fifty-eight missions on a simulated switch, in ten chapters: ports and power, VLANs, multicast video, spanning tree and LAGs, routing with DHCP and PIM, PTP clocks for sound, Dante, AES67, AVB and QoS, a video wall with 10G uplinks, NDI and the PoE budget, a control room with backups, network profiles, logs and SNMP, and a show day with damaged cables, stacks and silent faults. The Lab is for free practice: three networks on a live map, where you pull cables and change settings, or solve random trouble tickets with hidden faults. Progress saves in your own browser.

Unofficial study project. Not affiliated with or endorsed by NETGEAR. The switch is simulated for learning: check the CLI manual before changing a live network. Finishing the game gives no certification.

Needs Node 20 or newer. There is nothing to install.

    npm run dev      play at http://localhost:4302
    npm run build    write dist/index.html, and the voices to dist/audio
    npm test         run the checks

- `docs/REUSE.md`: what comes from Port Nimbus
- `docs/VERIFY.md`: what still has to be checked on a real switch

## The voices

The lectures are recorded in advance, one file for each lecture in `src/audio`, with a free computer voice: [Kokoro](https://github.com/hexgrad/kokoro) (Apache 2.0), through [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) (MIT). King and Carol are not real people. After a change in the text of a lecture, `npm test` names it, and `scripts/record.py` records it again. In a lecture, King says the lines that start with `King: `.
