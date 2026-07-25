# FinPulse

A stock market monitoring dashboard tracking 20 NSE-listed Indian companies:
daily-updated prices, historical charts, fundamentals, and a side-by-side
comparison tool. One deployed URL, no login needed.

## Why this architecture (and not yfinance + Streamlit)

The problem with `yfinance` + Streamlit isn't the data, it's the pattern:
every visitor to a Streamlit app triggers a fresh scrape request, and
Streamlit Cloud apps share IP ranges — so the data source blocks the whole
range once traffic looks automated, not just you.

**The fix is a different pattern, not a different library**: never call
the external data source from the live, public-facing app. Instead:

```
GitHub Actions (once/day cron)
        │
        ▼
scripts/fetchData.js  →  Yahoo Finance's public chart endpoint
        │
        ▼
   Turso database  (hosted SQLite)
        │
        ▼
Express server (server.js)  →  reads ONLY from the database
        │
        ▼
   Your browser (public/index.html + app.js)
```

The live site never talks to an external API, so it can't get anyone
blocked, no matter how many people open the link at once. This also means
the dashboard loads instantly (it's just a DB read), not waiting on a
slow third-party API on every page view.

This mirrors the same overall shape your friend's project uses
(scheduled fetch → database → API → frontend), just with different pieces:
**Turso** instead of Supabase for the database, and a **direct call to
Yahoo's chart endpoint** instead of the yahoo-finance2 npm package.

### Why Yahoo's endpoint and not a "proper" paid API

I originally built this against Twelve Data (a documented, key-based API),
but their free tier turned out to be US-only — Indian/NSE symbols need
their paid "Grow" plan, despite India being listed as a supported country
on their marketing page. Rather than ask you to pay for a plan, this now
calls `query1.finance.yahoo.com/v8/finance/chart/<TICKER>.NS` directly —
no key, no signup, and it does have NSE coverage. It's called once a day,
20 times total, from a GitHub Actions runner — a very different traffic
pattern from the live-scraping-on-every-page-load pattern that gets
blocked.

## Stack

| Layer | Choice |
|---|---|
| Language | Node.js |
| Data source | Yahoo Finance public chart endpoint (free, no key) |
| Database | [Turso](https://turso.tech) — hosted SQLite, free tier |
| Backend | Express, serving both the API and the static frontend |
| Frontend | Plain HTML/CSS/JS + Chart.js (no build step) |
| Automation | GitHub Actions cron, once per weekday |
| Hosting | Render (free web service) — one URL for everything |

## Project structure

```
finpulse/
├── server.js              # Express API + serves public/
├── db.js                  # Turso/libSQL client
├── data/fundamentals-seed.json   # EPS & shares outstanding (quarterly data)
├── scripts/
│   ├── initDb.js           # creates tables (run once)
│   └── fetchData.js         # daily sync job (run by GitHub Actions)
├── public/
│   ├── index.html
│   ├── style.css
│   └── app.js
└── .github/workflows/sync.yml
```

### Database design

- **stocks** — one row per company: current price, day high/low, volume,
  market cap, P/E, EPS, sector, last updated timestamp.
- **historical_prices** — one row per company per trading day, used to
  draw the comparison chart.

Market cap and P/E are *calculated live* on every sync from the current
price × shares outstanding, and price ÷ EPS. EPS and shares outstanding
only change when a company reports quarterly results, so they live in
`data/fundamentals-seed.json` instead of being re-fetched every day.

**Before you submit**: the EPS/shares-outstanding numbers in that file
are illustrative placeholders. Replace them with real figures from
[screener.in](https://screener.in) or moneycontrol for each company —
takes about 10 minutes and makes the P/E and market cap numbers accurate.

## Setup

### 1. Create a Turso database

Easiest via the web dashboard:
1. Sign up free at [turso.tech](https://turso.tech)
2. Create a database (any name, e.g. `finpulse`)
3. From the database page, copy the **URL** (starts with `libsql://`) —
   that's your `TURSO_DATABASE_URL`
4. Generate a token (Auth tab / "Create Token") — that's your
   `TURSO_AUTH_TOKEN`. It's shown once, so copy it immediately.

No Twelve Data account, no key, no other signup needed — the stock data
source doesn't require one.

### 2. Configure environment
```bash
cp .env.example .env
# fill in TURSO_DATABASE_URL and TURSO_AUTH_TOKEN
```

### 3. Install, init DB, and do a first sync
```bash
npm install
npm run init-db
npm run sync        # takes a few minutes, prints each ticker as it finishes
```

### 4. Run locally
```bash
npm start
# open http://localhost:3000
```

## Deploy (one URL for everyone)

**Render (recommended, free):**
1. Push this repo to GitHub.
2. On [render.com](https://render.com) → New → Web Service → connect the repo.
3. Build command: `npm install`. Start command: `npm start`.
4. Add environment variables: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`.
5. Deploy. You get a URL like `finpulse.onrender.com` — that's the one
   link you share with anyone.

**Set up the daily auto-sync:**
1. On GitHub → repo → Settings → Secrets and variables → Actions.
2. Add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
3. The workflow in `.github/workflows/sync.yml` now runs automatically
   every weekday morning. You can also trigger it manually anytime from
   the Actions tab (Run workflow).

## REST API

- `GET /api/stocks` — all 20 companies
- `GET /api/stocks/:ticker` — one company + full price history
- `GET /api/compare?a=RELIANCE&b=TCS` — two companies + both histories
- `GET /api/market-summary` — aggregate stats (avg P/E, top mover, etc.)

## Bonus feature ideas already scaffolded for

The table and API already return sector, so a sector-comparison view or
a simple screener (filter by P/E range, sector) is mostly frontend work
from here. Dark mode would just be a second CSS custom-property set
swapped via a toggle.
