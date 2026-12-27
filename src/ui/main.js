import { $, isPhone } from './dom.js';
import { S, lab, changed, onChange, nextHint, resetMission, setLessonOpener, chime, chooseMission, nextMission } from './game.js';
import { renderAll } from './brief.js';
import { startTerminal, welcome, print, renderPrompt } from './terminal.js';
import { startPhone, setView, useCommand } from './phone.js';
import { openLesson, startLessons } from './lessons.js';

const focusConsole = () => { if (!isPhone()) $('cmd').focus({ preventScroll: true }); };

onChange(renderAll);
setLessonOpener(openLesson);
startTerminal();
startPhone();
startLessons(focusConsole);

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
$('missions').addEventListener('click', ev => { const b = ev.target.closest('[data-id]'); if (b) goTo(Number(b.dataset.id)); });
$('donenext').addEventListener('click', () => { const next = nextMission(); $('done').close(); if (next) goTo(next.id); });
$('sound').addEventListener('click', () => { S.sound = !S.sound; changed(); chime(); });
$('doneclose').addEventListener('click', () => $('done').close());
$('done').addEventListener('close', () => { setView('mission'); $('debrief').scrollIntoView({ block: 'nearest' }); });

lab();
changed();
welcome();
renderPrompt();
if (S.seen[S.cur]) focusConsole(); else openLesson(S.cur);
