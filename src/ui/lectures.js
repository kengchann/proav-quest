// The list of lectures, the glossary, and the player that runs a lecture like a video.
import { $, mk } from './dom.js';
import { S, save, changed, chime, buzz, finishLecture, LECTURE_XP } from './game.js';
import { cuesOf, cueAt, lectureTime, timeText } from '../engine/lecture.js';
import { drawPicture } from './pictures.js';

const SPEEDS = [0.75, 1, 1.25, 1.5], END = 0.05;
const canSpeak = 'speechSynthesis' in window;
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
let lec = null, cues = [], total = 0, at = 0, sec = 0, playing = false, move = null, last = 0, clock = 0;
let talk = 0, talking = false, started = false;   // "talk" numbers each spoken sentence, so late events of an old one are ignored

const where = () => Math.min(total, cues[at].start + Math.min(sec, cues[at].secs));
function pickVoice() {
  const en = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
  return en.find(v => v.localService && v.default) || en.find(v => v.localService) || en[0] || null;
}
function hush() { talk++; talking = false; if (canSpeak) speechSynthesis.cancel(); }
function speak() {
  hush();
  if (!playing || !S.voice || !canSpeak) return;
  const mine = talk, u = new SpeechSynthesisUtterance(cues[at].text);
  u.voice = pickVoice(); u.lang = u.voice ? u.voice.lang : 'en-US'; u.rate = S.rate;
  talking = true; started = false;
  u.onstart = () => { if (mine === talk) started = true; };
  u.onend = () => { if (mine === talk) { talking = false; if (started) sec = Math.max(sec, cues[at].secs - 0.3); } };
  u.onerror = () => { if (mine === talk) talking = false; };   // no voice on this device: the clock takes over
  speechSynthesis.speak(u);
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
function showCue(i, from = 0) {
  at = i; sec = from;
  const c = cues[at];
  move = drawPicture($('vstage'), lec.scenes[c.scene].see, c.line);
  if (move) move(sec);
  $('vsay').textContent = c.text;
  $('vsay').hidden = false;
  S.place[lec.id] = Math.floor(c.start); save();
  drawTime(); speak();
}
// The clock runs on a timer, so a lecture also goes on in a background tab, where the browser stops drawing.
function tick() {
  const now = performance.now();
  sec += Math.min(1.5, (now - last) / 1000) * S.rate; last = now;
  const c = cues[at];
  // Never wait for a voice that does not start or never says that it has finished.
  if (talking && ((!started && sec > 3) || sec > c.secs * 2.2 + 5)) hush();
  drawTime();
  if (!talking && sec >= c.secs - END) {
    if (at + 1 < cues.length) showCue(at + 1); else { stop(); askQuestion(0); }
  }
}
function draw(now) {
  if (!playing) return;
  if (move) move(sec + Math.max(0, now - last) / 1000 * S.rate);
  requestAnimationFrame(draw);
}
function play() {
  if (playing) return;
  if ($('vsay').hidden) showCue(0);   // the questions are on screen: start again
  playing = true; last = performance.now();
  if (S.voice) sec = 0;            // a voice always starts with the whole sentence
  speak(); drawButtons();
  clock = setInterval(tick, 100); requestAnimationFrame(draw);
}
function stop() { playing = false; clearInterval(clock); hush(); drawButtons(); }
function jump(to) { const i = cueAt(cues, to); showCue(i, playing && S.voice ? 0 : to - cues[i].start); }
const step = by => showCue(Math.min(cues.length - 1, Math.max(0, at + by)));

// ---- the questions at the end
function askQuestion(n) {
  $('vsay').hidden = true;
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
  if (canSpeak) speechSynthesis.getVoices();   // some browsers load the voices only after the first question
  $('vvoice').hidden = !canSpeak;
  $('vfull').hidden = !document.fullscreenEnabled;
  $('leclist').addEventListener('click', ev => { const b = ev.target.closest('[data-id]'); if (b) { openLecture(Number(b.dataset.id)); play(); } });
  $('lecgo').addEventListener('click', ev => { const id = Number(ev.target.dataset.id); if (id) { openLecture(id); play(); } else openMission(); });
  $('vplay').addEventListener('click', () => (playing ? stop() : play()));
  $('vstage').addEventListener('click', ev => { if (!$('vsay').hidden && !ev.target.closest('button')) (playing ? stop : play)(); });
  $('vback').addEventListener('click', () => step($('vsay').hidden ? 0 : -1));
  $('vnext').addEventListener('click', () => { if ($('vsay').hidden) return; if (at + 1 < cues.length) step(1); else { stop(); askQuestion(0); } });
  $('vseek').addEventListener('input', ev => jump(Number(ev.target.value)));
  $('vspeed').addEventListener('click', () => { S.rate = SPEEDS[(SPEEDS.indexOf(S.rate) + 1) % SPEEDS.length]; save(); drawButtons(); if (talking) { sec = 0; speak(); } });
  $('vvoice').addEventListener('click', () => { S.voice = !S.voice; save(); drawButtons(); if (S.voice) { sec = 0; speak(); } else hush(); });
  $('vfull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else $('lecture').requestFullscreen().catch(() => {}); });
  $('vclose').addEventListener('click', () => $('lecture').close());
  $('lecture').addEventListener('keydown', ev => { if (ev.key === ' ' && !ev.target.closest('button,summary,input') && !$('vsay').hidden) { ev.preventDefault(); (playing ? stop : play)(); } });
  $('lecture').addEventListener('close', () => { if ($('lecture').open) return; stop(); if (document.fullscreenElement) document.exitFullscreen(); changed(); });
}
