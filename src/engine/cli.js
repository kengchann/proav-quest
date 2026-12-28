// The command line: finds the command, handles short forms, "?", Tab and "| include".
import { clone } from './state.js';
import { simulate } from './traffic.js';
import { maskOf } from './ip.js';
import { SEVERITIES } from './control.js';
import { SHOW } from './commands/show.js';
import { CONFIG } from './commands/config.js';
import { GAME } from './commands/game.js';

const SWITCH_CMDS = [...SHOW, ...CONFIG].map(c => ({ ...c, tokens: c.words.split(' ') }));
const GAME_CMDS = GAME.map(c => ({ ...c, tokens: c.words.split(' ') }));
const MODE_NAME = { user: 'user mode (the > prompt)', priv: 'privileged mode (the # prompt)', vlan: 'VLAN mode', config: 'Config mode', if: 'Interface mode', ifvlan: 'VLAN interface mode', pool: 'DHCP pool mode' };
const MODE_HOW = {
  user: 'Type exit until you see the > prompt.', priv: 'Type enable from the > prompt, or exit from a deeper mode.',
  vlan: 'From the # prompt, type vlan database.', config: 'From the # prompt, type configure.', if: 'In Config mode, type interface and a port.',
  ifvlan: 'In Config mode, type interface vlan and a VLAN number.', pool: 'In Config mode, type ip dhcp pool and a name.'
};
// The names for DSCP values: cs1 is 8, af41 is 34, ef is 46.
const DSCP_NAMES = { be: 0, ef: 46, ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map(c => ['cs' + c, c * 8])), ...Object.fromEntries([1, 2, 3, 4].flatMap(c => [1, 2, 3].map(d => ['af' + c + d, c * 8 + d * 2]))) };
const PARAM = {
  '<vlan>': t => /^\d{1,4}$/.test(t) && +t >= 1 && +t <= 4093 ? +t : undefined,
  '<ip>': t => /^\d{1,3}(\.\d{1,3}){3}$/.test(t) && t.split('.').every(n => +n <= 255) ? t : undefined,
  '<mask>': t => {
    const bits = t.match(/^\/(\d{1,2})$/);
    if (bits) return +bits[1] >= 1 && +bits[1] <= 31 ? maskOf(+bits[1]) : undefined;
    return Array.from({ length: 31 }, (_, i) => maskOf(i + 1)).find(m => m === t);
  },
  '<port>': t => /^\d+\/\d+(\/\d+)?$/.test(t) ? t : undefined,
  '<range>': t => /^\d+\/\d+(\/\d+)?(-\d+\/\d+(\/\d+)?)?$/.test(t) ? t : undefined,
  '<time>': t => { const m = t.match(/^(\d{1,5})(s|m|h)$/i); return m ? +m[1] * { s: 1, m: 60, h: 3600 }[m[2].toLowerCase()] : undefined; },
  '<number>': t => /^\d{1,5}$/.test(t) ? +t : undefined,
  '<dscp>': t => { const n = /^\d{1,2}$/.test(t) ? +t : DSCP_NAMES[t.toLowerCase()]; return n <= 63 ? n : undefined; },
  '<sev>': t => /^[0-7]$/.test(t) ? +t : SEVERITIES.includes(t.toLowerCase()) ? SEVERITIES.indexOf(t.toLowerCase()) : undefined,
  '<mw>': t => /^\d{1,6}$/.test(t) ? +t : undefined,
  '<name>': t => t,
  '<text>': t => t
};
const isParam = w => w !== undefined && w[0] === '<';
const PARAM_HELP = { '<vlan>': 'VLAN number, 1 to 4093', '<ip>': 'IP address', '<mask>': 'subnet mask, for example 255.255.255.0 or /24', '<port>': 'port, for example 0/5', '<range>': 'port or ports, for example 0/5 or 0/1-0/4', '<time>': 'time: 30s, 10m or 1h', '<number>': 'number', '<dscp>': 'DSCP value, 0 to 63, or a name such as ef or af41', '<sev>': 'severity, 0 (emergency) to 7 (debug), or its name', '<mw>': 'power in milliwatts, 3000 to 32000', '<name>': 'name', '<text>': 'your answer' };

