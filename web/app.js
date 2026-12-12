const $ = (s, el = document) => el.querySelector(s);
const API = window.API_BASE || '';
const inr = (v) => (v == null ? '–' : '₹' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let scanData = null;
let filter = 'ALL';

async function getJSON(path) {
  const res = await fetch(API + path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function setRing(ring, value) {
  ring.querySelector('.ring-fg').style.strokeDasharray = `${value} 100`;
  ring.querySelector('.ring-fg').style.stroke = value >= 60 ? 'var(--pos)' : value >= 50 ? 'var(--warn)' : 'var(--neg)';
  ring.querySelector('.ring-val').textContent = `${Math.round(value)}%`;
}

function showDemoBanner(source) {
  $('#demoBanner').hidden = !String(source).includes('demo');
}

// ---------- Picks list ----------
async function loadScan(force = false) {
  const grid = $('#picks');
  if (!scanData || force) {
    grid.innerHTML = '<div class="skeleton"></div>'.repeat(6);
    $('#scanMeta').textContent = 'Backtesting strategies across the NIFTY 50…';
    try {
      scanData = await getJSON('/api/scan?limit=50');
    } catch (e) {
      grid.innerHTML = `<p class="error">${esc(e.message)}</p>`;
      return;
    }
  }
  showDemoBanner(scanData.dataSource);
  const buys = scanData.picks.filter((p) => p.action === 'BUY').length;
  $('#scanMeta').textContent = `${scanData.picks.length} stocks scanned · ${buys} with a fresh buy signal · updated ${new Date(scanData.generatedAt).toLocaleTimeString('en-IN')}`;
  renderPicks();
}

function renderPicks() {
  const grid = $('#picks');
  const tpl = $('#cardTpl');
  const list = scanData.picks.filter((p) => filter === 'ALL' || p.action === filter);
  grid.innerHTML = list.length ? '' : '<p class="muted">No stocks match this filter right now.</p>';
  for (const p of list) {
    const node = tpl.content.firstElementChild.cloneNode(true);
    $('.sym', node).textContent = p.symbol;
    $('.name', node).textContent = `${p.name} · ${p.sector}`;
    const badge = $('.badge', node);
    badge.textContent = p.action;
    badge.classList.add(p.action);
    $('.strat', node).textContent = p.strategy.name;
    $('.trades', node).textContent = `${p.strategy.wins}/${p.strategy.trades} past trades won`;
    setRing($('.ring', node), p.winChancePct);
    $('.open', node).textContent = inr(p.quote.open);
    $('.close', node).textContent = inr(p.quote.close);
    $('.sl', node).textContent = inr(p.tradePlan.stoploss);
    $('.tgt', node).textContent = inr(p.tradePlan.target1);
    const go = () => (location.hash = `#/stock/${encodeURIComponent(p.symbol)}`);
    node.addEventListener('click', go);
    node.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    grid.appendChild(node);
  }
}

// ---------- Detail ----------
async function showDetail(symbol) {
  $('#picksSection').hidden = true;
  const el = $('#detail');
  el.hidden = false;
  el.innerHTML = '<div class="skeleton" style="height:400px"></div>';
  window.scrollTo({ top: 0 });
  let a;
  try {
    a = await getJSON(`/api/analyze/${encodeURIComponent(symbol)}`);
  } catch (e) {
    el.innerHTML = `<button class="back">← Back to picks</button><p class="error">${esc(e.message)}</p>`;
    $('.back', el).onclick = () => (location.hash = '');
    return;
  }
  showDemoBanner(a.dataSource);
  const q = a.quote, t = a.tradePlan, s = a.strategy;
  el.innerHTML = `
    <button class="back">← Back to picks</button>
    <div class="detail-head">
      <div>
        <h2>${esc(a.symbol)} <span class="badge ${esc(a.action)}">${esc(a.action)}</span></h2>
        <p class="muted">${esc(a.name)} · ${esc(a.sector)} · NSE · as of ${esc(a.asOf)}</p>
      </div>
      <div style="text-align:right">
        <div class="price">${inr(q.close)}</div>
        <div class="${q.change >= 0 ? 'pos' : 'neg'}">${q.change >= 0 ? '▲' : '▼'} ${inr(Math.abs(q.change)).slice(1)} (${pct(q.changePct)})</div>
      </div>
    </div>

    <div class="panels">
      <section class="panel span-5">
        <h3>Chosen strategy &amp; win chance</h3>
        <div class="win">
          <div class="ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.9" class="ring-bg"/><circle cx="18" cy="18" r="15.9" class="ring-fg"/></svg><span class="ring-val"></span></div>
          <div>
            <p class="strat" style="font-size:18px">${esc(s.name)}</p>
            <p class="muted small">${esc(s.style)} · won ${s.wins} of ${s.trades} backtested trades</p>
            <p class="small" style="margin-top:6px">${esc(s.description)}</p>
          </div>
        </div>
        <dl class="kv">
          <dt>Historical win rate</dt><dd>${s.winRate}%</dd>
          <dt>Avg return / trade</dt><dd class="${s.avgReturnPct >= 0 ? 'pos' : 'neg'}">${pct(s.avgReturnPct)}</dd>
          <dt>Profit factor</dt><dd>${s.profitFactor ?? '∞'}</dd>
          <dt>Max drawdown</dt><dd>${s.maxDrawdownPct}%</dd>
          <dt>Avg holding period</dt><dd>${s.avgHoldDays} days</dd>
          <dt>Last signal</dt><dd>${esc(s.lastSignalDate || 'none')}</dd>
        </dl>
      </section>

      <section class="panel span-7">
        <h3>Trade plan</h3>
        <div class="plan">
          <div class="cell"><span>Today's open</span><b>${inr(q.open)}</b></div>
          <div class="cell"><span>Today's close</span><b>${inr(q.close)}</b></div>
          <div class="cell en"><span>Entry</span><b>${inr(t.entry)}</b></div>
          <div class="cell sl"><span>Stoploss (−${t.riskPct}%)</span><b class="neg">${inr(t.stoploss)}</b></div>
          <div class="cell tg"><span>Target 1 (+${t.reward1Pct}%)</span><b class="pos">${inr(t.target1)}</b></div>
          <div class="cell tg"><span>Target 2 (+${t.reward2Pct}%)</span><b class="pos">${inr(t.target2)}</b></div>
        </div>
        <dl class="kv" style="margin-top:12px">
          <dt>Day range</dt><dd>${inr(q.low)} – ${inr(q.high)}</dd>
          <dt>52-week range</dt><dd>${inr(q.week52Low)} – ${inr(q.week52High)}</dd>
          <dt>Risk : reward</dt><dd>${esc(t.riskReward)}</dd>
        </dl>
        <p class="note">${esc(t.note)}</p>
      </section>

      <section class="panel span-12">
        <h3>Price (last 120 sessions)</h3>
        ${chartSVG(a)}
        <div class="legend">
          <span><i style="background:var(--text)"></i>Close</span>
          <span><i style="background:#a78bfa"></i>EMA 20</span>
          <span><i style="background:#f59e0b"></i>EMA 50</span>
          <span><i style="background:var(--pos)"></i>Target 1</span>
          <span><i style="background:var(--neg)"></i>Stoploss</span>
        </div>
      </section>

      <section class="panel span-6">
        <h3>Pros</h3>
        <ul class="list pros">${a.pros.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      </section>
      <section class="panel span-6">
        <h3>Cons</h3>
        <ul class="list cons">${a.cons.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      </section>

      <section class="panel span-8">
        <h3>All strategies compared on ${esc(a.symbol)}</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Strategy</th><th>Trades</th><th>Win rate</th><th>Win chance</th><th>Avg / trade</th><th>Total</th><th>Signal</th></tr></thead>
          <tbody>${a.allStrategies.map((x) => `
            <tr class="${x.id === s.id ? 'chosen' : ''}">
              <td>${esc(x.name)}${x.id === s.id ? ' ★' : ''}</td>
              <td>${x.trades}</td><td>${x.winRate}%</td><td>${x.winProbability}%</td>
              <td class="${x.avgReturnPct >= 0 ? 'pos' : 'neg'}">${pct(x.avgReturnPct)}</td>
              <td class="${x.totalReturnPct >= 0 ? 'pos' : 'neg'}">${pct(x.totalReturnPct)}</td>
              <td>${x.signalActive ? '<span class="pos">Active</span>' : '–'}</td>
            </tr>`).join('')}
          </tbody>
        </table></div>
      </section>
      <section class="panel span-4">
        <h3>Indicators</h3>
        <dl class="kv">
          <dt>RSI (14)</dt><dd>${a.indicators.rsi14}</dd>
          <dt>EMA 20</dt><dd>${inr(a.indicators.ema20)}</dd>
          <dt>EMA 50</dt><dd>${inr(a.indicators.ema50)}</dd>
          <dt>SMA 200</dt><dd>${inr(a.indicators.sma200)}</dd>
          <dt>ATR (14)</dt><dd>${inr(a.indicators.atr14)} (${a.indicators.atrPct}%)</dd>
          <dt>Supertrend</dt><dd class="${a.indicators.supertrendUp ? 'pos' : 'neg'}">${a.indicators.supertrendUp ? 'Bullish' : 'Bearish'}</dd>
          <dt>Volume</dt><dd>${Number(q.volume).toLocaleString('en-IN')}</dd>
        </dl>
      </section>
    </div>`;
  setRing($('.win .ring', el), a.winChancePct);
  $('.back', el).onclick = () => (location.hash = '');
}

function chartSVG(a) {
  const W = 1000, H = 260, P = 8;
  const pts = a.chart;
  const vals = pts.flatMap((p) => [p.close, p.ema20, p.ema50]).concat([a.tradePlan.stoploss, a.tradePlan.target1]).filter((v) => v != null);
  const min = Math.min(...vals), max = Math.max(...vals);
  const x = (i) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (v) => P + (1 - (v - min) / (max - min || 1)) * (H - 2 * P);
  const line = (key) => pts.map((p, i) => (p[key] == null ? '' : `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`)).join('');
  const hline = (v, color) => `<line x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}" stroke="${color}" stroke-dasharray="6 5" stroke-width="1.5"/>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Price chart">
    ${hline(a.tradePlan.target1, 'var(--pos)')}${hline(a.tradePlan.stoploss, 'var(--neg)')}
    <path d="${line('ema50')}" fill="none" stroke="#f59e0b" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
    <path d="${line('ema20')}" fill="none" stroke="#a78bfa" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
    <path d="${line('close')}" fill="none" stroke="var(--text)" stroke-width="2" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

// ---------- Routing & wiring ----------
function route() {
  const m = location.hash.match(/^#\/stock\/(.+)$/);
  if (m) showDetail(decodeURIComponent(m[1]));
  else { $('#detail').hidden = true; $('#picksSection').hidden = false; loadScan(); }
}

$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const sym = $('#symbolInput').value.trim().toUpperCase().replace(/\.NS$/, '');
  if (sym) { location.hash = `#/stock/${encodeURIComponent(sym)}`; $('#symbolInput').value = ''; }
});
document.querySelectorAll('.chip[data-filter]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.chip[data-filter]').forEach((c) => c.classList.remove('active'));
  b.classList.add('active');
  filter = b.dataset.filter;
  if (scanData) renderPicks();
}));
$('#rescan').addEventListener('click', () => loadScan(true));
window.addEventListener('hashchange', route);

getJSON('/api/stocks').then((list) => {
  $('#symbolList').innerHTML = list.map((s) => `<option value="${esc(s.symbol)}">${esc(s.name)}</option>`).join('');
}).catch(() => {});
route();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
