# Stock Valuation and Projection Tool

A website for valuing a stock and projecting its price from analyst estimates.

- **Lifecycle check:** classifies each company as start-up, hyper growth, operating leverage, capital return or decline, and highlights the valuation metrics that suit that phase.
- **Analyst scenarios:** Bear / Consensus / Bull switch uses the lowest, average or highest analyst estimates for revenue, EPS and EBITDA.
- **Models:** DCF, reverse DCF, two-stage dividend discount model, and multiples (P/E, forward P/E, PEG, P/S, EV/Sales, EV/EBITDA, P/FCF, Rule of 40, dividend and shareholder yield), plus analyst price targets.
- **Projection:** price at the end of the last estimate year from analyst EPS or revenue and your target multiple.

Five fictional sample tickers (NOVA, HYPR, LEVR, CAPR, DCLN) work without any API key.

## How it is built

- `index.html`: the whole front end (no build step).
- `api/company.js`: a Vercel serverless function. `GET /api/company?symbol=AAPL` calls [EODHD](https://eodhd.com) for fundamentals (financial statements, analyst estimates, analyst rating and price target) and the latest price, and returns one normalized company object. The API key never reaches the browser. Responses are cached at Vercel's edge for 6 hours (`s-maxage=21600`), so repeat searches don't use up your EODHD quota.
- `api/search.js`: `GET /api/search?q=apple` uses EODHD's search API (1 call per new query, cached for a day) to suggest matching stocks while you type a company name, ticker or ISIN.
- Tickers use EODHD's `CODE.EXCHANGE` format (`SAP.XETRA`, `VOD.LSE`). A ticker without a suffix is looked up as `.US`.

### What EODHD provides

- Annual analyst estimates for the current and next fiscal year (low / average / high for revenue and EPS, plus analyst count). The Bear / Consensus / Bull switch uses these.
- One average analyst price target and the buy / hold / sell rating counts. EODHD has no low or high price target, so the targets row only shows the consensus value.
- No EBITDA estimates; forward EBITDA is derived from the current EBITDA margin.

## Setup

1. **Get an API key:** sign up at [eodhd.com](https://eodhd.com) and copy the API token from your dashboard. Fundamentals need a plan that includes fundamental data (for example *Fundamentals Data Feed* or *All-In-One*); the free plan only allows 20 calls a day. Each new ticker costs 11 API calls (10 for fundamentals, 1 for the price) and is then cached for 6 hours.
2. **Deploy on Vercel:** in Vercel choose *Add New → Project*, import this GitHub repository, keep the framework preset as *Other* with no build command, and deploy.
3. **Set the key:** in the Vercel project open *Settings → Environment Variables*, add `EODHD_API_KEY` with your token for Production (and Preview if you want), then redeploy (*Deployments → ⋯ → Redeploy*) so the function picks it up. The old `FMP_API_KEY` variable is no longer used and can be deleted.

## Local development

```
npm i -g vercel
vercel link
vercel env pull .env.local   # or create .env.local with EODHD_API_KEY=...
vercel dev
```

## Disclaimer

The models are simplified screening tools and not investment advice.
