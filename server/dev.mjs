// dev.mjs — runs the ranking server on this computer, for trying the game against it.
// Usage: node server/dev.mjs [port] [database file]
//   port           default 8787
//   database file  default: kept in memory and gone when the server stops
// Then open the game with ?api=http://localhost:8787 added to a localhost address.
import { createServer } from 'node:http';
import worker from './worker.js';
import { openLocalD1 } from './d1-local.mjs';

const port = Number(process.argv[2]) || 8787;
const env = { DB: openLocalD1(process.argv[3] || ':memory:'), ORIGINS: 'https://yhc7213.github.io' };

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const request = new Request(`http://${req.headers.host}${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${req.method} ${req.url} -> ${response.status}`);
}).listen(port, () => console.log(`itsem ranking server on http://localhost:${port}`));
