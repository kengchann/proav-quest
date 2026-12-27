// The lesson player: scenes, then one question.
import { $, mk, toast } from './dom.js';
import { S, lessonOf, passQuiz, buzz, changed } from './game.js';
import { SCENES } from './scenes.js';
import { drawPicture } from './pictures.js';

let L = null, turn = 0, onClose = () => {};

export function openLesson(id) {
  L = { id, les: lessonOf(id), at: 0, solved: false };
  S.seen[id] = true; changed();
  $('lesson').showModal();
  show();
  $('lnext').focus();
}
function show() {
  const mine = ++turn, live = () => mine === turn && !!L, { les, at, id } = L, quiz = at === les.scenes.length, stage = $('stage');
  stage.replaceChildren();
  $('lkicker').textContent = 'Lesson for mission ' + id + ', ' + (quiz ? 'question' : 'part ' + (at + 1) + ' of ' + les.scenes.length);
  $('ltitle').textContent = les.title;
  $('ldots').replaceChildren(...Array.from({ length: les.scenes.length + 1 }, (_, i) => mk('i', i === at ? 'on' : i < at ? 'past' : '')));
  $('lback').disabled = at === 0;
  $('lreplay').hidden = quiz;
  $('ltry').replaceChildren();
  $('lnext').textContent = quiz ? 'Skip to the mission' : at === les.scenes.length - 1 ? 'Go to the question' : 'Next';
  if (quiz) return showQuiz(stage, les.quiz);
  const sc = les.scenes[at];
  $('lsay').textContent = sc.say;
  if (sc.try) $('ltry').append('You will use: ', mk('code', '', sc.try));
  if (sc.see.type === 'pic') {                       // a picture like in the lectures
    const box = mk('div', 'vstage'), t0 = performance.now();
    stage.append(box);
    const move = drawPicture(box, sc.see.pic, 1), step = () => { if (!live()) return; move((performance.now() - t0) / 1000); requestAnimationFrame(step); };
    if (move) step();
    return;
  }
  SCENES[sc.see.type](stage, sc.see, live).catch(e => console.error(e));
}
function showQuiz(stage, q) {
  const box = mk('div', 'quiz'), note = mk('p');
  $('lsay').textContent = 'One question. You can try as often as you like.';
  note.setAttribute('role', 'status');
  box.append(mk('h3', '', q.q));
  q.options.forEach((text, i) => {
    const b = mk('button', '', text);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (L.solved) return;
      if (i !== q.answer) { b.classList.add('wrong'); note.textContent = 'Not that one. Try another.'; buzz(); return; }
      L.solved = true; b.classList.add('right'); note.textContent = 'Yes. ' + q.why;
      if (passQuiz(L.id)) toast('+10 XP for the question');
      $('lnext').textContent = 'Start the mission';
      $('lnext').focus();
    });
    box.append(b);
  });
  box.append(note);
  stage.append(box);
}
export function startLessons(closed) {
  onClose = closed;
  const d = $('lesson');
  d.addEventListener('close', () => { turn++; L = null; $('stage').replaceChildren(); onClose(); });   // also runs for Escape
  $('lclose').addEventListener('click', () => d.close());
  $('lreplay').addEventListener('click', show);
  $('lback').addEventListener('click', () => { if (L.at > 0) { L.at--; L.solved = false; show(); } });
  $('lnext').addEventListener('click', () => { if (L.at < L.les.scenes.length) { L.at++; show(); } else d.close(); });
  d.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowRight' && L.at < L.les.scenes.length) $('lnext').click();
    else if (ev.key === 'ArrowLeft') $('lback').click();
  });
}
