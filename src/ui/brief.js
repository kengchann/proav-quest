// The header, the displays in the room and the mission panel.
import { $, mk, rich } from './dom.js';
import { S, inLab, saveWorks, mission, chapter, lab, goalStates, heldMinutes, rank, streak, missionList, chapterList } from './game.js';
import { clockText } from '../engine/state.js';
import { looks } from '../engine/commands/game.js';
import { evaluate } from '../engine/traffic.js';
import { hasLink } from '../engine/reach.js';
import { trouble } from '../engine/routing.js';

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
  const l = lab(), { swamped, sounds, copies } = evaluate(l);
  $('clock').textContent = clockText(l);
  $('wall').replaceChildren(...l.endpoints.filter(e => e.screen).map(e => {
    if (e.ptp || e.plays) {
      const { sound } = sounds.find(c => c.name === e.name), tile = mk('div', 'disp panel' + (sound === 'clean' ? '' : ' slow'));
      tile.append(mk('div', 'pic', { clean: '♪', clicks: '♪ ✕ ♪' }[sound] || '✕'), mk('b', '', e.screen), mk('span', '', e.name), mk('em', '', { clean: 'Clear sound', clicks: 'Clicking' }[sound] || 'No sound'));
      return tile;
    }
    if (e.copies) {
      const { ok } = copies.find(c => c.name === e.name), tile = mk('div', 'disp panel' + (ok ? '' : ' slow'));
      tile.append(mk('div', 'pic', ok ? '⇉' : '✕'), mk('b', '', e.screen), mk('span', '', e.name), mk('em', '', ok ? 'Copying' : 'Stopped'));
      return tile;
    }
    if (!e.wants && !e.views) {
      const why = trouble(l, e), off = !hasLink(l, e) || !!why, slow = swamped.includes(e.name), tile = mk('div', 'disp panel' + (off || slow ? ' slow' : ''));
      tile.append(mk('div', 'pic', off ? '✕' : slow ? '…' : '✓'), mk('b', '', e.screen), mk('span', '', e.name), mk('em', '', !hasLink(l, e) ? 'No link' : why ? why[0].toUpperCase() + why.slice(1) : slow ? 'Crawling' : 'Working'));
      return tile;
    }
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
  return [...m.debrief.map(t => rich('p', t)), mk('h3', '', 'What to ask a real customer'), ask];
}
function renderMission() {
  const m = mission(), c = chapter(), met = goalStates(), shown = S.hint[m.id] || 0, done = !!S.done[m.id];
  $('chap').textContent = 'Chapter ' + c.number + ': ' + c.title + ', mission ' + m.id + (m.boss ? ', boss' : '');
  $('chapters').replaceChildren(...chapterList().map(x => {
    const b = mk('button', x.here ? 'here' : ''); b.type = 'button'; b.dataset.id = x.id;
    b.append(mk('b', '', x.number + '. ' + x.title), mk('small', '', x.done + ' of ' + x.all + ' done'));
    if (x.here) b.setAttribute('aria-current', 'true');
    return b;
  }));
  $('missions').replaceChildren(...missionList().map(x => {
    const b = mk('button', (x.done ? 'done' : '') + (x.here ? ' here' : ''), (x.done ? '✓ ' : '') + x.id);
    b.type = 'button'; b.dataset.id = x.id; b.disabled = !x.open; b.title = x.title;
    b.setAttribute('aria-label', 'Mission ' + x.id + ', ' + x.title + (x.done ? ', done' : x.open ? '' : ', locked'));
    if (x.here) b.setAttribute('aria-current', 'true');
    return b;
  }));
  $('mtitle').textContent = m.title;
  $('story').replaceChildren(...m.story.map(t => rich('p', t)));
  $('facts').replaceChildren(...m.facts.map(t => rich('li', t)));
  $('before').replaceChildren(...DATA.lectures.filter(l => l.before.includes(m.id)).map(l => {
    const b = mk('button', '', (S.watched[l.id] ? '✓ ' : '▶ ') + l.number + '. ' + l.title); b.type = 'button'; b.dataset.id = l.id;
    return b;
  }));
  $('goals').replaceChildren(...m.goals.map((g, i) => {
    const li = mk('li', met[i] ? 'met' : ''), text = mk('span', '', g.text + '.');
    if (met[i]) text.append(mk('span', 'sr', ' Done.'));
    else if (g.type === 'answer') text.append(mk('small', '', 'Type submit and the answer'));
    else if (g.type === 'held') text.append(mk('small', '', Math.min(heldMinutes(), g.minutes) + ' of ' + g.minutes + ' minutes so far'));
    else if (g.type === 'change') text.append(mk('small', '', 'Type tune, a display and a source'));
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
export function renderAll() { renderHeader(); if (inLab()) return; renderWall(); renderMission(); }
