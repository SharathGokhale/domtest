const $ = (s, el = document) => el.querySelector(s);
const API = window.API_BASE || '';
const inr = (v) => (v == null ? '–' : '₹' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let scanData = null;
let filter = 'ALL';

// Plain #name hashes (e.g. #stock-RELIANCE, #paper) work everywhere, including embedded viewers.
const stockHash = (sym) => `#stock-${encodeURIComponent(sym)}`;

// In-page dialog (browser confirm/prompt are blocked in some embedded viewers).
// Resolves to the input value (or '' without an input), or null when cancelled.
function ask(message, { input, value = '', ok = 'OK' } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('div');
    d.className = 'modal';
    d.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">
      <p></p>${input ? '<label><span></span><input type="number" /></label>' : ''}
      <div class="actions"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn" data-a="ok"></button></div></div>`;
    $('p', d).textContent = message;
    $('[data-a=ok]', d).textContent = ok;
    if (input) { $('label span', d).textContent = input; $('input', d).value = value; }
    const done = (v) => { d.remove(); resolve(v); };
    d.addEventListener('click', (e) => {
      if (e.target === d || e.target.dataset.a === 'cancel') done(null);
      if (e.target.dataset.a === 'ok') done(input ? $('input', d).value : '');
    });
    d.addEventListener('keydown', (e) => e.key === 'Escape' && done(null));
    document.body.appendChild(d);
    (input ? $('input', d) : $('[data-a=ok]', d)).focus();
  });
}

function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' err' : '');
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 4000);
}

