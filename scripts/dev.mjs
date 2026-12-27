// Small local server. Rebuilds the page each time it is loaded.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url)), PAGE = join(HERE, '..', 'dist', 'index.html');
const PORT = Number(process.env.PORT) || 4302;
createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path !== '/' && path !== '/index.html') { res.writeHead(404).end('Not found'); return; }
  const made = spawnSync(process.execPath, [join(HERE, 'build.mjs')], { encoding: 'utf8' });   // a fresh process, so changed code is never stale
  if (made.status === 0) res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(PAGE));
  else { console.error(made.stderr); res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(made.stderr); }
}).listen(PORT, '127.0.0.1', () => console.log('ProAV Quest: http://localhost:' + PORT));