// Follow the typed words through a list of commands. Short forms work when only one word fits.
function follow(cmds, typed) {
  let live = cmds.map(c => ({ c, args: [] }));
  for (let i = 0; i < typed.length; i++) {
    const t = typed[i], low = t.toLowerCase(), word = x => x.c.tokens[i];
    let next = live.filter(x => word(x) === low && !isParam(word(x)));
    if (!next.length) {
      next = live.filter(x => word(x) && !isParam(word(x)) && word(x).startsWith(low));
      const words = [...new Set(next.map(word))];
      if (words.length > 1) return { live: [], ambiguous: words, at: i };
    }
    if (!next.length) next = live.filter(x => isParam(word(x))).map(x => ({ c: x.c, args: [...x.args, PARAM[word(x)](t)] })).filter(x => x.args.at(-1) !== undefined);
    if (!next.length) return { live: [], bad: i, wanted: [...new Set(live.map(word).filter(Boolean))] };
    live = next;
  }
  return { live, found: live.find(x => x.c.tokens.length === typed.length) };
}
const inMode = mode => SWITCH_CMDS.filter(c => c.modes.includes(mode));

function gameCommand(typed) {
  const cmd = GAME_CMDS.find(c => c.tokens[0] === typed[0].toLowerCase());
  if (!cmd) return null;
  const rest = cmd.tokens.at(-1) === '<text>' && typed.length > 2 ? [typed[0], typed.slice(1).join(' ')] : typed;
  const args = cmd.tokens.slice(1).map((p, i) => rest[i + 1] === undefined ? undefined : PARAM[p](rest[i + 1]));
  if (rest.length !== cmd.tokens.length || args.includes(undefined)) return { usage: 'Use it like this: ' + (cmd.usage || cmd.words) + '\n' + cmd.about };
  return { cmd, args };
}

export function promptOf(lab) {
  const { sw, mode, ports } = lab.console;
  const last = ports.length > 1 ? ports[0] + '-' + ports.at(-1) : ports[0];
  return '(' + sw + ') ' + { user: '>', priv: '#', vlan: '(Vlan)#', config: '(Config)#', ifvlan: '(Interface vlan ' + last + ')#', pool: '(Config-dhcp-pool)#', if: '(Interface ' + last + ')#' }[mode];
}

function nextWords(lab, typed, partial) {
  const { live } = follow(inMode(lab.console.mode), typed), at = typed.length, seen = new Map();
  if (!live.length) return [];
  for (const { c } of live) {
    const w = c.tokens[at];
    if (w && (isParam(w) ? !partial : w.startsWith(partial.toLowerCase())) && !seen.has(w)) seen.set(w, c.tokens.length === at + 1 ? c.about : isParam(w) ? PARAM_HELP[w] : 'more: ' + c.tokens.slice(0, at + 1).join(' ') + ' ?');
  }
  if (!partial && at && live.some(x => x.c.tokens.length === at)) seen.set('<enter>', 'run it as it is');
  return [...seen].sort((a, b) => a[0].localeCompare(b[0]));
}
const showWords = words => words.map(([w, about]) => ('  ' + w.padEnd(19) + ' ' + about).trimEnd()).join('\n');

export function help(lab) {
  return 'Game commands, in any mode:\n' + showWords(GAME_CMDS.map(c => [c.usage || c.words, c.about])) + '\n  man <command>   explain a switch command' +
    '\n\nSwitch commands: type ? to see what works in this mode, or a word and ?, like: show ?\nShort forms work: sh igmp is show igmpsnooping. Tab completes a word.';
}
function man(typed) {
  if (!typed.length) return { err: 'Use it like this: man show igmpsnooping querier' };
  const key = typed.join(' ').toLowerCase();
  const hits = [...SWITCH_CMDS, ...GAME_CMDS].filter(c => (c.words + ' ').startsWith(key + ' '));
  if (!hits.length) return { err: 'No page for "' + key + '". Type ? to see the commands in this mode.' };
  return { out: hits.map(c => c.words + '\n  ' + c.about + (c.modes ? '\n  Works in: ' + (c.modes.length === Object.keys(MODE_NAME).length ? 'every mode' : c.modes.map(m => MODE_NAME[m]).join(', ')) : '')).join('\n') };
}