async function postJSON(path, data = {}) {
  return getJSON(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

// Standalone build: the whole API runs in the page (window.LOCAL_API).
async function getJSON(path, opts) {
  if (window.LOCAL_API) return window.LOCAL_API(path, opts);
  const res = await fetch(API + path, opts);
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
    const go = () => (location.hash = stockHash(p.symbol));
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
    $('.back', el).onclick = () => (location.hash = '#picks');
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

      <section class="panel span-12" id="paperPanel">
        <h3>Paper trade ${esc(a.symbol)}</h3>
        <div class="paper-box">
          <div class="row">
            <label>Risk per trade (% of capital)<input id="riskPct" type="number" min="0.1" max="10" step="0.1" value="1" /></label>
            <label>Quantity<input id="qty" type="number" min="1" step="1" /></label>
            <button class="btn buy" id="paperBuy" disabled>Buy (paper)</button>
          </div>
          <p class="muted small" id="paperInfo">Calculating position size…</p>
        </div>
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
  $('.back', el).onclick = () => history.length > 1 ? history.back() : (location.hash = '#picks');
  initPaperPanel(a);
}

async function initPaperPanel(a) {
  const info = $('#paperInfo'), qtyIn = $('#qty'), riskIn = $('#riskPct'), buy = $('#paperBuy');
  let preview = null;
  const describe = () => {
    const qty = Number(qtyIn.value) || 0;
    const loss = qty * (preview.entry - preview.stoploss);
    const gain = qty * (preview.target - preview.entry);
    info.innerHTML = `Buy <b>${qty}</b> shares at ${inr(preview.entry)} = <b>${inr(qty * preview.entry)}</b> ·
      max loss at stoploss <span class="neg">${inr(loss)}</span> · profit at target <span class="pos">${inr(gain)}</span> ·
      virtual cash available ${inr(preview.cash)}` +
      (a.action !== 'BUY' ? `<br><span style="color:var(--warn)">Heads up: this stock has no fresh signal (${esc(a.action)}). Paper trading it tests a setup the strategy hasn't triggered.</span>` : '');
    buy.disabled = qty < 1 || preview.alreadyHeld;
    if (preview.alreadyHeld) info.innerHTML = `You already hold ${esc(a.symbol)} in your paper portfolio. <a href="#paper">View portfolio</a>`;
  };
  const load = async () => {
    try {
      preview = await getJSON(`/api/paper/preview?symbol=${encodeURIComponent(a.symbol)}&riskPct=${Number(riskIn.value) || 1}`);
      qtyIn.value = preview.qty;
      describe();
    } catch (e) { info.textContent = e.message; }
  };
  riskIn.addEventListener('change', load);
  qtyIn.addEventListener('input', () => preview && describe());
  buy.addEventListener('click', async () => {
    buy.disabled = true;
    try {
      const r = await postJSON('/api/paper/orders', { symbol: a.symbol, qty: Number(qtyIn.value) });
      toast(`Paper bought ${r.position.qty} × ${r.position.symbol} at ${inr(r.position.entry)}`);
      await load();
    } catch (e) { toast(e.message, true); buy.disabled = false; }
  });
  load();
}

// ---------- Paper portfolio ----------
async function showPaper() {
  const el = $('#paperSection');
  el.hidden = false;
  if (!el.innerHTML) el.innerHTML = '<div class="skeleton" style="height:300px"></div>';
  let d;
  try { d = await getJSON('/api/paper'); } catch (e) { el.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  for (const t of d.justClosed || []) toast(`${t.symbol} hit ${t.reason} - closed at ${inr(t.exit)} (${t.pnl >= 0 ? '+' : ''}${inr(t.pnl)})`, t.pnl < 0);
  const cls = (v) => (v >= 0 ? 'pos' : 'neg');
  const signed = (v) => `${v >= 0 ? '+' : '−'}${inr(Math.abs(v))}`;
  el.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Paper portfolio</h2>
        <p class="muted">Virtual money only - no real orders are placed. Started ${new Date(d.createdAt).toLocaleDateString('en-IN')} with ${inr(d.startingCapital)}.
          Stoploss and target exits are checked against daily candles each time this page loads.${d.storage === 'account' ? ' Saved to your claude.ai account.' : d.storage === 'browser' ? ' Saved in this browser only.' : ''}</p>
      </div>
      <div class="filters"><button class="btn ghost" id="paperRefresh">↻ Refresh</button><button class="btn ghost" id="paperReset">Reset account</button></div>
    </div>
    <div class="stats">
      <div class="stat"><span>Total equity</span><b>${inr(d.equity)}</b></div>
      <div class="stat"><span>Total P&amp;L</span><b class="${cls(d.totalPnl)}">${signed(d.totalPnl)} <small>(${pct(d.totalPnlPct)})</small></b></div>
      <div class="stat"><span>Realised P&amp;L</span><b class="${cls(d.realizedPnl)}">${signed(d.realizedPnl)}</b></div>
      <div class="stat"><span>Unrealised P&amp;L</span><b class="${cls(d.unrealizedPnl)}">${signed(d.unrealizedPnl)}</b></div>
      <div class="stat"><span>Virtual cash</span><b>${inr(d.cash)}</b></div>
      <div class="stat"><span>Your win rate</span><b>${d.winRate == null ? '–' : d.winRate + '%'}</b><span>${d.wins}W / ${d.losses}L of ${d.closedTrades} closed</span></div>
      <div class="stat"><span>Strategies predicted</span><b>${d.predictedWinRate == null ? '–' : d.predictedWinRate + '%'}</b><span>avg win chance of closed trades</span></div>
    </div>

    <section class="panel" style="margin-bottom:14px">
      <h3>Open positions (${d.positions.length})</h3>
      ${d.positions.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Stock</th><th>Qty</th><th>Entry</th><th>LTP</th><th>Stoploss</th><th>Target</th><th>P&amp;L</th><th>Strategy</th><th>Opened</th><th></th></tr></thead>
        <tbody>${d.positions.map((p) => `<tr>
          <td><a href="${stockHash(p.symbol)}">${esc(p.symbol)}</a></td><td>${p.qty}</td><td>${inr(p.entry)}</td>
          <td>${inr(p.lastPrice)}</td><td class="neg">${inr(p.stoploss)}</td><td class="pos">${inr(p.target)}</td>
          <td class="${cls(p.pnl)}">${signed(p.pnl)}<br><small>${pct(p.pnlPct)}</small></td>
          <td style="text-align:left">${esc(p.strategy || '–')}<br><small class="muted">${p.winChancePct ?? '–'}% win chance</small></td>
          <td>${esc(p.entryDate)}</td>
          <td><button class="btn danger" data-close="${p.id}">Exit</button></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No open positions. Open a stock from <a href="#picks" style="color:var(--accent)">Top picks</a> and use "Buy (paper)".</p>'}
    </section>

    <section class="panel">
      <h3>Closed trades (${d.trades.length})</h3>
      ${d.trades.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Stock</th><th>Qty</th><th>Entry</th><th>Exit</th><th>Exit reason</th><th>P&amp;L</th><th>Strategy</th><th>Dates</th></tr></thead>
        <tbody>${d.trades.map((t) => `<tr>
          <td>${esc(t.symbol)}</td><td>${t.qty}</td><td>${inr(t.entry)}</td><td>${inr(t.exit)}</td>
          <td><span class="reason ${esc(t.reason)}">${esc(t.reason)}</span></td>
          <td class="${cls(t.pnl)}">${signed(t.pnl)}<br><small>${pct(t.pnlPct)}</small></td>
          <td style="text-align:left">${esc(t.strategy || '–')}</td>
          <td>${esc(t.entryDate)} → ${esc(t.exitDate)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No closed trades yet.</p>'}
    </section>`;

  $('#paperRefresh').onclick = showPaper;
  $('#paperReset').onclick = async () => {
    const cap = await ask('Reset the paper account? All positions and history will be deleted.', { input: 'Starting capital (₹)', value: '1000000', ok: 'Reset' });
    if (cap == null) return;
    try { await postJSON('/api/paper/reset', { capital: Number(cap) }); toast('Paper account reset'); showPaper(); }
    catch (e) { toast(e.message, true); }
  };
  el.querySelectorAll('[data-close]').forEach((b) => (b.onclick = async () => {
    if (await ask('Exit this paper position at the latest price?', { ok: 'Exit' }) == null) return;
    b.disabled = true;
    try {
      const { trade } = await postJSON(`/api/paper/positions/${b.dataset.close}/close`);
      toast(`Closed ${trade.symbol} at ${inr(trade.exit)}: ${signed(trade.pnl)}`, trade.pnl < 0);
      showPaper();
    } catch (e) { toast(e.message, true); b.disabled = false; }
  }));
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
  const m = location.hash.match(/^#(?:stock-|\/stock\/)(.+)$/);
  const view = m ? 'detail' : /^#\/?paper$/.test(location.hash) ? 'paper' : 'picks';
  $('#picksSection').hidden = view !== 'picks';
  $('#detail').hidden = view !== 'detail';
  $('#paperSection').hidden = view !== 'paper';
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === view));
  if (view === 'detail') showDetail(decodeURIComponent(m[1]));
  else if (view === 'paper') showPaper();
  else loadScan();
}

$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const sym = $('#symbolInput').value.trim().toUpperCase().replace(/\.NS$/, '');
  if (sym) { location.hash = stockHash(sym); $('#symbolInput').value = ''; }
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

if (!window.LOCAL_API && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
