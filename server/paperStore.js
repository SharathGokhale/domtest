// Persists the single paper-trading account to a JSON file.
// All mutations go through `withAccount`, which serialises access.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccount } from '../core/paper.js';

const DEFAULT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'paper-account.json');
const FILE = process.env.PAPER_FILE || DEFAULT_FILE;
let queue = Promise.resolve();

async function load() {
  try {
    return JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return createAccount(Number(process.env.PAPER_CAPITAL) || 1_000_000);
    throw e;
  }
}

async function save(acc) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(acc, null, 2));
  await fs.rename(tmp, FILE);
}

// fn(account) may mutate the account; its return value is passed through.
export function withAccount(fn) {
  const run = queue.then(async () => {
    const acc = await load();
    const out = await fn(acc);
    await save(acc);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}
