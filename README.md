# NSE Strategy Picker

Web and mobile apps that scan Indian (NSE) stocks, **backtest 8 trading strategies on each stock's own price
history**, and pick the strategy with the best track record. For every stock you get:

- **Action**: `BUY` (the best profitable strategy has a fresh signal), `WATCH` (wait for its signal) or
  `AVOID` (no strategy made money on this stock)
- **Open / close** of the latest session, plus the day and 52-week range
- **Entry, stoploss, target 1 and target 2**, sized from ATR(14) using the chosen strategy's risk model
- **The chosen strategy**, with its rules, win rate, average return, profit factor and drawdown
- **Chance of winning**: the strategy's smoothed historical win rate on that stock
- **Pros and cons**: trend, momentum, RSI, volatility, volume, 52-week position, backtest reliability and sector
- A comparison table of all 8 strategies and a price chart with EMA 20/50 and the trade levels

![Stock detail](docs/web-detail.png)

> **Disclaimer:** for education only, not investment advice. The win chance comes from historical backtests, and past
> performance does not guarantee future results.

## Live links

- **Online preview (demo prices):** https://claude.ai/artifact/8nNtFd4WHakMWsSCbzMUun
  The whole app, including the analysis engine and paper trading, runs inside the page on synthetic prices. It's a
  claude.ai artifact, so it's private to its owner until shared. To rebuild it, run `npm install && npm run
  build:standalone`, which writes `dist/standalone.html`.
- **Full app with live prices:** deploy the server (see *Deploy for free* below).

## Project layout

```
core/      Shared analysis engine (plain JavaScript, no dependencies)
  indicators.js   SMA, EMA, RSI, MACD, Bollinger, ATR, Supertrend, highs/lows
  strategies.js   The 8 strategies and their stop/target rules
  backtest.js     Bar-by-bar backtester and statistics
  analyzer.js     Picks the strategy, builds the trade plan and the pros/cons, ranks stocks
  stocks.js       Scan universe (NIFTY 50) and sector notes
server/    Node HTTP server (no dependencies): JSON API + serves the web app
web/       Web app (HTML/CSS/JS, installable as a PWA on phones)
mobile/    Native mobile app (Expo / React Native, Android and iOS)
test/      Unit tests for the engine
```

## Run the web app

Requires Node.js 18 or later. The server has no npm dependencies.

```bash
npm start            # http://localhost:3000  (live Yahoo Finance data, falls back to demo data)
npm run demo         # offline: synthetic demo data only
npm test             # engine unit tests
```

Environment variables:

| Variable      | Default | Meaning |
|---------------|---------|---------|
| `PORT`        | `3000`  | HTTP port |
| `DATA_SOURCE` | `auto`  | `auto`: try Yahoo Finance, fall back to demo. `yahoo`: live data only. `demo`: synthetic data only |

When the app shows demo data, a yellow banner says so. Demo prices are not real.

On a phone, open the web app and choose **Add to Home Screen** to install it as an app.

## Run the mobile app

```bash
npm start                       # start the API server first (repo root)
cd mobile
npm install
cp .env.example .env            # set EXPO_PUBLIC_API_BASE to http://<your-computer-LAN-IP>:3000
npx expo start                  # scan the QR code with the Expo Go app
```

You can also change the server address inside the app (⚙︎ icon). To build store binaries, use
[EAS Build](https://docs.expo.dev/build/introduction/): `npx eas build -p android`.

## Paper trading

Try the strategies with virtual money before trading for real. Both the web app and the mobile app use the same
paper account, which the server stores in `data/paper-account.json`.

- Starts with **₹10,00,000** of virtual cash. You can reset it at any time with a different starting amount.
- On a stock's page, **Buy (paper)** buys at the latest price, with the stoploss and target 1 from the trade plan.
- **Position size** is chosen so that hitting the stoploss loses your chosen risk % of equity (1% by default). It
  is capped by your available cash. You can change the quantity by hand.
- **Automatic exits** use the backtester's rules. Every time the portfolio loads, open positions are checked against
  the daily candles since entry, and close at the stoploss, the target, or the strategy's maximum holding period.
  If a candle touches both the stoploss and the target, it counts as a stoploss.
- About 0.075% per side is charged for costs (brokerage, STT and charges).
- The portfolio compares **your actual win rate** with **the win chance the strategies predicted**. This shows
  whether the backtests hold up on new data.

Settings: `PAPER_CAPITAL` (starting cash for a new account) and `PAPER_FILE` (where the account file is stored).

## Deploy for free

The server has no runtime dependencies, so any Node host works.

**Render (easiest):** push this repo to GitHub, then in Render go to **New → Blueprint** and choose the repo.
`render.yaml` sets everything up, and you get a `https://<name>.onrender.com` link.
- On the free plan the app sleeps when idle, so the first visit after a quiet spell takes about 30–60 seconds.
- Render's free disk is wiped on every restart and deploy, so the paper-trading account resets. For a lasting
  account, use a host with a disk, such as an Oracle Cloud free VM, or a paid Render disk with `PAPER_FILE` on it.

