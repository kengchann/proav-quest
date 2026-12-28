// The recorded voices of the lectures, and moving packets by hand when a lecture is paused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { data } from './helpers.mjs';
import { cuesOf, lectureTime, textMark, DEVICES } from '../src/engine/lecture.js';
import { INFO, CARGO, aboutDevice, stepsOf, stepText } from '../src/engine/hand.js';

const all = data.lectures, src = p => new URL('../src/' + p, import.meta.url);

test('every lecture has a recording of exactly this text (after a change: scripts/record.py)', () => {
  const voices = JSON.parse(readFileSync(src('content/voices.json'), 'utf8'));
  for (const l of all) {
    const v = voices[l.id];
    assert.ok(v && existsSync(src('audio/' + l.id + '.mp3')), 'no recording: ' + l.title);
    assert.equal(v.text, textMark(l), 'the recording says an older text: ' + l.title);
    assert.ok(l.voice, l.title);
    // 48 kbps is 6000 bytes in a second: the file is as long as the times say.
    assert.ok(Math.abs(statSync(src('audio/' + l.id + '.mp3')).size / 6000 - v.secs) < 1, 'the file and its times differ: ' + l.title);
  }
  assert.deepEqual(Object.keys(voices).map(Number).sort((a, b) => a - b), all.map(l => l.id).sort((a, b) => a - b));
});
test('the times of a recording fit its sentences', () => {
  for (const l of all) {
    const cues = cuesOf(l);
    assert.equal(l.voice.cues.length, cues.length, l.title);
    for (const c of cues) {
      assert.ok(c.from >= c.start && c.from + c.talk <= c.start + c.secs, l.title + ': ' + c.text);
      assert.match(c.mouth, /^\d+$/);
      const speed = c.text.length / c.talk;
      assert.ok(speed > 4 && speed < 27, l.title + ': ' + speed.toFixed(1) + ' letters in a second: ' + c.text);
    }
    assert.ok(Math.abs(lectureTime(l) - l.voice.secs) < 1e-6);
  }
});
test('every lecture is a talk: King asks, Carol explains, and the names are never read aloud', () => {
  for (const l of all) {
    const cues = cuesOf(l), king = cues.filter(c => c.who === 'King').length;
    assert.ok(king >= 3 && king < cues.length / 2, l.title + ': King says ' + king + ' of ' + cues.length);
    assert.ok(cues.every(c => !/^(King|Carol): /.test(c.text)));
  }
});
test('without a recording, a lecture still has times', () => {
  const l = { ...all[0], voice: undefined }, cues = cuesOf(l);
  assert.ok(cues.every(c => c.secs >= 2 && c.from === c.start && c.mouth === ''));
  assert.notEqual(textMark(l), textMark({ scenes: [...l.scenes, { say: ['One more.'] }] }));
});
test('every device and its special jobs have an explanation', () => {
  for (const kind of DEVICES) assert.ok(INFO[kind], kind);
  assert.match(aboutDevice('switch', 'Running'), /running configuration/);
  assert.equal(aboutDevice('switch', 'Switch A'), INFO.switch);
  const nodes = all.flatMap(l => l.scenes.flatMap(s => s.see.nodes || []));
  for (const n of nodes) assert.ok(aboutDevice(n.kind, n.label), n.label);
});
test('steps by hand: every device on the way, one turn after the other', () => {
  assert.deepEqual(stepsOf([2, 1]), [{ turn: 0, at: 1 }, { turn: 0, at: 2 }, { turn: 1, at: 1 }]);
  const flow = (text, names, turn = 0) => ({ text, names, turn, legs: names.slice(1) });
  const flows = [flow('frame', ['Laptop', 'Switch', 'A']), flow('frame', ['Laptop', 'Switch', 'B']), flow('frame', ['Laptop', 'Switch', 'C']), flow('reply', ['A', 'Switch'], 1)];
  assert.equal(stepText(flows, { turn: 0, at: 1 }), 'frame: Laptop → Switch');
  assert.equal(stepText(flows, { turn: 0, at: 2 }), 'frame: Switch → 3 devices');
  assert.equal(stepText(flows, { turn: 1, at: 1 }), 'reply: A → Switch');
  for (const word of ['frame', 'packet', 'tag 20', 'query', 'who has .21?', 'BPDU']) assert.ok(CARGO.some(([re]) => re.test(word)), word);
});
