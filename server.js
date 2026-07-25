// server.js
// Serves both the JSON API and the static frontend from one process,
// so you only ever have ONE url to deploy and share.
//
// This server NEVER calls the external stock API — it only ever reads
// from the database that scripts/fetchData.js keeps updated. That's what
// makes it safe to have many people load the dashboard at once.

require('dotenv').config();
const express = require('express');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// GET /api/stocks - list of all tracked stocks (for the main table)
app.get('/api/stocks', async (req, res) => {
  try {
    const result = await db.execute('SELECT * FROM stocks ORDER BY ticker ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load stocks' });
  }
});

// GET /api/stocks/:ticker - single stock + its price history
app.get('/api/stocks/:ticker', async (req, res) => {
  const ticker = req.params.ticker.toUpperCase();
  try {
    const stock = await db.execute({
      sql: 'SELECT * FROM stocks WHERE ticker = ?',
      args: [ticker],
    });
    if (stock.rows.length === 0) {
      return res.status(404).json({ error: 'Stock not found' });
    }
    const history = await db.execute({
      sql: 'SELECT date, close_price FROM historical_prices WHERE ticker = ? ORDER BY date ASC',
      args: [ticker],
    });
    res.json({ ...stock.rows[0], history: history.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load stock' });
  }
});

// GET /api/compare?a=TICKER1&b=TICKER2 - two stocks side by side, with history
app.get('/api/compare', async (req, res) => {
  const a = (req.query.a || '').toUpperCase();
  const b = (req.query.b || '').toUpperCase();
  if (!a || !b) {
    return res.status(400).json({ error: 'Provide both ?a= and ?b= tickers' });
  }
  try {
    const stocks = await db.execute({
      sql: `SELECT * FROM stocks WHERE ticker IN (?, ?)`,
      args: [a, b],
    });
    const historyA = await db.execute({
      sql: 'SELECT date, close_price FROM historical_prices WHERE ticker = ? ORDER BY date ASC',
      args: [a],
    });
    const historyB = await db.execute({
      sql: 'SELECT date, close_price FROM historical_prices WHERE ticker = ? ORDER BY date ASC',
      args: [b],
    });
    res.json({
      stocks: stocks.rows,
      history: { [a]: historyA.rows, [b]: historyB.rows },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load comparison' });
  }
});

// GET /api/market-summary - quick aggregate stats for a header/summary bar
app.get('/api/market-summary', async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        COUNT(*) as total_stocks,
        ROUND(AVG(pe_ratio), 2) as avg_pe,
        MAX(price) as highest_price,
        MIN(price) as lowest_price,
        MAX(updated_at) as last_updated
      FROM stocks
    `);
    const topGainerQuery = await db.execute(`
      SELECT ticker, name, price, prev_close,
        ROUND(((price - prev_close) / prev_close) * 100, 2) as change_pct
      FROM stocks
      WHERE prev_close IS NOT NULL AND prev_close > 0
      ORDER BY change_pct DESC
      LIMIT 1
    `);
    res.json({
      ...result.rows[0],
      top_gainer: topGainerQuery.rows[0] || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load market summary' });
  }
});

app.listen(PORT, () => {
  console.log(`FinPulse running at http://localhost:${PORT}`);
});
