// Commands that belong to the game, not to a switch. They work in every mode and must be typed in full.
import { clockText } from '../state.js';
import { activeMembers, newDrill } from '../tree.js';
import { evaluate, moveEndpoint, changeSource, hasLink } from '../traffic.js';

const LOOKS = { ok: 'playing', degraded: 'breaking up', flooding: 'playing' };
export const looks = (status, had) => LOOKS[status] || (had ? 'FROZEN' : 'no picture');
export function duration(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return [h && h + ' h', m && m + ' min', s && s + ' s'].filter(Boolean).join(' ') || '0 s';
}
// The cables between switches: pull one out, or put it back.
const cable = (lab, port, out) => {
  const { sw } = lab.console;
  if (!lab.tree) return { err: 'In this mission, the cables between the switches stay where they are.' };
  const link = lab.links.find(l => [l.a, l.b].some(e => e[0] === sw && e[1] === port) && (l.from === undefined || lab.now >= l.from));
  if (!link) return { err: 'No cable to another switch on port ' + port + ' of ' + sw + '.' };
  if (!!link.out === out) return { err: 'That cable is already ' + (out ? 'out.' : 'in.') };
  const far = link.a[0] === sw && link.a[1] === port ? link.b : link.a, { lag } = lab.switches[sw].ports[port];
  if (out) lab.drill = { at: lab.now, lag: !!lag && activeMembers(lab, sw, lag).includes(port) };
  else if (lab.drill.at !== null && lab.now - lab.drill.at < 60) lab.drill = newDrill();
  link.out = out;
  return { out: 'The cable from ' + sw + ' port ' + port + ' to ' + far.join(' port ') + ' is ' + (out ? 'out. Put it back with: plug ' + port : 'in again.') };
};
const MAX_WAIT = 4 * 3600;

export const GAME = [
  { words: 'wait <time>', about: 'Let time pass, for example: wait 10m', run: (ctx, [sec]) =>
    sec < 1 || sec > MAX_WAIT ? { err: 'Wait between 1 second and 4 hours, for example: wait 10m' } : { wait: sec } },
  { words: 'streams', about: 'What the audience sees on every display', run: ({ lab }) => {
    const { streams, swamped } = evaluate(lab), others = lab.endpoints.filter(e => e.screen && !e.wants);
    return { out: ['Time ' + clockText(lab),
      ...streams.map(s => { const e = lab.endpoints.find(x => x.name === s.receiver); return s.receiver.padEnd(12) + s.group.padEnd(13) + looks(s.status, e.had); }),
      ...others.map(e => e.name.padEnd(12) + 'no video'.padEnd(13) + (!hasLink(lab, e) ? 'no link' : swamped.includes(e.name) ? 'crawling' : 'working normally'))].join('\n') };
  } },
  { words: 'tune <name> <name>', usage: 'tune <display> <source>', about: 'Change the source of a display, for example: tune DEC-1 ENC-2', run: ({ lab }, [name, source]) => {
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const ep = lab.endpoints.find(e => e.wants && same(e.name, name)), src = lab.endpoints.find(e => e.sends.length && same(e.name, source));
    if (!ep) return { err: 'No display called ' + name + '. Here: ' + lab.endpoints.filter(e => e.wants).map(e => e.name).join(', ') };
    if (!src) return { err: 'No source called ' + source + '. Here: ' + lab.endpoints.filter(e => e.sends.length).map(e => e.name).join(', ') };
    if (ep.wants === src.sends[0].group) return { err: ep.name + ' is already on ' + src.name + '.' };
    changeSource(lab, ep.name, src.sends[0].group);
    return { out: ep.name + ' now asks for ' + src.name + ' (' + src.sends[0].group + ').' };
  } },
  { words: 'connect <name>', about: 'Move the console to another switch', run: ({ lab }, [name]) => {
    const ours = Object.keys(lab.switches).filter(n => !lab.switches[n].guest), sw = ours.find(n => n.toLowerCase() === name.toLowerCase());
    if (!sw) return { err: 'No switch called ' + name + '. Here: ' + ours.join(', ') };
    lab.console = { sw, mode: 'user', ports: [] };
    return { out: 'Console connected to ' + sw + '.' };
  } },
  { words: 'move <name> <port>', about: 'Unplug a device and patch it into a port (the same port restarts its link)', run: ({ lab }, [name, port]) => {
    const ep = lab.endpoints.find(e => e.name.toLowerCase() === name.toLowerCase());
    if (!ep) return { err: 'No device called ' + name + '. Here: ' + lab.endpoints.map(e => e.name).join(', ') };
    if (!lab.switches[ep.sw].ports[port]) return { err: 'There is no port ' + port + ' on ' + ep.sw + '.' };
    const other = lab.endpoints.find(e => e !== ep && e.sw === ep.sw && e.port === port);
    if (other || lab.links.some(l => [l.a, l.b].some(x => x[0] === ep.sw && x[1] === port))) return { err: 'Port ' + port + ' is already in use' + (other ? ' by ' + other.name : '') + '.' };
    moveEndpoint(lab, ep.name, port);
    return { out: ep.name + ' is patched into ' + port + '.' };
  } },
  { words: 'pull <port>', about: 'Unplug a cable between two switches, at the switch you are on', run: ({ lab }, [p]) => cable(lab, p, true) },
  { words: 'plug <port>', about: 'Put that cable back', run: ({ lab }, [p]) => cable(lab, p, false) },
  { words: 'submit <text>', about: 'Answer a goal that asks for one', run: ({ game }, [a]) => game.submit(a) },
  { words: 'hint', about: 'Show the next hint', run: ({ game }) => game.hint() },
  { words: 'lesson', about: 'Watch the lesson again', run: ({ game }) => game.lesson() }
];
