// IP addresses as numbers, and the routing settings of a switch. An empty text means "not set".
const BITS32 = 2 ** 32;
export const ipNum = ip => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0);
export const ipText = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');
export const maskOf = bits => ipText(BITS32 - 2 ** (32 - bits));
export const maskBits = mask => 32 - Math.log2(BITS32 - ipNum(mask));
// The first and the last address of a network: the network address and the broadcast address.
export function rangeOf(ip, mask) { const size = BITS32 - ipNum(mask), low = Math.floor(ipNum(ip) / size) * size; return [low, low + size - 1]; }
export const sameNet = (a, b, mask) => !!a && !!b && !!mask && rangeOf(a, mask)[0] === rangeOf(b, mask)[0];
export const isHost = (ip, mask) => !rangeOf(ip, mask).includes(ipNum(ip));

// The IP side of one VLAN on a routing switch.
export const newFace = () => ({ on: false, ip: '', mask: '', pim: false, igmp: false, helpers: [] });
export const newPool = () => ({ network: '', mask: '', router: '', dns: '', days: 1 });
export function newL3(spec) {
  const { vlans = {}, dhcp = {}, ...rest } = spec;
  return { routing: false, mcast: false, pim: 'none', igmp: false, helper: false, helpers: [], ...rest,
    vlans: Object.fromEntries(Object.entries(vlans).map(([v, f]) => [v, { ...newFace(), ...f }])),
    dhcp: { on: false, excluded: [], ...dhcp, pools: Object.fromEntries(Object.entries(dhcp.pools || {}).map(([n, p]) => [n, { ...newPool(), ...p }])) } };
}
