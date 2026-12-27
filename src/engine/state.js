// Builds the state of one mission: switches, cables, devices and a clock.
// Everything is plain data, so it can be copied, saved and compared.
export const clone = x => JSON.parse(JSON.stringify(x));

// "0/1-0/10" -> ["0/1", ..., "0/10"]. A single port gives a list of one.
export function expandPorts(text) {
  const [a, b] = String(text).split('-');
  if (!b) return [a];
  const cut = p => [p.slice(0, p.lastIndexOf('/') + 1), Number(p.slice(p.lastIndexOf('/') + 1))];
  const [base, from] = cut(a), [base2, to] = cut(b);
  if (base !== base2 || to < from) return [];
  return Array.from({ length: to - from + 1 }, (_, i) => base + (from + i));
}

function makeSwitch(spec) {
  const ports = {};
  for (const name of expandPorts(spec.ports)) {
    ports[name] = { admin: true, speed: spec.speed || 1000, desc: '', pvid: 1, member: [1], tagged: [], fastLeave: false };
  }
  const vlans = { 1: { name: 'default' } };
  for (const [id, name] of Object.entries(spec.vlans || {})) vlans[id] = { name };
  // access: ports that carry one VLAN, untagged
  for (const [id, list] of Object.entries(spec.access || {})) {
    for (const p of list.flatMap(expandPorts)) Object.assign(ports[p], { pvid: Number(id), member: [Number(id)] });
  }
  for (const [p, change] of Object.entries(spec.portConfig || {})) Object.assign(ports[p], clone(change));
  return { name: spec.name, model: spec.model, ports, vlans, igmp: clone(spec.igmp) };
}

export function makeLab(mission) {
  const s = mission.setup;
  const switches = {};
  for (const spec of s.switches) switches[spec.name] = makeSwitch(spec);
  return {
    rev: mission.rev,
    now: 0,                       // seconds since the mission began
    startClock: s.clock || '18:00',
    switches,
    links: clone(s.links || []),  // [{ a: [switch, port], b: [switch, port] }]
    endpoints: s.endpoints.map(e => Object.assign({ sends: [], wants: null, had: false, status: null }, clone(e))),
    memberships: [],              // { sw, vlan, group, port, expires }
    queriers: [],                 // active queriers at the last look, as "switch|vlan"
    nextQuery: null,
    okSince: null,                // when every stream last became ok, or null
    booted: false,
    console: { sw: s.switches[0].name, mode: 'user', ports: [] }
  };
}

export function clockText(lab, at = lab.now) {
  const [h, m] = lab.startClock.split(':').map(Number);
  const t = h * 3600 + m * 60 + at;
  const two = n => String(n).padStart(2, '0');
  return two(Math.floor(t / 3600) % 24) + ':' + two(Math.floor(t / 60) % 60) + ':' + two(t % 60);
}
