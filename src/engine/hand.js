// Facts and small sums for moving the packets of a paused lecture by hand.

// What a device does, in one or two sentences.
export const INFO = {
  laptop: 'A host: it sends and receives data on the network.',
  phone: 'A host. A phone normally joins the network over Wi-Fi.',
  server: 'A host that gives something to other hosts, such as files, names or addresses.',
  switch: 'It connects the devices inside one network. It reads the MAC address in each frame, and sends the frame out of the right port.',
  router: 'It connects one network to another. It reads the IP address in each packet, and packs the packet into a new frame.',
  ap: 'An access point. It joins the wireless hosts to the network with cables.',
  cloud: 'All the networks outside. Your router leads there.',
  encoder: 'It turns a video signal into packets, and sends them over the network.',
  decoder: 'It takes the packets from the network, and turns them back into a picture.',
  display: 'It shows the picture. It is a host too, when it has its own network port.',
  camera: 'It sends its picture over the network. Many cameras get their power from the switch, on the same cable.',
  speaker: 'It takes sound from the network, and plays it in time with its clock.',
  mixer: 'It turns sound into packets, and sends them over the network.',
  clock: 'It gives the time that other devices follow.'
};
// Some devices have a special job in a lecture. Then their name says more than their kind.
const JOBS = {
  Firewall: 'It compares traffic with a list of rules, and blocks what is not allowed.',
  Gateway: 'The door to other networks. Hosts send it everything that is not for their own subnet.',
  'Layer 3 switch': 'A switch that can also route. It has an IP address in each VLAN, and it passes packets from one VLAN to another.',
  'Root bridge': 'The switch in the centre of the spanning tree. It has the lowest bridge ID.',
  Querier: 'It asks the whole VLAN regularly: which groups do you still want?',
  'Transparent clock': 'A switch that measures how long a PTP message stays inside it, and writes that time into the message.',
  'Boundary clock': 'A switch that follows the grandmaster itself, and leads the devices behind it.',
  Grandmaster: 'The clock that leads. All others follow it.',
  'DHCP server': 'It gives each new host an IP address, a subnet mask and a gateway.',
  'DNS server': 'It knows which IP address belongs to a name.',
  'Discovery server': 'NDI sources register here, and receivers ask here for the list.',
  'Syslog server': 'It collects the log messages of all switches in one place.',
  Monitoring: 'It asks each switch for its numbers, again and again, and warns you.',
  'Unit 1': 'The first switch in a stack. At the start, it is the manager: it holds the configuration for all units.',
  'Unit 2': 'The second switch in a stack. Its ports begin with 2.',
  'Unit 3': 'The third switch in a stack. Its ports begin with 3.',
  Running: 'The running configuration. It works right now, but it is only in memory.',
  Startup: 'The startup configuration. It is a file, and the switch reads it when it starts.',
  'Live sound': 'It sends its sound over the network. Sound is small, but it cannot wait.',
  'Home router': 'A router that somebody brought from home. Here, it gives out wrong IP addresses.'
};
export const aboutDevice = (kind, name) => JOBS[name] || INFO[kind];
// What is on the way. The first line that fits the label counts.
export const CARGO = [
  [/^frame/, 'A frame. In front it has MAC addresses, for this one network. Inside it is the packet, and at the end a check for damage.'],
  [/^packets?$/, 'A packet: data with an IP header. Its IP addresses stay the same all the way. In each network it travels inside a new frame.'],
  [/^untagged/, 'A frame without a tag. The switch puts it in the VLAN that belongs to the port: the PVID.'],
  [/^(tag|VLAN) \d+$/, 'The tag in a frame. It carries the VLAN number, so that the next switch knows where the frame belongs.'],
  [/^BPDU/, 'A BPDU. With these small messages, the switches choose the root bridge and find loops.'],
  [/^LACP/, 'With LACP messages, both sides check that their links really belong together.'],
  [/^join/, 'A decoder says: I want this group. The proper name is IGMP membership report.'],
  [/^leave/, 'A decoder says: I do not want this group any more.'],
  [/^query/, 'The querier asks: which groups do you still want?'],
  [/^report/, 'The answer to a query: I still want this group. It starts the timer again.'],
  [/^who has/, 'An ARP request. It is a broadcast, so everybody in the network gets it.'],
  [/^broadcast/, 'A frame for everybody. A switch sends it out of every port except the one it came from.'],
  [/^SYN|^ACK/, 'A step of the TCP handshake: SYN, SYN-ACK, ACK.'],
  [/^ping/, 'A small test message. The other side should answer it.'],
  [/^(stream|video)/, 'Video on the network: many packets, one after the other, without a break.'],
  [/^power/, 'Electric power on the network cable: PoE.'],
  [/^(Discover|Offer|Request|Acknowledge)$/, 'A step of DHCP: Discover, Offer, Request, Acknowledge.'],
  [/^Announce/, 'A clock tells the others how good it is. So all of them can choose the same grandmaster.']
];
// [{ turn, at }]: every place where a label reaches a device. "hops" is the longest way in each turn.
export const stepsOf = hops => hops.flatMap((n, turn) => Array.from({ length: n }, (_, i) => ({ turn, at: i + 1 })));
// "frame: Laptop → Switch". Labels that go to several devices at the same moment are counted.
export function stepText(flows, step) {
  const now = flows.filter(f => f.turn === step.turn && f.legs.length >= step.at), ways = new Map();
  for (const f of now) { const key = f.text + ': ' + f.names[step.at - 1]; ways.set(key, [...(ways.get(key) || []), f.names[step.at]]); }
  return [...ways].map(([k, to]) => { const all = [...new Set(to)]; return k + ' → ' + (all.length < 3 ? all.join(' and ') : all.length + ' devices'); }).join('. ');
}
