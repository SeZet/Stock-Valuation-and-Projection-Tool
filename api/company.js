// GET /api/company?symbol=AAPL   (or SAP.XETRA, VOD.LSE; no exchange suffix means .US)
// Fetches fundamentals, analyst estimates and the latest price from EODHD and returns
// one normalized company object for the valuation page. Money is in millions.
// The API key stays on the server: set EODHD_API_KEY in the Vercel project's environment variables.
const BASE = 'https://eodhd.com/api/';
const TTL_MS = 6 * 60 * 60 * 1000; // warm-instance cache; the CDN cache header does most of the work
const memo = new Map();
const M = 1e6;

const num = (...v) => {
  for (const x of v) {
    const n = typeof x === 'string' ? parseFloat(x) : x;
    if (typeof n === 'number' && isFinite(n)) return n;
  }
  return 0;
};
const has = (x) => x !== null && x !== undefined && x !== '' && isFinite(parseFloat(x));
const year = (d) => +String(d || '').slice(0, 4);
const list = (o) => (Array.isArray(o) ? o : o && typeof o === 'object' ? Object.values(o) : []);

async function getJson(path, key, label) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${BASE}${path}${sep}api_token=${encodeURIComponent(key)}&fmt=json`);
  if (!r.ok) {
    const why = r.status === 401 ? ' (API key rejected)' : r.status === 403 ? ' (not included in your EODHD plan)' : r.status === 404 ? ' (ticker not found)' : r.status === 402 || r.status === 429 ? ' (API call limit reached)' : '';
    const e = new Error(`${label}: HTTP ${r.status}${why}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

// Annual analyst estimates from Earnings.Trend (unversioned API: one object keyed by date;
// v1.1: split into Annual/Quarterly). Annual entries have period "0y" (current FY) and "+1y" (next FY).
function annualTrend(trend) {
  if (!trend) return [];
  const src = trend.Annual ? list(trend.Annual) : list(trend);
  // '+5y' carries a long-term growth rate, not a fiscal-year estimate, so only 0y..+4y are kept
  return src.filter((t) => t && /^(0|\+[1-4])y$/i.test(String(t.period || '').trim()));
}

