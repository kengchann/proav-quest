// The list of lectures, the glossary, and the player that runs a lecture like a video, with the recorded voices of King and Carol.
import { $, mk } from './dom.js';
import { S, save, changed, chime, buzz, finishLecture, LECTURE_XP } from './game.js';
import { cuesOf, cueAt, lectureTime, timeText, textMark } from '../engine/lecture.js';
import { drawPicture } from './pictures.js';
import { makeFace } from './faces.js';
import { startHand, handStop, handPlay, handQuiz, justDropped } from './hand.js';

const SPEEDS = [0.75, 1, 1.25, 1.5], END = 0.05;
const lectureOf = id => DATA.lectures.find(l => l.id === id);
let openMission = () => {};

// ---- the list
export function renderLectures() {
  const done = DATA.lectures.filter(l => S.watched[l.id]).length, next = DATA.lectures.find(l => !S.watched[l.id]);
  $('lecdone').textContent = done + ' of ' + DATA.lectures.length + ' lectures finished';
  $('lecgo').textContent = !next ? 'Go to the missions' : (S.place[next.id] ? 'Continue' : 'Start') + ' lecture ' + next.number + ': ' + next.title;
  $('lecgo').dataset.id = next ? next.id : '';
  const parts = [...new Set(DATA.lectures.map(l => l.part))];
  $('leclist').replaceChildren(...parts.flatMap(part => {
    const list = mk('ol', 'lectures');
    list.append(...DATA.lectures.filter(l => l.part === part).map(l => {
      const li = mk('li'), b = mk('button', S.watched[l.id] ? 'done' : ''), text = mk('span', 'what');
      b.type = 'button'; b.dataset.id = l.id;
      text.append(mk('b', '', l.title), mk('small', '', l.about));
      b.append(mk('span', 'num', S.watched[l.id] ? '✓' : l.number), text, mk('span', 'len', timeText(lectureTime(l))));
      if (S.watched[l.id]) b.append(mk('span', 'sr', ' Finished.'));
      li.append(b);
      return li;
    }));
    return [mk('h3', '', part), list];
  }));
}
function fillGlossary() {
  const terms = new Map();
  for (const l of DATA.lectures) for (const [term, text] of l.terms) if (!terms.has(term)) terms.set(term, text);
  $('glossary').append(...[...terms].sort((a, b) => a[0].localeCompare(b[0])).flatMap(([t, d]) => [mk('dt', '', t), mk('dd', '', d)]));
}

// ---- the player
let lec = null, cues = [], total = 0, at = 0, sec = 0, playing = false, move = null, last = 0, clock = 0, words = [];
const people = {};
// The recording. While it plays ("sounding"), it is the clock, and the picture follows it. "aim" is where it must start; null means it is there.
const sound = new Audio();
let sounding = false, aim = null, waited = 0, silent = false;

