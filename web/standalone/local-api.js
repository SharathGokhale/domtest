// In-browser backend for the standalone build: the same API as the Node
// server, running on synthetic demo prices. The paper account is saved to
// the viewer's claude.ai account when the page runs as an artifact (db
// capability), otherwise to this browser's localStorage.
import { createApi } from '../../core/api.js';
import { demoCandles } from '../../core/demo.js';
import { createAccount } from '../../core/paper.js';

const candleCache = new Map();
async function getCandles(symbol) {
  const key = `${symbol}|${new Date().toDateString()}`;
  if (!candleCache.has(key)) candleCache.set(key, demoCandles(symbol));
  return { candles: candleCache.get(key), source: 'demo' };
}

const LS_KEY = 'nse-picker-paper-v1';
const browserStore = {
  kind: 'browser',
  async load() { try { const j = localStorage.getItem(LS_KEY); return j ? JSON.parse(j) : null; } catch { return null; } },
  async save(acc) { try { localStorage.setItem(LS_KEY, JSON.stringify(acc)); } catch { /* storage unavailable */ } },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const withTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), sleep(ms).then(() => null)]);

async function connectAccountStore() {
  if (!window.claude?.use) return null;
  const db = await withTimeout(window.claude.use('db'), 10000);
  const user = db && await withTimeout(window.claude.use('user'), 10000);
  if (!db || !user) return null;
  const id = await withTimeout(user.id(), 10000);
  if (!id) return null;
  const ref = db.doc(`data/users/${id}/account`);
  return {
    kind: 'account',
    async load() {
      let snap = await ref.get();
      if (!snap.exists && snap.metadata?.fromCache) { await sleep(1500); snap = await ref.get(); }
      return snap.exists ? JSON.parse(JSON.stringify(snap.data())) : null;
    },
    async save(acc) { await ref.set(JSON.parse(JSON.stringify(acc))); },
  };
}

const storeReady = connectAccountStore().catch(() => null).then((s) => s || browserStore);

let queue = Promise.resolve();
function withAccount(fn) {
  const run = queue.then(async () => {
    const store = await storeReady;
    const acc = (await store.load()) || createAccount(1_000_000);
    const before = JSON.stringify(acc);
    const out = await fn(acc);
    if (JSON.stringify(acc) !== before) await store.save(acc);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

const api = createApi({ getCandles, withAccount });

window.LOCAL_API = async (path, opts = {}) => {
  const url = new URL(path, 'https://local.invalid');
  const body = opts.body ? JSON.parse(opts.body) : {};
  const out = await api.handle(opts.method || 'GET', url.pathname, url.searchParams, body);
  if (url.pathname === '/api/paper') out.storage = (await storeReady).kind;
  return out;
};
