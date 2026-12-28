// A stack: several switches that work as one. Only in missions whose switch has "stack" settings.
// The manual: only the M4350 series can stack, not the M4250. Simplifications are in docs/VERIFY.md.
export const unitOf = port => Number(port.split('/')[0]);
export const newStack = spec => ({
  units: Object.fromEntries(spec.units.map(u => [u, { on: true }])),
  // The cables between the stack ports, named after their first end. "out": not plugged in. "bad": it does not work.
  cables: Object.fromEntries(spec.cables.map(c => [c.a, { to: c.b, out: !!c.out, bad: !!c.bad }])),
  manager: spec.units[0]
});
export const newStackDrill = () => ({ at: null, what: '' });

// A port of a unit that is off does nothing. A LAG belongs to the whole stack.
export const unitOn = (sw, port) => !sw.stack || port.startsWith('lag') || !!sw.stack.units[unitOf(port)]?.on;
const cableWorks = (stack, [a, c]) => !c.out && !c.bad && !!stack.units[unitOf(a)]?.on && !!stack.units[unitOf(c.to)]?.on;
const workingCables = stack => Object.entries(stack.cables).filter(x => cableWorks(stack, x)).map(([a, c]) => [a, c.to]);
// Every unit that this unit can reach through the stack cables, itself included.
export function unitsFrom(stack, unit, cables = workingCables(stack)) {
  const seen = [unit];
  for (const u of seen) for (const [a, b] of cables) for (const [x, y] of [[a, b], [b, a]]) if (unitOf(x) === u && !seen.includes(unitOf(y))) seen.push(unitOf(y));
  return seen.sort((x, y) => x - y);
}
export const sameStack = (sw, unit, other) => unitsFrom(sw.stack, unit).includes(other);
// A ring: every unit is on, and any one stack cable may break without cutting a unit off.
export function isRing({ stack }) {
  const all = Object.keys(stack.units), cables = workingCables(stack);
  return all.every(u => stack.units[u].on) && cables.length >= all.length && cables.every((_, i) => unitsFrom(stack, Number(all[0]), cables.filter((_, j) => j !== i)).length === all.length);
}
// If the manager is off, the unit with the lowest number takes over. It stays the manager when the old one comes back.
export function choose(stack) {
  if (!stack.units[stack.manager]?.on) stack.manager = Number(Object.keys(stack.units).find(u => stack.units[u].on) || stack.manager);
}
export const standbyOf = stack => unitsFrom(stack, stack.manager).find(u => u !== stack.manager);
// The cable in a stack port: { key, far, cable }, or null.
export function stackCable(sw, port) {
  for (const [key, cable] of Object.entries(sw.stack?.cables || {})) if (key === port || cable.to === port) return { key, far: key === port ? cable.to : key, cable };
  return null;
}
export const stackPortUp = (sw, port) => { const c = stackCable(sw, port); return !!c && cableWorks(sw.stack, [c.key, c.cable]); };
export const stackPorts = sw => Object.entries(sw.stack.cables).flatMap(([a, c]) => [a, c.to]).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
