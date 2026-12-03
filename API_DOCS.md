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
*   **Key Features:** Quotes, search, company profiles, dividend data, market news.
*   **Auth:** `FINNHUB_API_KEY`, or several keys comma-separated in `FINNHUB_API_KEYS` (rotated; each adds 60 requests a minute). `NEXT_PUBLIC_FINNHUB_API_KEY` still works as a name. No key is sent to the browser.

</details>

<details>
<summary><b>🌍 Saudi and Polish quotes: Yahoo Finance</b></summary>
<br/>

*   **Role:** Delayed quotes for Tadawul (`.SR`) and GPW Warsaw (`.WA`) on the dashboard, stock pages and watchlist, because TradingView embeds block Tadawul and show Warsaw only end of day.
*   **Auth:** None.

</details>

<details>
<summary><b>📊 Charts and widgets: TradingView</b></summary>
<br/>

*   **Role:** Candle charts, heatmaps, financials, technicals and company profiles, as free embeds loaded in the browser.
*   **Auth:** None.

</details>

<details>
<summary><b>🧭 Optional cards: Adanos and AlphAI</b></summary>
<br/>

*   **Adanos:** the sentiment card (Reddit, X, news, Polymarket). Auth: the user's key from Profile → API keys, or `ADANOS_API_KEY` in `.env` as the fallback. Sent as `X-API-Key`.
*   **AlphAI:** the scored news card. Auth: the user's key from Profile → API keys, or `ALPHAI_API_KEY` in `.env` as the fallback. Sent as `Authorization: Bearer`.
*   Saved keys are encrypted with AES-256-GCM under `SECRETS_ENCRYPTION_KEY` (`lib/secrets/`).

</details>

<details>
<summary><b>🗄️ Database: MongoDB Atlas</b></summary>
<br/>

*   **Connection:** Standard URI. Node, Docker and Vercel share one connection; on Cloudflare Workers each request opens its own.
*   **Collections:** `user`, `session` and `account` (Better Auth), `watchlists`, `watchlistlists` (named lists), `alerts`, `rate_limits`, `user_secrets` (encrypted API keys saved in Profile).

</details>

---

<div align="center">
  <sub>Documentation © Open Dev Society. Built with ❤️ for the Open Source Community.</sub>
</div>