export function complete(lab, line) {
  const typed = line.split(/\s+/).filter(Boolean), partial = /\s$/.test(line) || !line ? '' : typed.pop();
  let words = nextWords(lab, typed, partial).map(w => w[0]).filter(w => w[0] !== '<');
  if (!typed.length) words = [...new Set([...words, ...[...GAME_CMDS.map(c => c.tokens[0]), 'help', 'man'].filter(w => w.startsWith(partial.toLowerCase()))])];
  if (!words.length) return { line, words };
  let same = words[0];
  for (const w of words) while (!w.startsWith(same)) same = same.slice(0, -1);
  const text = words.length === 1 ? words[0] + ' ' : same.length > partial.length ? same : partial;
  return { line: line.slice(0, line.length - partial.length) + text, words: words.length > 1 ? words : [] };
}

function lookup(lab, typed, line) {
  const res = follow(inMode(lab.console.mode), typed);
  if (res.found) return res.found;
  if (res.ambiguous) return { err: '"' + typed[res.at] + '" could be: ' + res.ambiguous.join(', ') + '. Type more of the word.' };
  if (res.live.length) return { err: 'That needs more. Next:\n' + showWords(nextWords(lab, typed, '')) };
  for (const m of ['priv', 'config', 'vlan', 'if', 'ifvlan', 'pool', 'user']) {
    if (m !== lab.console.mode && follow(inMode(m), typed).found) return { err: 'In this simulator, that command works in ' + MODE_NAME[m] + '. ' + MODE_HOW[m] };
  }
  return { err: '"' + line.trim() + '" is not in this simulator. A real switch may still have it. Type ? to see what works here.' };
}

// Runs one line. Returns the new lab and what to print; never changes the lab it is given.
export function runLine(before, line, game) {
  const lab = clone(before);
  const [main, ...pipes] = line.split('|');
  const typed = main.match(/"[^"]*"|\S+/g) || [];                     // "two words" in quotes stay together
  if (!typed.length) return { lab: before, out: '', err: '', events: [] };
  const first = typed[0].toLowerCase();
  let r;
  if (main.trim().endsWith('?') && first !== 'submit') {
    const cut = main.trim().slice(0, -1), words = cut.split(/\s+/).filter(Boolean), partial = /\s$/.test(cut) || !cut ? '' : words.pop();
    const list = nextWords(lab, words, partial);
    r = list.length ? { out: showWords(list) } : { err: 'Nothing here starts like that in this mode.' };
  } else if (first === 'help') r = { out: help(lab) };
  else if (first === 'man') r = man(typed.slice(1));
  else {
    const g = gameCommand(typed);
    if (g && g.usage) r = { err: g.usage };
    else {
      const hit = g || lookup(lab, typed, main);
      r = hit.err ? hit : (hit.cmd || hit.c).run({ lab, sw: lab.switches[lab.console.sw], game }, hit.args);
    }
  }
  let out = r.out || '', err = r.err || '';
  for (const p of pipes) {
    const m = p.trim().match(/^(\S+)\s+(.+)$/);
    if (!m || !'include'.startsWith(m[1].toLowerCase())) { out = ''; err = 'After | this simulator only knows: include <text>'; break; }
    const want = m[2].trim().replace(/^"|"$/g, '').toLowerCase();
    out = out.split('\n').filter(l => l.toLowerCase().includes(want)).join('\n');
  }
  const sim = simulate(lab, r.wait || 0);
  return { lab: sim.lab, out, err, events: sim.events, waited: r.wait || 0 };
}
