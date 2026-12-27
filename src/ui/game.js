// Progress, saving, goals and XP. No drawing here: screens ask to be told when something changes.
import { makeLab, usableLab, noChange } from '../engine/state.js';
import { simulate } from '../engine/traffic.js';
import { runLine } from '../engine/cli.js';
import { goalMet } from '../engine/checks.js';

const KEY = 'proav-quest-v1';
const RANKS = [[0, 'Cable Runner'], [150, 'Patch Tech'], [400, 'Stream Tech'], [800, 'Show Engineer'], [1300, 'Signal Lead'], [2000, 'AV Architect']];

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const fresh = () => ({ xp: 0, done: {}, answers: {}, cur: DATA.missions[0].id, days: [], hint: {}, seen: {}, quiz: {}, sound: true, hist: [], labs: {}, page: 'learn', watched: {}, place: {}, voice: true, rate: 1 });
// Missions open in order. One that was started before stays open, whatever comes in front of it later.
function isOpen(s, id) {
  const list = DATA.missions.filter(m => m.chapter === DATA.missions.find(x => x.id === id).chapter), i = list.findIndex(m => m.id === id);
  return i === 0 || !!s.done[list[i - 1].id] || !!s.done[id] || !!s.seen[id];
}
// Take only what has the right shape, so damaged or old data can never break the game.
function clean(saved) {
  const s = fresh();
  if (!isObj(saved)) return s;
  for (const k of Object.keys(s)) {
    const want = s[k], got = saved[k];
    if (Array.isArray(want) ? Array.isArray(got) && got.every(x => typeof x === 'string') : isObj(want) ? isObj(got) : typeof got === typeof want) s[k] = got;
  }
  if (!Number.isFinite(s.xp) || s.xp < 0) s.xp = 0;
  for (const m of DATA.missions) {
    if (!(Number.isInteger(s.hint[m.id]) && s.hint[m.id] >= 0 && s.hint[m.id] <= m.hints.length)) delete s.hint[m.id];
    if (!isObj(s.answers[m.id])) delete s.answers[m.id];
  }
  for (const l of DATA.lectures) if (!(Number.isFinite(s.place[l.id]) && s.place[l.id] >= 0)) delete s.place[l.id];
  if (!['learn', 'play'].includes(s.page)) s.page = 'learn';
  if (![0.75, 1, 1.25, 1.5].includes(s.rate)) s.rate = 1;
  if (!DATA.missions.some(m => m.id === s.cur) || !isOpen(s, s.cur)) s.cur = DATA.missions[0].id;
  return s;
}
function load() { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return fresh(); } }

export const S = load();
export let saveWorks = true;
export function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); saveWorks = true; } catch { saveWorks = false; } }

const watchers = [];
export const onChange = fn => watchers.push(fn);
export function changed() { save(); watchers.forEach(fn => fn()); }

export const mission = () => DATA.missions.find(m => m.id === S.cur);
export const chapter = () => DATA.chapters.find(c => c.id === mission().chapter);
export const lessonOf = id => DATA.lessons[id];

let checked = null;   // the lab we made or already looked at, so a saved one is checked only once
export function lab() {
  const m = mission(), l = S.labs[m.id];
  if (l && l === checked) return l;
  if (isObj(l) && l.change === undefined) l.change = noChange();   // saved before source changes existed
  const start = simulate(makeLab(m)).lab;
  if (l && l.rev === m.rev && usableLab(l, makeLab(m))) return checked = l;
  delete S.answers[m.id];
  return checked = S.labs[m.id] = start;
}
export const missionList = () => DATA.missions.filter(m => m.chapter === mission().chapter).map(m => ({ id: m.id, title: m.title, boss: !!m.boss, done: !!S.done[m.id], open: isOpen(S, m.id), here: m.id === S.cur }));
// The next mission: in this chapter, or the first one of the next chapter.
export function nextMission() { return DATA.missions[DATA.missions.findIndex(m => m.id === S.cur) + 1] || null; }
export const chapterList = () => DATA.chapters.map(c => {
  const all = DATA.missions.filter(m => m.chapter === c.id);
  return { id: c.id, number: c.number, title: c.title, done: all.filter(m => S.done[m.id]).length, all: all.length, here: c.id === mission().chapter };
});
// Where to go in a chapter: the first mission that is open and not finished.
export function chapterStart(id) {
  const all = DATA.missions.filter(m => m.chapter === id);
  return (all.find(m => !S.done[m.id] && isOpen(S, m.id)) || all[0]).id;
}
export function chooseMission(id) {
  if (!DATA.missions.some(m => m.id === id) || !isOpen(S, id)) return false;
  S.cur = id; lab(); changed();
  return true;
}
export function resetMission() {
  delete S.labs[S.cur]; delete S.answers[S.cur];
  lab(); changed();
}

