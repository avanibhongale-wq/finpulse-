// scripts/initDb.js
// Creates the two tables FinPulse needs. Safe to run repeatedly
// (CREATE TABLE IF NOT EXISTS). Run this once after you set up your
// database: `npm run init-db`

const db = require('../db');

async function init() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS stocks (
      ticker      TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      sector      TEXT,
      price       REAL,
      prev_close  REAL,
      day_high    REAL,
      day_low     REAL,
      volume      INTEGER,
      market_cap  REAL,
      pe_ratio    REAL,
      eps         REAL,
      updated_at  TEXT
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS historical_prices (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker      TEXT NOT NULL,
      date        TEXT NOT NULL,
      close_price REAL NOT NULL,
      UNIQUE(ticker, date)
    )
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_hist_ticker_date
    ON historical_prices(ticker, date)
  `);

  console.log('Database ready: stocks + historical_prices tables exist.');
}

init()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('DB init failed:', err);
    process.exit(1);
  });
