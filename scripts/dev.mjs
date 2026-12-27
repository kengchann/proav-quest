// Small local server. Rebuilds the page each time it is loaded.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const PAGE = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html');
const PORT = Number(process.env.PORT) || 4302;
createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path !== '/' && path !== '/index.html') { res.writeHead(404).end('Not found'); return; }
  try {
    build();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(PAGE));
  } catch (e) {
    console.error(e.message);
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('Build stopped. ' + e.message);
  }
}).listen(PORT, '127.0.0.1', () => console.log('ProAV Quest: http://localhost:' + PORT));