const where = () => Math.min(total, cues[at].start + Math.min(sec, cues[at].secs));
function note(text) { $('vnote').textContent = text; $('vnote').hidden = !text; }
function hush() { sounding = false; aim = null; sound.pause(); }
function speak() {
  if (!playing || !S.voice || !lec.voice || silent) return hush();
  const src = 'audio/' + lec.id + '.mp3?v=' + textMark(lec);
  if (sound.dataset.src !== src) { sound.dataset.src = src; sound.src = src; }
  sound.defaultPlaybackRate = sound.playbackRate = S.rate;
  sounding = true; waited = 0; aim = where();
  if (sound.readyState) toAim();
  sound.play().catch(e => { if (e.name === 'NotAllowedError' && sounding) stop(); });   // the browser wants a tap first
}
function toAim() { if (aim !== null) { if (Math.abs(sound.currentTime - aim) > 0.1) sound.currentTime = aim; aim = null; } }
// No sound? The lecture goes on, with the words on the screen.
function noSound() {
  if (!sounding) return;
  silent = true; delete sound.dataset.src; hush();
  note('The voices did not load. Check the internet connection. The lecture goes on without sound.');
}
function drawTime() {
  const now = where();
  $('vseek').value = now; $('vseek').style.setProperty('--part', now / total * 100 + '%');
  $('vseek').setAttribute('aria-valuetext', timeText(now) + ' of ' + timeText(total));
  $('vtime').textContent = timeText(now) + ' / ' + timeText(total);
}
function drawButtons() {
  $('vplay').textContent = playing ? '❚❚' : '▶';
  $('vplay').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('vspeed').textContent = S.rate + '×';
  $('vvoice').textContent = S.voice ? 'Voice on' : 'Voice off';
  $('vsay').setAttribute('aria-live', S.voice ? 'off' : 'polite');
}
function drawWords() {
  const c = cues[at];
  $('vsay').className = 'vsay';
  words = c.text.split(' ').map(w => mk('i', '', w));
  $('vsay').replaceChildren(...words.flatMap((w, i) => (i ? [' ', w] : [w])));
  $('vsay').setAttribute('aria-label', c.who + ': ' + c.text);
}
// Mouths and words, for this second of the sentence.
function drawTalk(s, t) {
  const c = cues[at], into = s - (c.from - c.start), live = playing && into >= 0 && into < c.talk;
  for (const n in people) { const on = n === c.who; people[n].set(on, on && live && sounding ? Number(c.mouth[Math.floor(into * 10)] || 0) / 9 : 0, t); }
  const said = playing && (sounding || (S.voice && lec.voice && !silent)) ? (into + 0.12) / c.talk * c.text.length : Infinity;
  let n = 0;
  for (const w of words) { w.className = n < said ? 'on' : ''; n += w.textContent.length + 1; }
}
function showCue(i, from = 0, follow = false) {
  at = i; sec = from;
  const c = cues[at];
  move = drawPicture($('vstage'), lec.scenes[c.scene].see, c.line);
  if (move) move(sec);
  drawWords(); drawTalk(sec, performance.now() / 1000);
  $('vtalk').hidden = false;
  S.place[lec.id] = Math.floor(c.start); save();
  drawTime();
  if (playing) handPlay(move); else handStop(move, sec);
  if (!follow) speak();
}
// The clock runs on a timer, so a lecture also goes on in a background tab, where the browser stops drawing.
function tick() {
  const now = performance.now(), gone = Math.min(1.5, (now - last) / 1000); last = now;
  if (sounding) {
    if (aim !== null || sound.seeking || (sound.readyState < 3 && !sound.ended)) { waited += gone; if (waited > 10) noSound(); return; }
    waited = 0;
    const pos = sound.ended ? total : sound.currentTime, i = cueAt(cues, pos);
    if (i !== at) showCue(i, pos - cues[i].start, true); else sec = pos - cues[i].start;
    if (!sound.ended) { drawTime(); return; }
  } else sec += gone * S.rate;
  drawTime();
  if (sec >= cues[at].secs - END) {
    if (at + 1 < cues.length) showCue(at + 1); else { stop(); askQuestion(0); }
  }
}
function draw(now) {
  if (!playing) return;
  const s = sounding ? (aim === null ? sound.currentTime - cues[at].start : sec) : sec + Math.max(0, now - last) / 1000 * S.rate;
  if (move) move(Math.max(0, s));
  drawTalk(s, now / 1000);
  requestAnimationFrame(draw);
}
function play() {
  if (playing) return;
  playing = true; last = performance.now();
  if ($('vtalk').hidden) showCue(0);   // the questions are on screen: start again
  else { drawWords(); handPlay(move); speak(); }
  drawButtons();
  clock = setInterval(tick, 100); requestAnimationFrame(draw);
}
function stop() {
  playing = false; clearInterval(clock); hush(); drawButtons();
  if (cues.length) { drawTalk(sec, 1); handStop(move, sec); }
}
function jump(to) { const i = cueAt(cues, to); showCue(i, to - cues[i].start); }
const step = by => showCue(Math.min(cues.length - 1, Math.max(0, at + by)));

