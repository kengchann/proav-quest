// Goal checks, content checks and the build itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { goalMet } from '../src/engine/checks.js';
import { makeLab, expandPorts, clockText } from '../src/engine/state.js';
import { missionProblems, lessonProblems } from '../scripts/validate.mjs';
import { build, bundle, loadContent } from '../scripts/build.mjs';
import { data, problems, mission, begin } from './helpers.mjs';

const folder = files => {
  const dir = mkdtempSync(join(tmpdir(), 'proav-'));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), typeof text === 'string' ? text : JSON.stringify(text)); }
  return dir;
};
const inFolder = (files, fn) => { const dir = folder(files); try { return fn(dir); } finally { rmSync(dir, { recursive: true }); } };

test('the real content has no problems', () => assert.deepEqual(problems, []));
test('goal "querier" needs both settings, on the right VLAN', () => {
  const g = { type: 'querier', vlan: 20 }, lab = begin(mission(302)), q = lab.switches['FOH-SW1'].igmp.querier;
  const met = (global, vlans) => { Object.assign(q, { global, vlans }); return goalMet(g, lab); };
  assert.deepEqual([met(false, []), met(true, []), met(false, [20]), met(true, [1]), met(true, [20])], [false, false, false, false, true]);
});
test('goal "held" counts from the moment every stream is ok', () => {
  const g = { type: 'held', minutes: 30 };
  const met = (now, okSince) => goalMet(g, { now, okSince });
  assert.deepEqual([met(1800, 0), met(1799, 0), met(9999, null), met(5000, 3201), met(5000, 3200)], [true, false, false, false, true]);
});
test('every mistake in a mission is reported', () => {
  const cases = {
    'xp must be above 0': m => { m.xp = 0; }, 'exactly 3 hints': m => { m.hints.pop(); }, '1 to 4 goals': m => { m.goals = []; },
    'goal type "magic" does not exist': m => { m.goals[1].type = 'magic'; }, 'needs "vlan"': m => { delete m.goals[1].vlan; },
    'not in chapters.json': m => { m.chapter = 'moon'; }, 'askCustomer': m => { m.askCustomer = []; }, 'debrief must be': m => { m.debrief = ''; },
    'port 0/77, which does not exist': m => { m.setup.endpoints[0].port = '0/77'; }, 'two devices share a name': m => { m.setup.endpoints[1].name = 'ENC-1'; },
    'setup needs switches': m => { delete m.setup; }, 'VLAN 30 is used but not listed': m => { m.setup.switches[0].access['30'] = ['0/9']; },
    'uses NOPE port 0/1': m => { m.setup.links = [{ a: ['NOPE', '0/1'], b: ['FOH-SW1', '0/9'] }]; },
    'already met at the start': m => { Object.assign(m.setup.switches[0].igmp.querier, { global: true, vlans: [20] }); }
  };
  for (const [want, spoil] of Object.entries(cases)) {
    const m = mission(302); spoil(m);
    const found = missionProblems(m, data.chapters);
    assert.ok(found.some(x => x.includes(want)), want + ' was not reported. Got: ' + found.join('; '));
  }
});
test('every mistake in a lesson is reported', () => {
  const cases = { '3 to 5 scenes': l => { l.scenes.length = 2; }, 'unknown type': l => { l.scenes[0].see.type = 'opera'; }, 'has no text': l => { l.scenes[1].say = ' '; }, 'quiz needs': l => { l.quiz.answer = 9; } };
  for (const [want, spoil] of Object.entries(cases)) { const l = structuredClone(data.lessons[302]); spoil(l); assert.ok(lessonProblems(l).some(x => x.includes(want)), want); }
});
test('files: bad JSON, a double id and a missing lesson are named', () => {
  const m = mission(302);
  const found = inFolder({ 'chapters.json': data.chapters, 'missions/a.json': m, 'missions/b.json': m, 'missions/c.json': '{ oops', 'lessons/x.json': { ...data.lessons[302], mission: 999 } }, dir => loadContent(dir).problems.join('\n'));
  for (const want of [/c\.json: not valid JSON/, /another mission also has id 302/, /no lesson for mission 302/, /there is no mission 999/]) assert.match(found, want);
});
test('the build refuses code it would join wrongly', () => {
  const join2 = files => () => inFolder(files, dir => bundle(join(dir, 'main.js')));
  assert.throws(join2({ 'main.js': "import { a } from './a.js';\nconst x = a;", 'a.js': 'export const a = 1;\nconst x = 2;' }), /"x" is defined in both/);
  assert.throws(join2({ 'main.js': "import { a } from './a.js';\nexport const b = a;", 'a.js': "import { b } from './main.js';\nexport const a = b;" }), /in a circle/);
  assert.throws(join2({ 'main.js': "import { a as b } from './a.js';", 'a.js': 'export const a = 1;' }), /only understands/);
  assert.throws(join2({ 'main.js': "import fs from 'node:fs';" }), /only understands/);
});
test('the built page is complete and keeps to its own storage', () => {
  build();
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(html, /proav-quest-v1/);
  assert.doesNotMatch(html, /port-nimbus|firebase|https?:\/\/(?!www\.w3\.org)/i);
  assert.doesNotMatch(html, /\/\*(APP|STYLES)\*\//);
  for (const line of ['Check the CLI manual before changing a live network', 'Not affiliated with or endorsed by NETGEAR']) assert.ok(html.includes(line), line);
});
test('port lists and the clock', () => {
  assert.deepEqual(expandPorts('0/9-0/11'), ['0/9', '0/10', '0/11']);
  assert.deepEqual(expandPorts('1/0/2-1/0/3'), ['1/0/2', '1/0/3']);
  assert.deepEqual([expandPorts('0/4'), expandPorts('0/4-0/1'), expandPorts('0/1-1/2')], [['0/4'], [], []]);
  const lab = { ...makeLab(mission(302)), startClock: '23:50' };
  assert.deepEqual([clockText(lab, 0), clockText(lab, 605)], ['23:50:00', '00:00:05']);
});
