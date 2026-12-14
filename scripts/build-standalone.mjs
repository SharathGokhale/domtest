// Builds dist/standalone.html: the whole web app (UI + analysis engine +
// paper trading) in one self-contained HTML file that runs without a server,
// on synthetic demo prices. Used for the hosted preview link.
import { build } from 'esbuild';
import fs from 'node:fs/promises';

const read = (p) => fs.readFile(new URL(`../${p}`, import.meta.url), 'utf8');
const { outputFiles } = await build({
  entryPoints: [new URL('../web/standalone/entry.js', import.meta.url).pathname],
  bundle: true, format: 'iife', minify: true, write: false, target: 'es2020',
});
const js = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = await read('web/styles.css');
const icon = `data:image/svg+xml;base64,${Buffer.from(await read('web/icon.svg')).toString('base64')}`;
let html = await read('web/index.html');

const swap = (from, to) => {
  if (!html.includes(from)) throw new Error(`build-standalone: marker not found: ${from}`);
  html = html.replace(from, to);
};
swap(', viewport-fit=cover', '');
swap('<link rel="manifest" href="/manifest.webmanifest" />\n', '');
swap('<link rel="icon" href="/icon.svg" type="image/svg+xml" />', `<link rel="icon" href="${icon}" type="image/svg+xml" />`);
swap('<img src="/icon.svg"', `<img src="${icon}"`);
swap('<link rel="stylesheet" href="/styles.css" />', `<style>${css}</style>`);
swap('<title>NSE Strategy Picker</title>', `<title>NSE Strategy Picker</title>
  <meta name="claude:search" content="Stock screener for Indian NSE large caps that backtests eight technical trading strategies per stock and picks the one with the best record. Shows buy, watch or avoid, entry, stoploss and targets, win chance, pros and cons, and a paper trading portfolio with virtual money. Dark finance dashboard; demo prices." />`);
swap('Live market data was unreachable, so the app is showing <strong>synthetic demo data</strong>. Prices below are not real.',
  'This online preview runs on <strong>synthetic demo prices</strong>, not real market data. Run the full app with its server for live NSE prices.');
swap('<script type="module" src="/app.js"></script>', `<script>${js}</script>`);

await fs.mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await fs.writeFile(new URL('../dist/standalone.html', import.meta.url), html);
console.log(`dist/standalone.html written (${(html.length / 1024).toFixed(0)} KB)`);
