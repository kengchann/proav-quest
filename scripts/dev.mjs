// Small local server. Rebuilds the page each time it is loaded.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url)), PAGE = join(HERE, '..', 'dist', 'index.html');
const PORT = Number(process.env.PORT) || 4302;
// The player jumps around in a recording, and a browser can only do that when the server sends the part it asks for.
function sendVoice(req, res, file) {
  if (!existsSync(file)) { res.writeHead(404).end('Not found'); return; }
  const all = readFileSync(file), m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), from = m ? Number(m[1]) : 0, to = m && m[2] ? Math.min(Number(m[2]), all.length - 1) : all.length - 1;
  if (from > to) { res.writeHead(416, { 'content-range': 'bytes */' + all.length }).end(); return; }
  res.writeHead(m ? 206 : 200, { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m && { 'content-range': `bytes ${from}-${to}/${all.length}` }) }).end(all.subarray(from, to + 1));
}
createServer((req, res) => {
  const path = req.url.split('?')[0];
  const voice = path.match(/^\/audio\/(\d+)\.mp3$/);
  if (voice) return sendVoice(req, res, join(HERE, '..', 'src', 'audio', voice[1] + '.mp3'));
  if (path !== '/' && path !== '/index.html') { res.writeHead(404).end('Not found'); return; }
  const made = spawnSync(process.execPath, [join(HERE, 'build.mjs')], { encoding: 'utf8' });   // a fresh process, so changed code is never stale
  if (made.status === 0) res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(PAGE));
  else { console.error(made.stderr); res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(made.stderr); }
}).listen(PORT, '127.0.0.1', () => console.log('ProAV Quest: http://localhost:' + PORT));
