# ProAV Quest

A free, game-like way to learn ProAV networking on a simulated switch.

**Play: https://kengchann.github.io/proav-quest/** (phone or PC). 39 short lectures that start from zero (how data travels, frames and packets, OSI model, IP addresses, VLANs, STP, LAG, routing, QoS, security, then multicast, IGMP, PTP clocks, Dante, AES67, AVB, NDI and PoE planning for ProAV, and change control, network profiles and monitoring), then fifty-two missions on a simulated switch, in nine chapters: ports and power, VLANs, multicast video, spanning tree and LAGs, routing with DHCP and PIM, PTP clocks for sound, Dante, AES67, AVB and QoS, a video wall with 10G uplinks, NDI and the PoE budget, and a control room with backups, network profiles, logs and SNMP; progress saves in your own browser.

Unofficial study project. Not affiliated with or endorsed by NETGEAR. The switch is simulated for learning: check the CLI manual before changing a live network. Finishing the game gives no certification.

Needs Node 20 or newer. There is nothing to install.

    npm run dev      play at http://localhost:4302
    npm run build    write dist/index.html
    npm test         run the checks

- `docs/REUSE.md`: what comes from Port Nimbus
- `docs/VERIFY.md`: what still has to be checked on a real switch
