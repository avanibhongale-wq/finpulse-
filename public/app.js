// app.js — talks ONLY to our own /api/* endpoints (never an external stock
// API directly), so there's nothing here that can get rate-limited.

let chart = null;

function fmtNum(n, decimals = 2) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  return Number(n).toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

function changePct(price, prevClose) {
  if (!price || !prevClose) return null;
  return ((price - prevClose) / prevClose) * 100;
}

async function loadStocks() {
  const res = await fetch('/api/stocks');
  const stocks = await res.json();
  renderTape(stocks);
  renderTable(stocks);
  populateSelectors(stocks);
  return stocks;
}

async function loadSummary() {
  const res = await fetch('/api/market-summary');
  const s = await res.json();
  const el = document.getElementById('summaryRow');

  if (!s.total_stocks) {
    el.innerHTML = `<div class="summary-card"><div class="label">Status</div><div class="value">No data yet</div><div class="sub">Run the sync job first</div></div>`;
    return;
  }

  const gainer = s.top_gainer;
  el.innerHTML = `
    <div class="summary-card">
      <div class="label">Companies tracked</div>
      <div class="value">${s.total_stocks}</div>
    </div>
    <div class="summary-card">
      <div class="label">Average P/E</div>
      <div class="value">${fmtNum(s.avg_pe)}</div>
    </div>
    <div class="summary-card">
      <div class="label">Top mover today</div>
      <div class="value">${gainer ? gainer.ticker : '—'}</div>
      <div class="sub">${gainer ? (gainer.change_pct >= 0 ? '+' : '') + fmtNum(gainer.change_pct) + '%' : ''}</div>
    </div>
    <div class="summary-card">
      <div class="label">Highest price</div>
      <div class="value">₹${fmtNum(s.highest_price)}</div>
    </div>
  `;

  document.getElementById('lastSync').textContent = s.last_updated
    ? 'Last synced: ' + new Date(s.last_updated).toLocaleString('en-IN')
    : '';
}

function renderTape(stocks) {
  const tape = document.getElementById('tape');
  if (!stocks.length) return;
  const items = stocks.map((s) => {
    const pct = changePct(s.price, s.prev_close);
    const cls = pct === null ? '' : pct >= 0 ? 'up' : 'down';
    const arrow = pct === null ? '' : pct >= 0 ? '▲' : '▼';
    return `<span class="item">${s.ticker} ₹${fmtNum(s.price)} <span class="${cls}">${arrow} ${pct === null ? '' : fmtNum(Math.abs(pct)) + '%'}</span></span>`;
  });
  // Duplicate the list so the CSS scroll animation loops seamlessly
  tape.innerHTML = items.join('') + items.join('');
}

function renderTable(stocks) {
  const body = document.getElementById('stockTableBody');
  if (!stocks.length) {
    body.innerHTML = `<tr><td colspan="8" class="empty-row">No data yet — run <code>npm run sync</code> to fetch stocks.</td></tr>`;
    return;
  }
  body.innerHTML = stocks.map((s) => {
    const pct = changePct(s.price, s.prev_close);
    const cls = pct === null ? '' : pct >= 0 ? 'up' : 'down';
    return `
      <tr>
        <td class="ticker-cell">${s.ticker}</td>
        <td>${s.name || '—'}</td>
        <td>${s.sector || '—'}</td>
        <td class="num">₹${fmtNum(s.price)}</td>
        <td class="num change ${cls}">${pct === null ? '—' : (pct >= 0 ? '+' : '') + fmtNum(pct) + '%'}</td>
        <td class="num">${fmtNum(s.market_cap, 0)}</td>
        <td class="num">${fmtNum(s.pe_ratio)}</td>
        <td class="num">${fmtNum(s.eps)}</td>
      </tr>
    `;
  }).join('');
}

function populateSelectors(stocks) {
  const a = document.getElementById('stockA');
  const b = document.getElementById('stockB');
  const options = stocks.map((s) => `<option value="${s.ticker}">${s.ticker} — ${s.name}</option>`).join('');
  a.innerHTML = options;
  b.innerHTML = options;
  if (stocks.length > 1) {
    a.value = stocks[0].ticker;
    b.value = stocks[1].ticker;
  }
}

async function loadCompare() {
  const a = document.getElementById('stockA').value;
  const b = document.getElementById('stockB').value;
  if (!a || !b) return;

  try {
    const res = await fetch(`/api/compare?a=${a}&b=${b}`);
    const data = await res.json();

    renderCompareCards(data.stocks, a, b);
    renderChart(data.history, a, b);
  } catch (err) {
    console.error('Failed to load comparison:', err);
  }
}
}

function renderCompareCards(stocks, aTicker, bTicker) {
  const el = document.getElementById('compareCards');
  const byTicker = Object.fromEntries(stocks.map((s) => [s.ticker, s]));
  el.innerHTML = [aTicker, bTicker].map((t) => {
    const s = byTicker[t];
    if (!s) return `<div class="compare-card"><h3>${t}</h3><p>No data</p></div>`;
    const pct = changePct(s.price, s.prev_close);
    const cls = pct === null ? '' : pct >= 0 ? 'up' : 'down';
    return `
      <div class="compare-card">
        <h3>${s.ticker} · ${s.name}</h3>
        <div class="price">₹${fmtNum(s.price)} <span class="change ${cls}" style="font-size:0.85rem">${pct === null ? '' : (pct >= 0 ? '+' : '') + fmtNum(pct) + '%'}</span></div>
        <div class="metrics">
          <div><span>Market Cap</span><b>₹${fmtNum(s.market_cap, 0)} Cr</b></div>
          <div><span>P/E Ratio</span><b>${fmtNum(s.pe_ratio)}</b></div>
          <div><span>EPS</span><b>₹${fmtNum(s.eps)}</b></div>
          <div><span>Sector</span><b>${s.sector || '—'}</b></div>
        </div>
      </div>
    `;
  }).join('');
}

function renderChart(history, aTicker, bTicker) {
  const ctx = document.getElementById('compareChart');
  const labels = (history[aTicker] || []).map((h) => h.date);

  if (chart) chart.destroy();
  chart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: aTicker,
          data: (history[aTicker] || []).map((h) => h.close_price),
          borderColor: '#C9A227',
          backgroundColor: 'transparent',
          tension: 0.25,
          pointRadius: 0,
          borderWidth: 2,
        },
        {
          label: bTicker,
          data: (history[bTicker] || []).map((h) => h.close_price),
          borderColor: '#0F1B2B',
          backgroundColor: 'transparent',
          tension: 0.25,
          pointRadius: 0,
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top' } },
      scales: {
        x: { ticks: { maxTicksLimit: 8 } },
        y: { title: { display: true, text: '₹' } },
      },
    },
  });
}

async function init() {
  const stocks = await loadStocks();

  document.getElementById('stockA').addEventListener('change', loadCompare);
  document.getElementById('stockB').addEventListener('change', loadCompare);

  try {
    await loadSummary();
  } catch (err) {
    console.error('Failed to load summary:', err);
  }

  try {
    if (stocks.length > 1) await loadCompare();
  } catch (err) {
    console.error('Failed to load initial comparison:', err);
  }
}

init();
