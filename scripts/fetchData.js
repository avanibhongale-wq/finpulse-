// scripts/fetchData.js
//
// Run this once a day (via GitHub Actions, see .github/workflows/sync.yml).
// It is NOT called on every page load — that on-demand pattern is exactly
// what gets scraping-style setups rate-limited/blocked. Here we hit a data
// source a small, fixed number of times per day (once per ticker) and cache
// the result in the database. The live site only ever reads from the
// database, so it never talks to an external source directly and can
// never get your users blocked, no matter how much traffic the site gets.
//
// Data source: Yahoo Finance's public chart endpoint
// (query1.finance.yahoo.com/v8/finance/chart/<TICKER>.NS). No API key,
// no signup, and unlike Twelve Data's free tier it actually covers NSE.
// This is the same underlying data yfinance uses — the difference is HOW
// it's called: yfinance failed for you because Streamlit was calling it
// live, once per page view, from Streamlit Cloud's shared IPs. Here it's
// called once a day, 20 times total, from a fresh GitHub Actions runner —
// a completely different traffic pattern that free scraping-unfriendly
// sources tolerate fine.

require('dotenv').config();
const fetch = require('node-fetch');
const db = require('../db');
const fundamentals = require('../data/fundamentals-seed.json');

const TICKERS = Object.keys(fundamentals).filter((k) => !k.startsWith('_'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

async function fetchChart(ticker, retries = 3) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.NS?range=6mo&interval=1d`;

  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = await fetch(url, { headers: HEADERS });

    if (res.status === 429) {
      const wait = 6000 * attempt;
      console.warn(`Rate limited on ${ticker}, waiting ${wait}ms (attempt ${attempt}/${retries})`);
      await sleep(wait);
      continue;
    }

    let json;
    try {
      json = await res.json();
    } catch {
      console.error(`Non-JSON response for ${ticker} (HTTP ${res.status})`);
      return null;
    }

    if (json?.chart?.error) {
      console.error(`Chart error for ${ticker}:`, json.chart.error.description || json.chart.error);
      return null;
    }

    const result = json?.chart?.result?.[0];
    if (!result || !result.meta) {
      console.error(`No data returned for ${ticker}`);
      return null;
    }
    return result;
  }
  console.error(`Gave up on ${ticker} after ${retries} attempts`);
  return null;
}

async function upsertStock(ticker, result) {
  const seed = fundamentals[ticker];
  const meta = result.meta;

  const price = meta.regularMarketPrice ?? null;
  const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? null;
  const dayHigh = meta.regularMarketDayHigh ?? null;
  const dayLow = meta.regularMarketDayLow ?? null;
  const volume = meta.regularMarketVolume ?? null;

  const eps = seed.eps || null;
  const sharesCr = seed.shares_cr || null;
  const peRatio = price && eps ? +(price / eps).toFixed(2) : null;
  const marketCapCr = price && sharesCr ? +(price * sharesCr).toFixed(2) : null; // INR crores

  await db.execute({
    sql: `
      INSERT INTO stocks (ticker, name, sector, price, prev_close, day_high, day_low, volume, market_cap, pe_ratio, eps, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(ticker) DO UPDATE SET
        name=excluded.name, sector=excluded.sector, price=excluded.price,
        prev_close=excluded.prev_close, day_high=excluded.day_high, day_low=excluded.day_low,
        volume=excluded.volume, market_cap=excluded.market_cap, pe_ratio=excluded.pe_ratio,
        eps=excluded.eps, updated_at=excluded.updated_at
    `,
    args: [
      ticker,
      seed.name,
      seed.sector,
      price,
      prevClose,
      dayHigh,
      dayLow,
      volume,
      marketCapCr,
      peRatio,
      eps,
      new Date().toISOString(),
    ],
  });
}

async function upsertHistory(ticker, result) {
  const timestamps = result.timestamp || [];
  const closes = result.indicators?.quote?.[0]?.close || [];

  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i];
    if (close === null || close === undefined) continue; // market holidays show up as null
    const date = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
    await db.execute({
      sql: `
        INSERT INTO historical_prices (ticker, date, close_price)
        VALUES (?, ?, ?)
        ON CONFLICT(ticker, date) DO UPDATE SET close_price=excluded.close_price
      `,
      args: [ticker, date, close],
    });
  }
}

async function run() {
  console.log(`Starting sync for ${TICKERS.length} tickers...`);
  let ok = 0;
  const failed = [];

  for (const ticker of TICKERS) {
    try {
      const result = await fetchChart(ticker);
      if (result) {
        await upsertStock(ticker, result);
        await upsertHistory(ticker, result);
        ok++;
        console.log(`✓ ${ticker} synced (price: ${result.meta.regularMarketPrice})`);
      } else {
        failed.push(ticker);
      }
    } catch (err) {
      console.error(`✗ ${ticker} failed:`, err.message);
      failed.push(ticker);
    }
    // Small, polite gap between requests — not required by any published
    // limit, just good manners toward a free, unauthenticated endpoint.
    await sleep(2000);
  }

  console.log(`\nSync complete: ${ok}/${TICKERS.length} succeeded.`);
  if (failed.length) console.log(`Failed: ${failed.join(', ')}`);
  process.exit(failed.length === TICKERS.length ? 1 : 0);
}

run();