// ---- the questions at the end
function askQuestion(n) {
  $('vtalk').hidden = true; handQuiz();
  $('vseek').value = total; $('vseek').style.setProperty('--part', '100%'); $('vtime').textContent = timeText(total) + ' / ' + timeText(total);
  const q = lec.questions[n], box = mk('div', 'quiz'), why = mk('p'), go = mk('button', 'btn main', n + 1 < lec.questions.length ? 'Next question' : 'Finish');
  why.setAttribute('role', 'status');
  go.type = 'button'; go.hidden = true;
  go.addEventListener('click', () => (n + 1 < lec.questions.length ? askQuestion(n + 1) : endLecture()));
  box.append(mk('p', 'count', 'Question ' + (n + 1) + ' of ' + lec.questions.length), mk('h3', '', q.q));
  const opts = q.options.map((text, i) => {
    const b = mk('button', '', text); b.type = 'button';
    b.addEventListener('click', () => {
      if (i !== q.answer) { b.className = 'wrong'; b.disabled = true; why.textContent = 'Not that one. Try again.'; buzz(); return; }
      opts.forEach(o => { o.disabled = true; }); b.className = 'right';
      why.textContent = 'Correct. ' + q.why; go.hidden = false; chime(); go.focus();
    });
    return b;
  });
  box.append(...opts, why, go);
  $('vstage').replaceChildren(box);
  opts[0].focus({ preventScroll: true });
}
function endLecture() {
  const won = finishLecture(lec.id), box = mk('div', 'quiz'), row = mk('div', 'row'), next = DATA.lectures[DATA.lectures.indexOf(lec) + 1];
  const add = (text, main, fn) => { const b = mk('button', 'btn' + (main ? ' main' : ''), text); b.type = 'button'; b.addEventListener('click', fn); row.append(b); return b; };
  box.append(mk('h3', '', 'Lecture ' + lec.number + ' finished'), mk('p', '', won ? '+' + LECTURE_XP + ' XP' : 'You already had the XP for this one.'), row);
  const first = next ? add('Next: ' + next.title, true, () => { openLecture(next.id); play(); }) : add('Go to the missions', true, () => { $('lecture').close(); openMission(); });
  add('Back to the list', false, () => $('lecture').close());
  $('vstage').replaceChildren(box);
  first.focus({ preventScroll: true });
}

export function openLecture(id) {
  if (playing) stop();
  lec = lectureOf(id); cues = cuesOf(lec); total = lectureTime(lec);
  silent = false; note('');
  $('vkicker').textContent = 'Lecture ' + lec.number + ' of ' + DATA.lectures.length;
  $('vtitle').textContent = lec.title;
  $('vterms').replaceChildren(...lec.terms.flatMap(([t, d]) => [mk('dt', '', t), mk('dd', '', d)]));
  $('vseek').max = total;
  const from = S.place[id];
  showCue(from < cues.at(-1).start ? cueAt(cues, from) : 0);
  drawButtons();
  if (!$('lecture').open) $('lecture').showModal();
  $('vplay').focus({ preventScroll: true });
}
export function startLectures(toMissions) {
  openMission = toMissions;
  fillGlossary();
  for (const n of ['Carol', 'King']) { people[n] = makeFace(n); $('v' + n.toLowerCase()).append(people[n].el, n); }
  sound.preload = 'auto';
  sound.addEventListener('loadedmetadata', toAim);
  sound.addEventListener('error', noSound);
  sound.addEventListener('pause', () => { if (sounding && !sound.ended && aim === null) stop(); });   // a phone call, or the headphones were pulled out
  startHand({ pause: stop, isPlaying: () => playing, back: () => { drawWords(); drawTalk(sec, 1); } });
  $('vfull').hidden = !document.fullscreenEnabled;
  $('leclist').addEventListener('click', ev => { const b = ev.target.closest('[data-id]'); if (b) { openLecture(Number(b.dataset.id)); play(); } });
  $('lecgo').addEventListener('click', ev => { const id = Number(ev.target.dataset.id); if (id) { openLecture(id); play(); } else openMission(); });
  $('vplay').addEventListener('click', () => (playing ? stop() : play()));
  $('vstage').addEventListener('click', ev => { if (!$('vtalk').hidden && !justDropped() && !ev.target.closest('button,.device,.flow')) (playing ? stop : play)(); });
  $('vback').addEventListener('click', () => step($('vtalk').hidden ? 0 : -1));
  $('vnext').addEventListener('click', () => { if ($('vtalk').hidden) return; if (at + 1 < cues.length) step(1); else { stop(); askQuestion(0); } });
  $('vseek').addEventListener('input', ev => jump(Number(ev.target.value)));
  $('vspeed').addEventListener('click', () => { S.rate = SPEEDS[(SPEEDS.indexOf(S.rate) + 1) % SPEEDS.length]; save(); drawButtons(); sound.playbackRate = S.rate; });
  $('vvoice').addEventListener('click', () => { S.voice = !S.voice; silent = false; note(''); save(); drawButtons(); if (S.voice) speak(); else hush(); });
  $('vfull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else $('lecture').requestFullscreen().catch(() => {}); });
  $('vclose').addEventListener('click', () => $('lecture').close());
  $('lecture').addEventListener('keydown', ev => { if (ev.key === ' ' && !ev.target.closest('button,summary,input,.device') && !$('vtalk').hidden) { ev.preventDefault(); (playing ? stop : play)(); } });
  $('lecture').addEventListener('close', () => { if ($('lecture').open) return; stop(); if (document.fullscreenElement) document.exitFullscreen(); changed(); });
}