function normalize(f, quote, symbol) {
  const G = f.General || {}, H = f.Highlights || {}, S = f.SharesStats || {}, T = f.Technicals || {}, AR = f.AnalystRatings || {}, SD = f.SplitsDividends || {};
  const fin = f.Financials || {};
  const yearly = (k) => list(fin[k] && fin[k].yearly).filter((x) => x && x.date).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const inc = yearly('Income_Statement').slice(-5);
  const cfBy = {}, bsBy = {};
  yearly('Cash_Flow').forEach((x) => (cfBy[x.date] = x));
  yearly('Balance_Sheet').forEach((x) => (bsBy[x.date] = x));

  const sharesNow = num(S.SharesOutstanding) / M;
  const history = inc
    .map((i) => {
      const c = cfBy[i.date] || {}, b = bsBy[i.date] || {};
      const sh = num(b.commonStockSharesOutstanding) / M || sharesNow;
      const ni = num(i.netIncome, i.netIncomeApplicableToCommonShares) / M;
      const sp = num(c.salePurchaseOfStock);
      return {
        year: year(i.date),
        revenue: num(i.totalRevenue) / M,
        grossProfit: num(i.grossProfit) / M,
        opIncome: num(i.operatingIncome, i.ebit) / M,
        netIncome: ni,
        eps: sh ? ni / sh : 0,
        ebitda: num(i.ebitda) / M,
        fcf: (has(c.freeCashFlow) ? num(c.freeCashFlow) : num(c.totalCashFromOperatingActivities) - Math.abs(num(c.capitalExpenditures))) / M,
        dividends: Math.abs(num(c.dividendsPaid)) / M,
        buybacks: sp < 0 ? -sp / M : 0,
        shares: sh,
      };
    })
    .filter((x) => x.revenue > 0);
  if (history.length < 2) throw Object.assign(new Error('Not enough financial history for this ticker'), { status: 422 });
  const L = history[history.length - 1];

  const bsLast = yearly('Balance_Sheet').slice(-1)[0] || {};
  const debt = num(bsLast.shortLongTermDebtTotal, num(bsLast.shortTermDebt) + num(bsLast.longTermDebt));
  const cash = num(bsLast.cashAndShortTermInvestments, bsLast.cash);
  const netDebt = has(bsLast.shortLongTermDebtTotal) || has(bsLast.longTermDebt) || has(bsLast.cash) ? (debt - cash) / M : num(bsLast.netDebt) / M;

  const shares = sharesNow || L.shares;
  const price = num(quote && quote.close, quote && quote.previousClose) || (shares ? num(H.MarketCapitalization) / M / shares : 0);

  const estimates = annualTrend(f.Earnings && f.Earnings.Trend)
    .map((t) => {
      const rv = { low: num(t.revenueEstimateLow) / M, avg: num(t.revenueEstimateAvg) / M, high: num(t.revenueEstimateHigh) / M };
      if (!rv.low) rv.low = rv.avg;
      if (!rv.high) rv.high = rv.avg;
      const ep = has(t.earningsEstimateAvg) ? { low: num(t.earningsEstimateLow, t.earningsEstimateAvg), avg: num(t.earningsEstimateAvg), high: num(t.earningsEstimateHigh, t.earningsEstimateAvg) } : null;
      return { year: year(t.date), revenue: rv, eps: ep, ebitda: null, analysts: num(t.earningsEstimateNumberOfAnalysts, t.revenueEstimateNumberOfAnalysts) };
    })
    .filter((e) => e.year > L.year && e.revenue.avg > 0)
    .sort((a, b) => a.year - b.year);

  const tp = num(AR.TargetPrice, H.WallStreetTargetPrice);
  const notes = {};
  if (!estimates.length) notes.estimates = 'no analyst estimates for upcoming fiscal years';
  if (!tp) notes.targets = 'no analyst price target';
  if (!(quote && has(quote.close))) notes.price = 'latest price unavailable, derived from market cap';

  return {
    ticker: symbol,
    name: G.Name || symbol,
    sector: G.Sector || '',
    currency: /^[A-Z]{3}$/.test(G.CurrencyCode || '') ? G.CurrencyCode : 'USD',
    price,
    shares,
    beta: num(T.Beta) || 1,
    netDebt,
    history,
    estimates,
    // EODHD gives the average target only; bear/bull rows of the targets line stay empty
    targets: tp ? { low: null, avg: tp, high: null } : null,
    rating: has(AR.Rating) ? { score: num(AR.Rating), strongBuy: num(AR.StrongBuy), buy: num(AR.Buy), hold: num(AR.Hold), sell: num(AR.Sell), strongSell: num(AR.StrongSell) } : null,
    forwardDividend: num(SD.ForwardAnnualDividendRate) || null,
    source: 'EODHD',
    notes,
  };
}

async function handler(req, res) {
  const key = process.env.EODHD_API_KEY;
  let symbol = String((req.query && req.query.symbol) || '').trim().toUpperCase();
  res.setHeader('Content-Type', 'application/json');
  if (!key) return res.status(500).send(JSON.stringify({ error: 'EODHD_API_KEY is not set in the Vercel environment variables.' }));
  if (!/^[A-Z0-9\-]{1,12}(\.[A-Z0-9]{1,10})?$/.test(symbol)) return res.status(400).send(JSON.stringify({ error: 'Invalid ticker. Use AAPL or CODE.EXCHANGE, e.g. SAP.XETRA.' }));
  if (!symbol.includes('.')) symbol += '.US';

  const hit = memo.get(symbol);
  if (hit && Date.now() - hit.t < TTL_MS) {
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).send(hit.body);
  }
  const s = encodeURIComponent(symbol);
  const [fund, quote] = await Promise.allSettled([getJson(`fundamentals/${s}`, key, 'fundamentals'), getJson(`real-time/${s}`, key, 'price')]);
  if (fund.status === 'rejected') {
    res.setHeader('Cache-Control', 'no-store');
    const st = fund.reason.status;
    return res.status(st === 404 ? 404 : 502).send(JSON.stringify({ error: fund.reason.message.split(key).join('***') }));
  }
  if (!fund.value || !fund.value.General) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).send(JSON.stringify({ error: `No fundamentals found for ${symbol}.` }));
  }
  let company;
  try {
    company = normalize(fund.value, quote.status === 'fulfilled' ? quote.value : null, symbol);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(e.status || 500).send(JSON.stringify({ error: e.message }));
  }
  company.fetchedAt = new Date().toISOString();
  const body = JSON.stringify(company);
  memo.set(symbol, { t: Date.now(), body });
  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
  return res.status(200).send(body);
}

module.exports = handler;
module.exports.normalize = normalize;
