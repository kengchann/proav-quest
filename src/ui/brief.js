// The header, the displays in the room and the mission panel.
import { $, mk, rich } from './dom.js';
import { S, saveWorks, mission, chapter, lab, goalStates, heldMinutes, rank, streak } from './game.js';
import { clockText } from '../engine/state.js';
import { looks } from '../engine/commands/game.js';

function renderHeader() {
  const r = rank(), days = streak();
  $('rank').textContent = r.name;
  $('xpfill').style.width = r.part * 100 + '%';
  $('xptext').textContent = S.xp + ' XP' + (r.next ? ', ' + (r.next[0] - S.xp) + ' to ' + r.next[1] : '');
  $('streak').textContent = days + '-day streak';
  $('sound').textContent = S.sound ? 'Sound on' : 'Sound off';
  $('savenote').textContent = saveWorks ? 'Progress saves in this browser.' : 'This browser is not letting the game save. Progress will be lost when you close the page.';
}
function renderWall() {
  const l = lab();
  $('clock').textContent = clockText(l);
  $('wall').replaceChildren(...l.endpoints.filter(e => e.screen).map(e => {
    const frozen = e.status === 'none' && e.had, d = mk('div', 'disp ' + (frozen ? 'frozen' : e.status)), pic = mk('div', 'pic');
    pic.append(mk('i'));
    d.append(pic, mk('b', '', e.screen), mk('span', '', e.name), mk('em', '', { ok: 'Playing', degraded: 'Breaking up', flooding: 'Playing' }[e.status] || (frozen ? 'Frozen' : 'No picture')));
    d.title = e.name + ': ' + looks(e.status, e.had);
    return d;
  }));
}
export function debriefNodes(m) {
  const ask = mk('ul');
  ask.append(...m.askCustomer.map(q => mk('li', '', q)));
  return [...m.debrief.map(t => mk('p', '', t)), mk('h3', '', 'What to ask a real customer'), ask];
}
function renderMission() {
  const m = mission(), c = chapter(), met = goalStates(), shown = S.hint[m.id] || 0, done = !!S.done[m.id];
  $('chap').textContent = 'Chapter ' + c.number + ': ' + c.title + ', mission ' + m.id;
  $('mtitle').textContent = m.title;
  $('story').replaceChildren(...m.story.map(t => mk('p', '', t)));
  $('facts').replaceChildren(...m.facts.map(t => mk('li', '', t)));
  $('goals').replaceChildren(...m.goals.map((g, i) => {
    const li = mk('li', met[i] ? 'met' : ''), text = mk('span', '', g.text + '.');
    if (met[i]) text.append(mk('span', 'sr', ' Done.'));
    else if (g.type === 'answer') text.append(mk('small', '', 'Type submit and the number'));
    else if (g.type === 'held') text.append(mk('small', '', Math.min(heldMinutes(), g.minutes) + ' of ' + g.minutes + ' minutes so far'));
    li.append(text);
    return li;
  }));
  $('tgoals').replaceChildren(...m.goals.map((g, i) => mk('p', met[i] ? 'met' : '', (met[i] ? '✓ ' : '○ ') + g.text)));
  $('chips').replaceChildren(...m.commands.map(t => { const b = mk('button', '', t); b.type = 'button'; b.dataset.cmd = t; return b; }));
  $('hints').replaceChildren(...m.hints.slice(0, shown).map((h, i) => rich('p', 'Hint ' + (i + 1) + ': ' + h)));
  $('hintbtn').textContent = shown >= m.hints.length ? 'No more hints' : 'Show hint ' + (shown + 1) + ' of ' + m.hints.length;
  $('hintbtn').disabled = shown >= m.hints.length;
  $('debrief').hidden = !done;
  if (done) $('debrief').replaceChildren(mk('h3', '', 'What happened'), ...debriefNodes(m));
}
export function renderAll() { renderHeader(); renderWall(); renderMission(); }
