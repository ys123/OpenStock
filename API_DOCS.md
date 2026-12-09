<div align="center">
  <img src="public/assets/images/logo.png" alt="OpenStock Logo" width="120" />
  <h1>OpenStock API & Architecture</h1>
  
  <p>
    <b>Modern. Open. Resilient.</b>
  </p>

  <p>
    <img src="https://img.shields.io/badge/status-active-success?style=for-the-badge" alt="Status" />
    <img src="https://img.shields.io/badge/license-AGPL--3.0-blue?style=for-the-badge" alt="License" />
  </p>
</div>

---

## 🏗️ Architecture Overview

OpenStock is a Next.js app with server actions and MongoDB. Every request is handled inside the app: there are no background jobs or scheduled tasks. Email is only sent for password resets, through Nodemailer.

---

## 🔌 API Integrations

<details>
<summary><b>📈 Stock Data: Finnhub</b></summary>
<br/>

*   **Base URL:** `https://finnhub.io/api/v1`
*   **Key Features:** Quotes, search, company profiles, dividend data.
*   **Auth:** `FINNHUB_API_KEY`, or several keys comma-separated in `FINNHUB_API_KEYS` (rotated; each adds 60 requests a minute). `NEXT_PUBLIC_FINNHUB_API_KEY` still works as a name. No key is sent to the browser.

</details>


<details>
<summary><b>📊 Charts: drawn by the app</b></summary>
<br/>

*   **Role:** The stock page's chart is drawn in the browser with the Lightweight Charts library (Apache-2.0, bundled with the app, see `THIRD_PARTY_NOTICES`) from the stored Tiingo daily bars, through the `getChartData` server action. No outside script or iframe.
*   **Auth:** None (the bars come from the app's own database).

</details>

<details>
<summary><b>📈 Daily bars and dividends: Tiingo; ETF holdings and financials: Alpha Vantage</b></summary>
<br/>

*   **Tiingo:** end-of-day prices (`/tiingo/daily/<ticker>/prices`: open, high, low, close, adjClose, divCash, splitFactor) stored in the `market_daily_bars` collection, ten years per tracked symbol (held, ETF basket, watchlists; at most 30) and then one request per trading day after 16:30 New York. Also IEX quotes and the IEX WebSocket for live prices. Auth: the user's key from Profile → API keys, or `TIINGO_API_KEY`. Sent as `Authorization: Token`.
*   **Alpha Vantage:** `ETF_PROFILE` (holdings, weekly) and `INCOME_STATEMENT` (daily). Auth: the user's key, or `ALPHA_VANTAGE_API_KEY`. Sent as a query parameter (the only way it accepts), never logged.
*   Saved keys are encrypted with AES-256-GCM under `SECRETS_ENCRYPTION_KEY` (`lib/secrets/`).

</details>

<details>
<summary><b>🗄️ Database: MongoDB Atlas</b></summary>
<br/>

*   **Connection:** Standard URI. Node, Docker and Vercel share one connection; on Cloudflare Workers each request opens its own.
*   **Collections:** `user`, `session` and `account` (Better Auth), `watchlists`, `watchlistlists` (named lists), `alerts`, `rate_limits`, `user_secrets` (encrypted API keys saved in Profile), `ledger_*` (the Schwab ledger), `market_daily_bars` (Tiingo daily bars).

</details>

---

<div align="center">
  <sub>Documentation © Open Dev Society. Built with ❤️ for the Open Source Community.</sub>
</div>
