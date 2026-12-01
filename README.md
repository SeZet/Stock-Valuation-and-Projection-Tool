# Stock Valuation and Projection Tool

A website for valuing a stock and projecting its price from analyst estimates.

- **Lifecycle check:** classifies each company as start-up, hyper growth, operating leverage, capital return or decline, and highlights the valuation metrics that suit that phase.
- **Analyst scenarios:** Bear / Consensus / Bull switch uses the lowest, average or highest analyst estimates for revenue, EPS and EBITDA.
- **Models:** DCF, reverse DCF, two-stage dividend discount model, and multiples (P/E, forward P/E, PEG, P/S, EV/Sales, EV/EBITDA, P/FCF, Rule of 40, dividend and shareholder yield), plus analyst price targets.
- **Projection:** price at the end of the last estimate year from analyst EPS or revenue and your target multiple.

Five fictional sample tickers (NOVA, HYPR, LEVR, CAPR, DCLN) work without any API key.

## How it is built

- `index.html`: the whole front end (no build step).
- `api/company.js`: a Vercel serverless function. `GET /api/company?symbol=AAPL` calls Financial Modeling Prep for profile, income statement, cash flow, balance sheet, analyst estimates and price-target consensus, and returns them in one response. The API key never reaches the browser. Responses are cached at Vercel's edge for 6 hours (`s-maxage=21600`), so repeat searches don't use up your FMP request quota.

## Setup

1. **Get an API key:** sign up at [financialmodelingprep.com](https://site.financialmodelingprep.com/developer/docs) and copy the key from your dashboard. Each new ticker costs 6 API requests (cached for 6 hours). Check FMP's pricing page for which plan includes analyst estimates and price targets; if your plan lacks one, the site still loads and says what is missing.
2. **Deploy on Vercel:** in Vercel choose *Add New → Project*, import this GitHub repository, keep the framework preset as *Other* with no build command, and deploy.
3. **Set the key:** in the Vercel project open *Settings → Environment Variables*, add `FMP_API_KEY` with your key for Production (and Preview if you want), then redeploy (*Deployments → ⋯ → Redeploy*) so the function picks it up.

## Local development

```
npm i -g vercel
vercel link
vercel env pull .env.local   # or create .env.local with FMP_API_KEY=...
vercel dev
```

## Disclaimer

The models are simplified screening tools and not investment advice.
