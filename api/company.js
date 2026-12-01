// GET /api/company?symbol=AAPL
// Fetches everything the valuation page needs from Financial Modeling Prep in one call.
// The API key stays on the server: set FMP_API_KEY in the Vercel project's environment variables.
const BASE = 'https://financialmodelingprep.com/stable/';
const PARTS = {
  profile: { path: 'profile', required: true },
  income: { path: 'income-statement', query: { limit: 5 }, required: true },
  cashflow: { path: 'cash-flow-statement', query: { limit: 5 }, required: true },
  balance: { path: 'balance-sheet-statement', query: { limit: 1 } },
  estimates: { path: 'analyst-estimates', query: { period: 'annual', limit: 10 } },
  targets: { path: 'price-target-consensus' },
};
const TTL_MS = 6 * 60 * 60 * 1000; // warm-instance cache; the CDN cache below does most of the work
const memo = new Map();

async function fetchPart(name, symbol, key) {
  const p = PARTS[name];
  const qs = new URLSearchParams({ symbol, ...(p.query || {}), apikey: key });
  const r = await fetch(`${BASE}${p.path}?${qs}`);
  if (!r.ok) throw new Error(`${p.path}: HTTP ${r.status}${r.status === 402 || r.status === 403 ? ' (not included in your FMP plan)' : ''}`);
  const j = await r.json();
  if (j && !Array.isArray(j) && j['Error Message']) throw new Error(`${p.path}: ${j['Error Message']}`);
  return j;
}

module.exports = async function handler(req, res) {
  const key = process.env.FMP_API_KEY;
  const symbol = String((req.query && req.query.symbol) || '').trim().toUpperCase();
  res.setHeader('Content-Type', 'application/json');
  if (!key) return res.status(500).send(JSON.stringify({ error: 'FMP_API_KEY is not set in the Vercel environment variables.' }));
  if (!/^[A-Z0-9.\-^]{1,15}$/.test(symbol)) return res.status(400).send(JSON.stringify({ error: 'Invalid ticker symbol.' }));

  const hit = memo.get(symbol);
  if (hit && Date.now() - hit.t < TTL_MS) {
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).send(hit.body);
  }

  const names = Object.keys(PARTS);
  const settled = await Promise.allSettled(names.map((n) => fetchPart(n, symbol, key)));
  const out = { symbol, fetchedAt: new Date().toISOString(), errors: {} };
  settled.forEach((s, i) => {
    const n = names[i];
    if (s.status === 'fulfilled') out[n] = s.value;
    else { out[n] = null; out.errors[n] = s.reason.message.replace(key, '***'); }
  });
  const missing = names.filter((n) => PARTS[n].required && !out[n]);
  const empty = Array.isArray(out.profile) && out.profile.length === 0;
  if (missing.length || empty) {
    res.setHeader('Cache-Control', 'no-store');
    const status = empty ? 404 : 502;
    return res.status(status).send(JSON.stringify({ error: empty ? `Ticker ${symbol} not found.` : Object.values(out.errors).join('; '), errors: out.errors }));
  }
  const body = JSON.stringify(out);
  memo.set(symbol, { t: Date.now(), body });
  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
  return res.status(200).send(body);
};
