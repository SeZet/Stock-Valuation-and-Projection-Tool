// GET /api/search?q=apple   -> up to 10 matching stocks from EODHD's search API (1 API call, cached a day)
// Searches by company name, ticker or ISIN. The API key stays on the server (EODHD_API_KEY).
const memo = new Map();
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MEMO = 500;

async function handler(req, res) {
  const key = process.env.EODHD_API_KEY;
  const q = String((req.query && req.query.q) || '').trim().replace(/\s+/g, ' ');
  res.setHeader('Content-Type', 'application/json');
  if (!key) return res.status(500).send(JSON.stringify({ error: 'EODHD_API_KEY is not set in the Vercel environment variables.' }));
  if (q.length < 2 || q.length > 60 || /[\/\\?#%]/.test(q)) return res.status(400).send(JSON.stringify({ error: 'Type 2 to 60 characters.' }));

  const mk = q.toLowerCase();
  const hit = memo.get(mk);
  if (hit && Date.now() - hit.t < TTL_MS) {
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).send(hit.body);
  }
  let r;
  try {
    r = await fetch(`https://eodhd.com/api/search/${encodeURIComponent(q)}?limit=15&type=stock&api_token=${encodeURIComponent(key)}&fmt=json`);
  } catch (e) {
    return res.status(502).send(JSON.stringify({ error: 'Search service unreachable.' }));
  }
  if (!r.ok) {
    res.setHeader('Cache-Control', 'no-store');
    const why = r.status === 401 ? 'API key rejected' : r.status === 402 || r.status === 429 ? 'API call limit reached' : `HTTP ${r.status}`;
    return res.status(502).send(JSON.stringify({ error: `Search failed: ${why}.` }));
  }
  const raw = await r.json().catch(() => []);
  const seen = new Set();
  const results = (Array.isArray(raw) ? raw : [])
    .filter((x) => x && x.Code && x.Exchange)
    .map((x) => ({
      symbol: `${String(x.Code).toUpperCase()}.${String(x.Exchange).toUpperCase()}`,
      code: String(x.Code),
      exchange: String(x.Exchange),
      name: String(x.Name || x.Code),
      country: x.Country ? String(x.Country) : '',
      currency: x.Currency ? String(x.Currency) : '',
      isin: x.ISIN ? String(x.ISIN) : '',
      primary: x.isPrimary === true,
      price: typeof x.previousClose === 'number' ? x.previousClose : null,
    }))
    // primary listings first, then keep EODHD's relevance order
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (b.x.primary - a.x.primary) || a.i - b.i)
    .map((o) => o.x)
    .filter((x) => (seen.has(x.symbol) ? false : seen.add(x.symbol)))
    .slice(0, 10);
  const body = JSON.stringify({ q, results });
  if (memo.size >= MAX_MEMO) memo.delete(memo.keys().next().value);
  memo.set(mk, { t: Date.now(), body });
  res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
  return res.status(200).send(body);
}

module.exports = handler;