// Goals about the network are checked afresh every time: break it again and the tick goes away.
export function goalStates() {
  const m = mission(), l = lab(), right = S.answers[m.id] || {};
  return m.goals.map((g, i) => S.done[m.id] || (g.type === 'answer' ? !!right[i] : goalMet(g, l)));
}
export function heldMinutes() { const l = lab(); return l.okSince === null ? 0 : Math.floor((l.now - l.okSince) / 60); }

const pad = n => String(n).padStart(2, '0');
const dayName = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
function markDay() { const day = dayName(new Date()); if (!S.days.includes(day)) S.days.push(day); }
export function streak() {
  const d = new Date();
  let n = 0;
  if (!S.days.includes(dayName(d))) d.setDate(d.getDate() - 1);
  while (S.days.includes(dayName(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export function rank() {
  const i = RANKS.findLastIndex(r => S.xp >= r[0]), next = RANKS[i + 1];
  return { name: RANKS[i][1], next, part: next ? (S.xp - RANKS[i][0]) / (next[0] - RANKS[i][0]) : 1 };
}

let audio = null;
function tone(notes) {
  if (!S.sound) return;
  try {
    audio = audio || new AudioContext();
    for (const [freq, delay, len] of notes) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + delay;
      o.type = 'triangle'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len + 0.05);
    }
  } catch { /* no sound on this device */ }
}
export const chime = () => tone([[587, 0, .18], [880, .09, .25]]);
export const buzz = () => tone([[170, 0, .16]]);
const fanfare = () => tone([[440, 0, .2], [554, .12, .2], [659, .24, .2], [880, .36, .45]]);

export function nextHint() {
  const m = mission(), n = S.hint[m.id] || 0;
  if (n >= m.hints.length) return null;
  S.hint[m.id] = n + 1;
  changed();
  return 'Hint ' + (n + 1) + ' of ' + m.hints.length + ': ' + m.hints[n];
}
export function passQuiz(id) {
  chime();
  if (S.quiz[id]) return false;
  S.quiz[id] = true; S.xp += 10; changed();
  return true;
}

export const LECTURE_XP = 20;
export function finishLecture(id) {
  delete S.place[id];
  const first = !S.watched[id];
  if (first) { S.watched[id] = true; S.xp += LECTURE_XP; markDay(); }
  fanfare(); changed();
  return first;
}

// The commands that talk to the game instead of a switch.
let showLesson = () => {};
export const setLessonOpener = fn => { showLesson = fn; };
const gameHooks = {
  submit(text) {
    const m = mission(), given = text.trim().toLowerCase(), right = S.answers[m.id] = S.answers[m.id] || {};
    if (S.done[m.id]) return { out: 'This mission is already finished.' };
    const hit = m.goals.findIndex((g, i) => g.type === 'answer' && !right[i] && g.value.toLowerCase() === given);
    if (hit >= 0) { right[hit] = true; return { out: 'Correct.' }; }
    if (m.goals.some((g, i) => g.type === 'answer' && right[i] && g.value.toLowerCase() === given)) return { out: 'You already sent that answer.' };
    buzz();
    return { err: 'Not that. Look again, or type hint.' };
  },
  hint: () => ({ out: (nextHint() || 'No more hints. The three you have are in the mission panel.').replaceAll('`', '') }),
  lesson() { showLesson(S.cur); return {}; }
};

// Runs a line and works out which goals it finished. "won" is the XP, once, when the mission is done.
export function run(line) {
  const m = mission(), before = goalStates();
  const r = runLine(lab(), line, gameHooks);
  S.labs[m.id] = checked = r.lab;
  const after = goalStates(), met = m.goals.filter((g, i) => after[i] && !before[i]);
  if (met.length) chime();
  let won = 0;
  if (!S.done[m.id] && after.every(Boolean)) {
    won = m.xp;
    S.done[m.id] = true; S.xp += won;
    markDay();
    fanfare();
  }
  changed();
  return { ...r, met, won };
}
