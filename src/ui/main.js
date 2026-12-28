import { $, isPhone } from './dom.js';
import { S, lab, changed, onChange, nextHint, resetMission, setLessonOpener, chime, chooseMission, nextMission, chapterStart } from './game.js';
import { renderAll } from './brief.js';
import { startTerminal, welcome, print, renderPrompt } from './terminal.js';
import { startPhone, setView, useCommand } from './phone.js';
import { startBoard, renderBoard } from './board.js';
import { openLesson, startLessons } from './lessons.js';
import { startLectures, renderLectures, openLecture } from './lectures.js';

const focusConsole = () => { if (!isPhone()) $('cmd').focus({ preventScroll: true }); };

function goPage(page) {
  S.page = page; changed();
  window.scrollTo(0, 0);
  if (page !== 'play') return;
  if (S.seen[S.cur]) focusConsole(); else openLesson(S.cur);
}
function renderPage() {
  document.body.dataset.page = S.page;
  for (const b of $('pages').children) b.setAttribute('aria-pressed', b.dataset.page === S.page);
}

onChange(renderAll);
onChange(renderLectures);
onChange(renderPage);
onChange(renderBoard);
setLessonOpener(openLesson);
startTerminal();
startPhone();
startBoard();
startLessons(focusConsole);
startLectures(() => goPage('play'));
$('pages').addEventListener('click', ev => { const b = ev.target.closest('[data-page]'); if (b) goPage(b.dataset.page); });
$('before').addEventListener('click', ev => { const b = ev.target.closest('[data-id]'); if (b) openLecture(Number(b.dataset.id)); });

$('chips').addEventListener('click', ev => { const b = ev.target.closest('[data-cmd]'); if (b) useCommand(b.dataset.cmd); });
$('hintbtn').addEventListener('click', nextHint);
$('lessonbtn').addEventListener('click', () => openLesson(S.cur));
$('reset').addEventListener('click', () => { resetMission(); welcome(); print('The mission is back to how it started.', 's'); });
function goTo(id) {
  if (!chooseMission(id)) return;
  welcome(); setView('mission');
  $('chap').scrollIntoView({ block: 'nearest' });
  if (!S.seen[id]) openLesson(id);
}
$('chapters').addEventListener('click', ev => { const b = ev.target.closest('[data-id]'); if (b) goTo(chapterStart(b.dataset.id)); });
$('missions').addEventListener('click', ev => { const b = ev.target.closest('[data-id]'); if (b) goTo(Number(b.dataset.id)); });
$('donenext').addEventListener('click', () => { const next = nextMission(); $('done').close(); if (next) goTo(next.id); });
$('sound').addEventListener('click', () => { S.sound = !S.sound; changed(); chime(); });
$('doneclose').addEventListener('click', () => $('done').close());
$('done').addEventListener('close', () => { setView('mission'); $('debrief').scrollIntoView({ block: 'nearest' }); });

lab();
changed();
welcome();
renderPrompt();
if (S.page === 'play') goPage('play');
