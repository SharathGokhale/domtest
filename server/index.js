// Zero-dependency HTTP server: JSON API + static web app.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from '../core/api.js';
import { getCandles } from './data.js';
import { withAccount } from './paperStore.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = Number(process.env.PORT) || 3000;
const api = createApi({ getCandles, withAccount });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': type === 'application/json' ? 'no-store' : 'public, max-age=300',
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readJSON(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1e5) throw Object.assign(new Error('Request body too large'), { status: 413 });
  }
  try { return body ? JSON.parse(body) : {}; } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (p.startsWith('/api/')) {
      const body = req.method === 'POST' ? await readJSON(req) : {};
      return send(res, 200, await api.handle(req.method, p, url.searchParams, body));
    }

    // static files
    const file = path.join(ROOT, p === '/' ? 'index.html' : path.normalize(p));
    if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden', 'text/plain');
    const body = await fs.readFile(file).catch(() => null);
    if (!body) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, body, MIME[path.extname(file)] || 'application/octet-stream');
  } catch (err) {
    if (!err.status) console.error(err);
    return send(res, err.status || 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Stock Strategy Analyzer running on http://localhost:${PORT}`));
