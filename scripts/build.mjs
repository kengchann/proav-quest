// Joins src/ into one page, dist/index.html, with the recorded voices next to it in dist/audio. No dependencies.
import { cpSync, existsSync, readFileSync, readdirSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { missionProblems, lessonProblems, lectureProblems, siteProblems } from './validate.mjs';
import { textMark } from '../src/engine/lecture.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), SRC = join(ROOT, 'src');
const read = p => readFileSync(p, 'utf8');
const short = p => relative(ROOT, p).replaceAll('\\', '/');

export function loadContent(dir = join(SRC, 'content')) {
  const problems = [];
  const json = p => { try { return JSON.parse(read(p)); } catch (e) { problems.push(short(p) + ': not valid JSON (' + e.message + ')'); return null; } };
  const folder = name => (existsSync(join(dir, name)) ? readdirSync(join(dir, name)) : []).filter(f => f.endsWith('.json')).sort().map(f => [join(dir, name, f), json(join(dir, name, f))]).filter(x => x[1]);
  const chapters = json(join(dir, 'chapters.json')) || [], missions = folder('missions'), lessons = folder('lessons'), lectures = folder('lectures'), sites = folder('sites');
  const voices = existsSync(join(dir, 'voices.json')) ? json(join(dir, 'voices.json')) || {} : {};
  for (const [p, m] of missions) {
    for (const msg of missionProblems(m, chapters)) problems.push(short(p) + ': ' + msg);
    if (missions.some(([p2, m2]) => p2 !== p && m2.id === m.id)) problems.push(short(p) + ': another mission also has id ' + m.id);
    if (!lessons.some(([, l]) => l.mission === m.id)) problems.push(short(p) + ': no lesson for mission ' + m.id);
  }
  for (const [p, l] of lessons) {
    for (const msg of lessonProblems(l)) problems.push(short(p) + ': ' + msg);
    if (!missions.some(([, m]) => m.id === l.mission)) problems.push(short(p) + ': there is no mission ' + l.mission);
  }
  for (const [p, l] of lectures) {
    for (const msg of lectureProblems(l, missions.map(([, m]) => m.id))) problems.push(short(p) + ': ' + msg);
    if (lectures.some(([p2, l2]) => p2 !== p && l2.id === l.id)) problems.push(short(p) + ': another lecture also has id ' + l.id);
    if (lectures.some(([p2, l2]) => p2 !== p && l2.order === l.order)) problems.push(short(p) + ': another lecture also has order ' + l.order);
  }
  for (const [p, x] of sites) for (const msg of siteProblems(x, lectures.map(([, l]) => l.id))) problems.push(short(p) + ': ' + msg);
  // A recording of an older text would say something else than the screen, so it is left out. A test finds it.
  const voiceOf = l => { try { return voices[l.id] && voices[l.id].text === textMark(l) ? { voice: { secs: voices[l.id].secs, cues: voices[l.id].cues } } : {}; } catch { return {}; } };
  return { problems, data: { chapters, sites: sites.map(x => x[1]).sort((a, b) => a.order - b.order), // Saved progress uses the id, which never changes. The number people see is the place in the course.
    lectures: lectures.map(x => x[1]).sort((a, b) => a.order - b.order).map((l, i) => ({ ...l, number: i + 1, ...voiceOf(l) })), missions: missions.map(x => x[1]).sort((a, b) => a.id - b.id), lessons: Object.fromEntries(lessons.map(([, l]) => [l.mission, l])) } };
}

// All files share one scope in the page, so imports are removed and no two files may use the same top-level name.
export function bundle(entry) {
  const done = new Set(), open = [], owner = new Map(), parts = [];
  const visit = file => {
    if (done.has(file)) return;
    if (open.includes(file)) throw new Error('Files import each other in a circle: ' + [...open, file].map(short).join(' > '));
    open.push(file);
    const code = read(file).replace(/^import\s+([^;]*?)\s*from\s+'([^']+)';[^\n]*$/gm, (all, names, from) => {
      if (!from.startsWith('.') || !/^\{[^}]*\}$/.test(names) || /\sas\s/.test(names)) throw new Error(short(file) + ': the build only understands import { a, b } from \'./file.js\'. Found: ' + all);
      visit(resolve(dirname(file), from));
      return '';
    }).replace(/^export (?=(async |function|const|let|class))/gm, '');
    const left = code.match(/^(import|export)\b.*$/m);
    if (left) throw new Error(short(file) + ': the build cannot handle: ' + left[0]);
    for (const [, name] of code.matchAll(/^(?:async )?(?:function|const|let|class) (\w+)/gm)) {
      if (owner.has(name)) throw new Error('"' + name + '" is defined in both ' + short(owner.get(name)) + ' and ' + short(file) + '. Rename one.');
      owner.set(name, file);
    }
    parts.push('// ---- ' + short(file) + '\n' + code.trim());
    open.pop(); done.add(file);
  };
  visit(entry);
  return parts.join('\n\n');
}

export function build() {
  const { problems, data } = loadContent();
  if (problems.length) throw new Error('The content has problems:\n  ' + problems.join('\n  '));
  const js = '(() => {\n"use strict";\nconst DATA = ' + JSON.stringify(data).replaceAll('<', '\\u003c') + ';\n' + bundle(join(SRC, 'ui', 'main.js')) + '\n})();';
  new vm.Script(js, { filename: 'bundle.js' });   // stops here if the joined code does not parse
  if (/<\/script/i.test(js)) throw new Error('The code contains "</script", which would end the page early.');
  let html = read(join(SRC, 'index.template.html'));
  for (const [mark, text] of [['/*STYLES*/', read(join(SRC, 'styles.css'))], ['/*APP*/', js]]) {
    if (html.split(mark).length !== 2) throw new Error('index.template.html must contain ' + mark + ' exactly once');
    html = html.replace(mark, () => text);
  }
  mkdirSync(join(ROOT, 'dist'), { recursive: true });
  writeFileSync(join(ROOT, 'dist', 'index.html'), html);
  rmSync(join(ROOT, 'dist', 'audio'), { recursive: true, force: true });
  cpSync(join(SRC, 'audio'), join(ROOT, 'dist', 'audio'), { recursive: true });
  return { missions: data.missions.length, lectures: data.lectures.length, bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const r = build(); console.log('Built dist/index.html: ' + r.missions + ' mission(s), ' + r.lectures + ' lecture(s), ' + Math.round(r.bytes / 1024) + ' KB'); }
  catch (e) { console.error('Build stopped. ' + e.message); process.exit(1); }
}
