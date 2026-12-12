// Zero-dependency HTTP server: JSON API + static web app.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STOCKS } from '../core/stocks.js';
import { STRATEGIES } from '../core/strategies.js';
import { analyzeStock, rankPicks } from '../core/analyzer.js';
import { getCandles } from './data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = Number(process.env.PORT) || 3000;
const SCAN_CACHE_MS = 10 * 60 * 1000;
let scanCache = null;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': type === 'application/json' ? 'no-store' : 'public, max-age=300',
  });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function analyze(symbol) {
  const { candles, source } = await getCandles(symbol);
  return analyzeStock(symbol, candles, { dataSource: source });
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const k = next++;
      try { out[k] = await fn(items[k]); } catch (e) { out[k] = { error: e.message, symbol: items[k].symbol }; }
    }
  }));
  return out;
}

async function scan() {
  if (scanCache && Date.now() - scanCache.t < SCAN_CACHE_MS) return scanCache.v;
  const all = await mapLimit(STOCKS, 6, (s) => analyze(s.symbol));
  const ok = all.filter((a) => !a.error);
  const ranked = rankPicks(ok).map(({ chart, allStrategies, ...rest }) => rest); // slim payload
  const v = {
    generatedAt: new Date().toISOString(),
    scanned: STOCKS.length,
    failed: all.filter((a) => a.error).map((a) => a.symbol),
    dataSource: [...new Set(ok.map((a) => a.dataSource))].join(','),
    picks: ranked,
  };
  scanCache = { t: Date.now(), v };
  return v;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (p === '/api/health') return send(res, 200, { ok: true });
    if (p === '/api/stocks') return send(res, 200, STOCKS);
    if (p === '/api/strategies') {
      return send(res, 200, STRATEGIES.map(({ signal, ...s }) => s));
    }
    if (p === '/api/scan') {
      const limit = Math.min(Number(url.searchParams.get('limit')) || 10, STOCKS.length);
      const data = await scan();
      return send(res, 200, { ...data, picks: data.picks.slice(0, limit) });
    }
    const m = p.match(/^\/api\/analyze\/([A-Za-z0-9&\-_.]{1,20})$/);
    if (m) return send(res, 200, await analyze(decodeURIComponent(m[1]).toUpperCase()));
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

    // static files
    const file = path.join(ROOT, p === '/' ? 'index.html' : path.normalize(p));
    if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden', 'text/plain');
    const body = await fs.readFile(file).catch(() => null);
    if (!body) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, body, MIME[path.extname(file)] || 'application/octet-stream');
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Stock Strategy Analyzer running on http://localhost:${PORT}`));