**Any container host:** `docker build -t nse-picker . && docker run -p 3000:3000 nse-picker`

Before sharing a public link, read the SEBI note in the disclaimer. The app has no login, so anyone with the link
can use the paper account.

## API

| Endpoint | Description |
|----------|-------------|
| `GET /api/scan?limit=10` | Ranked top picks from the universe (cached for 10 minutes) |
| `GET /api/analyze/:symbol` | Full analysis of one NSE symbol, e.g. `/api/analyze/RELIANCE` |
| `GET /api/stocks` | The scan universe |
| `GET /api/strategies` | Strategy definitions |
| `GET /api/paper` | Paper account summary, positions and trades (runs automatic exits first) |
| `GET /api/paper/preview?symbol=X&riskPct=1` | Suggested quantity, cost and maximum loss for a paper buy |
| `POST /api/paper/orders` `{symbol, qty?, riskPct?, stoploss?, target?}` | Open a paper position |
| `POST /api/paper/positions/:id/close` | Exit a paper position at the latest price |
| `POST /api/paper/reset` `{capital}` | Reset the paper account |

## How the strategy is chosen

1. About 2 years of daily candles are loaded for the stock.
2. Each strategy is backtested on that history:
   - entry at the **next day's open** after a signal
   - stoploss = entry − `k × ATR(14)`; target = entry + `reward:risk × risk`
   - if a candle touches both the stoploss and the target, it counts as a **loss** (conservative)
   - a gap through the stoploss exits at the open; trades exit at the close after a maximum holding period
   - 0.15% round-trip cost (brokerage, STT and charges) is deducted from each trade
3. **Win chance** = `(wins + 1) / (trades + 2)` (Laplace smoothing), so a strategy with only 2 lucky trades does
   not show 100%.
4. Each strategy gets a score: smoothed expectancy (average % gained per trade), discounted when it has fewer than
   10 trades. A strategy needs at least 3 trades to be ranked.
5. If a profitable strategy signalled in the last 3 sessions, the best such strategy is chosen and the action is
   **BUY**. Otherwise the best-scoring strategy is shown as **WATCH**, or **AVOID** if none were profitable.
6. The scan ranks stocks with BUY first, then WATCH, then AVOID. Within each group, stocks are sorted by
   expectancy × win chance.

### Strategies

| Strategy | Style | Signal | Stop / R:R |
|---|---|---|---|
| EMA 20/50 Crossover | Trend | 20 EMA crosses above 50 EMA | 2 ATR / 2:1 |
| RSI Oversold in Uptrend | Mean reversion | RSI(14) climbs back above 35, price above 200 SMA | 1.5 ATR / 1.5:1 |
| MACD Bullish Crossover | Momentum | MACD crosses above its signal line, price above 50 EMA | 1.5 ATR / 2:1 |
| Bollinger Band Bounce | Mean reversion | Close back inside the lower band | 1.5 ATR / 1.5:1 |
| 20-Day Breakout with Volume | Breakout | Close above the 20-day high on 1.5× volume | 2 ATR / 2:1 |
| Supertrend (10, 3) Flip | Trend | Supertrend turns bullish | 2 ATR / 2.5:1 |
| Pullback to 21 EMA | Trend pullback | Dip to the 21 EMA in a 21 > 50 > 200 uptrend, green close | 1.5 ATR / 2:1 |
| RSI(2) Short-term Dip | Mean reversion | RSI(2) < 10, price above 200 SMA | 1.5 ATR / 1.2:1 |

## Data source

Live prices come from Yahoo Finance's public chart endpoint (`SYMBOL.NS`). It is unofficial and can be rate-limited
or changed without notice. For production, swap `server/data.js` for a licensed feed, such as a broker API
(Zerodha Kite Connect, Upstox or Angel One SmartAPI) or an NSE data vendor.
