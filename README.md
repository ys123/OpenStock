

<p align="center">
 <a href="https://www.star-history.com/open-dev-society/openstock">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/badge?repo=Open-Dev-Society/OpenStock&type=rank&theme=dark" /><source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/badge?repo=Open-Dev-Society/OpenStock&type=rank" /><img alt="Star History Rank" src="https://api.star-history.com/badge?repo=Open-Dev-Society/OpenStock&type=rank" /></picture> <picture><source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/badge?repo=Open-Dev-Society/OpenStock&type=trending&theme=dark" /><source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/badge?repo=Open-Dev-Society/OpenStock&type=trending" /><img alt="GitHub Trending Repository of the Day" src="https://api.star-history.com/badge?repo=Open-Dev-Society/OpenStock&type=trending" /></picture>
 </a>
</p>

<p align="center">
  <a href="https://trendshift.io/repositories/15728?utm_source=repository-badge&amp;utm_medium=badge&amp;utm_campaign=badge-repository-15728" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/repositories/15728" alt="Open-Dev-Society%2FOpenStock | Trendshift" width="250" height="55"/></a>
  <a href="https://trendshift.io/repositories/15728?utm_source=trendshift-badge&amp;utm_medium=badge&amp;utm_campaign=badge-trendshift-15728" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/trendshift/repositories/15728/daily?language=TypeScript" alt="Open-Dev-Society%2FOpenStock | Trendshift" width="250" height="55"/></a>
  <a href="https://trendshift.io/repositories/15728?utm_source=trendshift-badge&amp;utm_medium=badge&amp;utm_campaign=badge-trendshift-15728" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/trendshift/repositories/15728/weekly?language=TypeScript" alt="Open-Dev-Society%2FOpenStock | Trendshift" width="250" height="55"/></a>
  <a href="https://trendshift.io/repositories/15728?utm_source=trendshift-badge&amp;utm_medium=badge&amp;utm_campaign=badge-trendshift-15728" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/trendshift/repositories/15728/monthly?language=TypeScript" alt="Open-Dev-Society%2FOpenStock | Trendshift" width="250" height="55"/></a>
  <a href="https://idmo.app/p/openstock" target="_blank" rel="noopener noreferrer"><img src="https://idmo.app/badge/openstock" alt="I did my own Bloomberg Terminal" width="250" height="55"/></a>

</p>
<div align="center">
  <br />
  <a href="https://openstock-ods.vercel.app"><img src="./public/assets/images/dashboard.png" alt="OpenStock: the dashboard with the market hours dial, index pulse and live charts" /></a>
  <br />
  <br />

  **[Open OpenStock](https://openstock-ods.vercel.app)** · [Self-host it](#self-hosting) · [Discord](https://discord.gg/JkJ8kfxgxB)

  <br />

  <div>
    <a href="https://github.com/Open-Dev-Society/OpenStock/releases/latest"><img src="https://img.shields.io/github/v/release/Open-Dev-Society/OpenStock?style=for-the-badge&label=release&color=30B27A" alt="Latest release" /></a>
    <img src="https://img.shields.io/badge/-Next.js-black?style=for-the-badge&logoColor=white&logo=next.js&color=000000" alt="Next.js badge" />
    <img src="https://img.shields.io/badge/-TypeScript-black?style=for-the-badge&logoColor=white&logo=typescript&color=3178C6"/>
    <img src="https://img.shields.io/badge/-Tailwind%20CSS-black?style=for-the-badge&logoColor=white&logo=tailwindcss&color=38B2AC"/>
    <img src="https://img.shields.io/badge/-shadcn/ui-black?style=for-the-badge&logoColor=white&logo=shadcnui&color=000000"/>
    <img src="https://img.shields.io/badge/-Better%20Auth-black?style=for-the-badge&logoColor=white&logo=betterauth&color=000000"/>
    <img src="https://img.shields.io/badge/-MongoDB-black?style=for-the-badge&logoColor=white&logo=mongodb&color=00A35C"/>
    <img src="https://img.shields.io/badge/-Finnhub-black?style=for-the-badge&logoColor=white&color=30B27A"/>
    <img src="https://img.shields.io/badge/-Docker-black?style=for-the-badge&logoColor=white&logo=docker&color=2496ED"/>
  </div>
</div>

# OpenStock

**Markets, minus the paywall.** OpenStock is a free, open-source alternative to expensive market platforms: track prices, watch the whole market and dig into company insights. Use it at [openstock-ods.vercel.app](https://openstock-ods.vercel.app), or run your own copy with every feature.

> [!NOTE]
> OpenStock is community-built and not a brokerage. Market data may be delayed depending on the provider and your setup. Nothing here is financial advice.

## 📋 Table of Contents

1. 🔋 [Features](#features)
2. ⏱️ [How fresh is the data](#data-freshness)
3. ⚙️ [Tech stack](#tech-stack)
4. 🤸 [Quick start](#quick-start)
5. 🔐 [Environment variables](#environment-variables)
6. 🐳 [Self-hosting](#self-hosting): Docker, prebuilt image, one-click deploys, Railway, Vercel
7. 🧱 [Project structure](#project-structure)
8. 📡 [How it works](#data--integrations)
9. 🌍 [Market support](#market-support)
10. 🧪 [Scripts and tests](#scripts--tooling)
11. 🤝 [Contributing](#contributing)
12. 🏆 [Contributors](#contributors)
13. 🛡️ [Security](#security)
14. 📜 [License](#license)
15. 🌱 [Open Dev Society manifesto](#manifesto)
16. 🙏 [Acknowledgements](#acknowledgements)

## 🔋 Features <a name="features"></a>

**Markets**
- Search every exchange Finnhub covers with **⌘K**, and keep stocks open as browser-style tabs.

**Stock pages**
- Two views of the same page. A symbol in your plan (in the basket or the stock plans of the policy in force, or held) opens on the **decision view**; any other symbol has the **watch view** only, and a symbol in the plan can switch to it (`?view=watch` / `?view=plan`). A symbol added to the plan joins once the cooling-off period ends.
- Decision view: a price chart drawn by the app itself from stored Tiingo daily bars (no outside chart script): weekly, since the first buy, with the after-tax total return (distributions reinvested after the withholding rate in Profile, default 30%) as the main line, the price as a thin line, your buys, average cost, ex-dates, splits, confirmed events and earnings, this week's limit from the order card, and last year's 90% four-week range after the last close (not a forecast). No volume, indicators or drawing tools. Symbols Tiingo doesn't cover show an empty state.
- Watch view: 1 day to all history, daily, weekly or monthly, after-tax or before-tax total return or the price (candles for the price), up to four symbols compared from 0%, and a table of each symbol's return, annualized return, deepest drawdown with its dates, volatility and trailing 12-month distributions after withholding. No buys, cost, limit or order link.
- The 1-day view: five-minute bars from Tiingo's IEX endpoint (regular hours) with the live price folded into the last bar and yesterday's close as a line. IEX is one exchange, so no volume. With the Tiingo plan set to Power the bars refresh every minute; on Starter at most every 15 minutes.
- Dividend history from Tiingo; for an ETF its holdings and fund facts, for a stock its annual income statement (Alpha Vantage).
- No technical indicators, sentiment or scored news: nothing that points attention at short-term price moves.

**Watch page (/market)**
- Symbol search, the last eight symbols you opened, and one comparison chart: QQQI and QQQ plus the other ETFs of your basket. No order card, alerts, notifications, movers or indicators.
- Time spent there is recorded (first-party, `behavior_events`) and shown on /performance beside off-plan trades and policy changes. If watching is followed by an off-plan action within four weeks, /market asks once whether focus mode should hide it too (Profile → Focus mode can change it back).

**Stock plans (IBKR)**
- On a stock's page, "My plan" holds your loss budget, the number of buys (4–12, default 8) and the starting week, plus a reason card: why, three facts (never prices) that would make the reason not hold, and the questions to answer at a 30% drawdown. Saving the reason card again makes a new version; old ones stay on /performance.
- The position cap is twice the loss budget at cost. /plan shows one order a week per stock, on the week's first trading day: Symbol, Amount and Limit (last close plus the 95th percentile of 60 sessions' opening gaps, 0.3%–5%; +3% for stocks listed under 60 sessions). No plan or no reason card: no order, only what to fill in.
- A week with a confirmed lockup expiry or index change gets no order and the batch moves one week. Earnings and Form 4/144 never hold a week.
- Plan changes are policy versions with the usual cooling-off. A holding 30% or more below its average cost gets one review card on the Overview (the reason still holds / no longer holds), at most once per 30 days. No sell button, no stop orders, no views on any stock, no automatic orders.

**Watchlist and alerts**
- A starred watchlist of up to 50 stocks, plus up to 10 named lists of 50, saved to your account. File a stock into a list from any watchlist row or straight from search.
- A one-line "why I want to buy it" note on each starred stock, saved to your account.
- Price alerts above or below a target (moving-average alerts saved earlier are listed as retired and never fire). Paused in this version: nothing checks prices, so saved alerts are kept but never fire, and new ones can't be set.

**Accounts**
- Email and password, plus Google and GitHub sign-in when configured; password reset and a profile page.
- Your own Tiingo and Alpha Vantage keys in Profile → API keys, stored encrypted (see [API keys](#api-keys)).
- Rate-limited sign-in, sign-up and password reset; resetting your password signs out your other devices.

**Languages and devices**
- The app, sign-in pages and the password reset email in Simplified Chinese (the default) and English, from the Language menu in the sidebar.
- Fits phones and tablets from 320px wide.

## ⏱️ How fresh is the data <a name="data-freshness"></a>

Charts are drawn from Tiingo's end-of-day bars (US listings only), so they show the last completed session. Quotes and watchlist prices come from Finnhub:

| | Quotes | Price alerts | Cost |
|---|---|---|---|
| **Community**: [openstock-ods.vercel.app](https://openstock-ods.vercel.app) | Every hour, shared by everyone | No | Free |
| **Self-hosted** | Every hour, or every 15 seconds with `NEXT_PUBLIC_OPENSTOCK_DATA_MODE=realtime` and your own Finnhub keys | Paused (nothing checks prices) | Free |


## ⚙️ Tech stack <a name="tech-stack"></a>

| | |
|---|---|
| App | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui and Radix, next-intl (Simplified Chinese, English) |
| Accounts and data | Better Auth, MongoDB with Mongoose |
| Market data | Tiingo (daily bars, dividends, live prices), Finnhub (search, profiles, quotes), Alpha Vantage (ETF holdings, financials); charts drawn with Lightweight Charts |
| Email | Nodemailer (Gmail), for password reset only |
| Hosting | Vercel; a Docker image on GitHub Container Registry for self-hosting |

## 🤸 Quick start <a name="quick-start"></a>

You need Node.js 22 LTS, a MongoDB database (a free Atlas cluster, or the [Docker setup](#docker-setup)) and a free [Finnhub](https://finnhub.io) key.

```bash
git clone https://github.com/Open-Dev-Society/OpenStock.git
cd OpenStock
npm ci
cp .env.example .env         # fill in MONGODB_URI, BETTER_AUTH_SECRET and FINNHUB_API_KEY
node scripts/check-env.mjs   # checks your .env
npm run test:db              # checks the MongoDB connection
npm run dev                  # http://localhost:3000
```

For production: `npm run build && npm start`.

## 🔐 Environment variables <a name="environment-variables"></a>

Every variable is listed with comments in [`.env.example`](.env.example). The ones that matter:

| Variable | Needed | What it's for |
|---|---|---|
| `MONGODB_URI` | Yes | Your MongoDB database |
| `BETTER_AUTH_SECRET` | Yes | Signs sessions. Generate it with `openssl rand -hex 32`. Auth refuses to run in production without it |
| `BETTER_AUTH_URL` | Yes | The app's public URL, used for auth callbacks and links in emails |
| `FINNHUB_API_KEY` | Yes | Market data. Or put several free keys, comma-separated, in `FINNHUB_API_KEYS`: they're rotated, and each adds 60 requests a minute |
| `NEXT_PUBLIC_OPENSTOCK_DATA_MODE` | No | `cached` (hourly, the default) or `realtime` (every 15 seconds). Fixed when the app is built: rebuild after changing it |
| `NODEMAILER_EMAIL`, `NODEMAILER_PASSWORD` | No | Password reset emails through Gmail, with an app password. Without them, "Forgot password" is turned off |
| `SECRETS_ENCRYPTION_KEY` | No | Encrypts the keys saved in Profile → API keys. 32 random bytes as base64: `openssl rand -base64 32`. Without it, keys can't be saved there |
| `ALPHA_VANTAGE_API_KEY` | No | Server-wide fallback Alpha Vantage key (ETF holdings weekly, annual income statements), used when a user hasn't saved their own. Free plan: 25 requests a day |
| `TIINGO_API_KEY` | Yes (for the order card) | Server-wide Tiingo key: the one source of daily bars and dividends, stored in MongoDB (`market_daily_bars`: ten years per tracked symbol, then one request a trading day), and quotes Finnhub can't give. Free plan: 50 requests an hour; the server caps itself at 40 an hour and 200 a day. With a key, on-screen US prices also stream live from Tiingo's IEX WebSocket (one shared server-side connection, relayed to the browser as Server-Sent Events) |
| `TIINGO_WS_THRESHOLD` | No | Tiingo WebSocket level: `6` (default, Tiingo reference price, free accounts) or `5`/`0` (IEX trades/quotes, need IEX's data agreement on the Tiingo account) |
| `CRON_SECRET` | No (yes for the daily IBKR pull and daily-bar fill) | Secret the router's crontab sends to `POST /api/ledger/ibkr-sync` and `POST /api/market/sync-bars`. At least 16 characters: `openssl rand -hex 24`. Without it the route answers 401 |
| `TIINGO_PLAN` | No | `starter` (default) or `power`: the Tiingo plan of `TIINGO_API_KEY`. `power` raises the app's own caps to 8,000 requests an hour and 80,000 a day (Tiingo Power allows 10,000 and 100,000), up to 500 tracked symbols, 500 requests per background fill and 200 ETF checks per user per ten minutes. A key saved in Profile → API keys has its own Starter / Power choice there |
| `OWNER_EMAIL` | No | The instance owner's sign-in email. When `TIINGO_API_KEY` is empty, the daily-bar fill (no signed-in user) uses only the owner's saved Tiingo key, never another account's. Without it, the account that signed up first is the owner |
| `DISABLE_SIGNUP` | No | `true` refuses new accounts (email and social). Existing accounts sign in as usual. For a private instance, set it once your own account exists |
| `GOOGLE_CLIENT_ID` / `_SECRET`, `GITHUB_CLIENT_ID` / `_SECRET` | No | Social sign-in. Callbacks: `<BETTER_AUTH_URL>/api/auth/callback/google` and `/github` |

`NEXT_PUBLIC_FINNHUB_API_KEY` still works as a name for the Finnhub key. No key is ever sent to the browser.

### API keys <a name="api-keys"></a>

Tiingo (daily bars, dividends, live prices) and Alpha Vantage (ETF holdings, financials) need an API key. Each user can enter their own in **Profile → API keys**:

- Saving or removing a key asks for your password. The key is tried once against the provider first: a key it rejects (401/403) isn't saved; if the provider can't be reached or is out of quota, the key is saved anyway and marked as unchecked.
- Keys are encrypted with AES-256-GCM under `SECRETS_ENCRYPTION_KEY` and stored in the `user_secrets` collection (ciphertext, IV, tag and, for keys of 16+ characters, the last four characters). The key itself is never stored, logged or sent back to the browser, and is put in a URL only for Alpha Vantage, which accepts it nowhere else (that URL is never logged).
- Your own key is used first, then the server's `TIINGO_API_KEY` / `ALPHA_VANTAGE_API_KEY` from `.env`.
- Changing `SECRETS_ENCRYPTION_KEY` makes saved keys unreadable; Profile says so and the keys have to be entered again.
- Finnhub (market data) stays a server key in `.env`; Profile only shows whether it's configured.
- Alpha Vantage has two jobs: an ETF's holdings (`ETF_PROFILE`, cached a week) and a stock's annual income statement (cached a day).
- Over plain HTTP the card still saves keys but warns that they cross your network unencrypted.

## 🐳 Self-hosting <a name="self-hosting"></a>

### Docker Compose <a name="docker-setup"></a>

Runs OpenStock and MongoDB together. MongoDB is only reachable inside the Docker network; it isn't published on your machine.

1. Fill in `.env` (see above). For the bundled database, choose a password and use it in both places. Letters and digits are simplest; `@ : / ? #` must be percent-encoded in the URI.
   ```env
   MONGO_ROOT_PASSWORD=change-me
   MONGODB_URI=mongodb://root:change-me@mongodb:27017/openstock?authSource=admin
   ```
2. Start it: `docker compose up -d --build`
3. Open http://localhost:3000

The image build needs no secrets: every variable is read when the container starts, except `NEXT_PUBLIC_OPENSTOCK_DATA_MODE`, which Compose passes to the build from `.env`. Data lives in the `mongo-data` volume, and the MongoDB password is only applied when that volume is first created.

### Prebuilt image

Every push to `strip-marketing` (or a manual run of the **Docker image (arm64)** workflow) builds a `linux/arm64` image on GitHub's native arm64 runner and publishes `ghcr.io/ys123/openstock`, tagged `latest`, `strip-marketing` and `sha-<commit>`. To use it, replace `build:` (and its `context`/`args`) under `openstock` in `docker-compose.yml` with:

```yaml
    image: ghcr.io/ys123/openstock:latest
```

then run `docker compose pull && docker compose up -d`. The prebuilt image runs in cached mode; build it yourself for realtime. If the package is private, run `docker login ghcr.io -u <github-user>` first, with a personal access token that has `read:packages` as the password.

### Checking the Tiingo key

**Profile → API keys → Tiingo → Test connection** runs the check with the key the app actually uses: the one saved in Profile (encrypted in MongoDB), or `TIINGO_API_KEY` when none is saved. The key never goes back to the browser. It runs three checks and shows each as PASS or FAIL:

1. **REST:** QQQI daily prices for the last 30 days, with `divCash`, `adjClose` and `splitFactor` present on every row. This request counts against the app's Tiingo budget and is recorded with the other Tiingo requests.
2. **WebSocket:** subscribe to QQQI on the IEX WebSocket at `thresholdLevel` 6 and wait up to 30 seconds for a price. Outside market hours no price is expected: "connected and subscribed, market closed" is a pass.
3. **Requests used:** how many REST requests the check made.

The same checks (`lib/market/tiingo-check.mjs`) run from the command line with a key you pass in, waiting up to 60 seconds. The script never prints the key, only its last four characters:

```sh
read -rs K && docker exec -e TIINGO_API_KEY="$K" openstock node scripts/check-tiingo.mjs; unset K
```

### Backups and restore drill <a name="backups"></a>

`scripts/backup-mongo.sh` dumps the whole MongoDB instance to `/mnt/nvme0n1p1/openstock/backups/<date>.archive.gz` with `mongodump --archive --gzip`. It keeps the newest 30 archives.

- If `/mnt/nvme0n1p1/openstock/schwab-csv/` exists, the original Schwab CSV exports in it are copied into `backups/csv/`.
- With `BACKUP_REMOTE=user@host:/path` set, the backup folder is also copied there with `rsync`.
- The script reads the MongoDB root password inside the container, so the password never appears on the command line or in the script.

**What is not backed up.** `.env` and `SECRETS_ENCRYPTION_KEY` are left out. Keep the key safe on its own. The API keys stored in the database are encrypted with it, so without the key a restored database only needs the keys typed in again.

Run it every day at 03:00 router time. Copy both scripts next to `docker-compose.yml`, then add one line to the router's crontab (`crontab -e`, or `/etc/crontabs/root` on OpenWrt):

```sh
0 3 * * * /mnt/nvme0n1p1/openstock/scripts/backup-mongo.sh >> /mnt/nvme0n1p1/openstock/backups/backup.log 2>&1
```

On OpenWrt, run `/etc/init.d/cron restart` after editing.

**Restore drill.** Do this after the first backup, then now and then:

```sh
/mnt/nvme0n1p1/openstock/scripts/backup-mongo.sh
/mnt/nvme0n1p1/openstock/scripts/restore-check.sh /mnt/nvme0n1p1/openstock/backups/$(date +%F).archive.gz
```

- **What it does.** `restore-check.sh` runs `mongorestore --archive --gzip --drop` into a scratch database, `openstock_restore`. The live database is never written.
- **What it checks.** It compares every ledger collection with the live one: the same number of documents, and the same SHA-256 over all of them. It prints `ledger matches` and drops the scratch database. Set `KEEP_RESTORE=1` to keep the scratch database for a look.
- **A real restore.** Stop the app, then run
  `docker exec -i openstock-mongodb sh -c 'mongorestore --archive --gzip --drop -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' < backups/<date>.archive.gz`.
  Start the app again and check the reconciliation card on `/ledger` against your latest Schwab statement.

### Daily IBKR pull <a name="ibkr"></a>

IBKR's activity comes in through the Flex Web Service: no IB Gateway, and no IBKR username or password is stored.

**In IBKR (once).**
1. Client Portal → Performance & Reports → Flex Queries → create an **Activity Flex Query**. Format XML. Sections: Trades, Cash Transactions, Open Positions, Cash Report, Corporate Actions. Period **Last 30 Calendar Days** (Delivery Configuration → Period). Save it and note its **Query ID**.
2. On the same page, open **Flex Web Service Configuration**, enable it and generate the **Current Token** with the longest validity. If your home IP is fixed, add it to the whitelist. Note the expiry date.
3. In OpenStock: Profile → Broker connection → IBKR. Enter the token, Query ID and expiry, save with your password, then press **Test connection**.

**On the router.** Put `CRON_SECRET=<openssl rand -hex 24>` in `.env`, recreate the app container (if compose publishes the port on the LAN address only, also add `OPENSTOCK_URL=http://192.168.100.1:3000`; the scripts read it, the app ignores it), copy `scripts/ibkr-sync.sh` next to the backup script, and add to the crontab. The pull runs at 09:00 Singapore time, after the US close. Check the router's time zone with `date`. If it shows UTC, use `0 1 * * *` instead.

```sh
0 9 * * * /mnt/nvme0n1p1/openstock/scripts/ibkr-sync.sh >> /mnt/nvme0n1p1/openstock/backups/ibkr-sync.log 2>&1
```

- **Each pull.** It fetches the last 30 calendar days, so a few missed days (router off, IBKR down) are caught up by the next pull. Rows already in the ledger (same `tradeID` / `transactionID`) are skipped, and the result is written to `provider_events` (provider `ibkr`).
- **Unknown Cash Transactions type.** If the pull has a type the ledger hasn't seen, the whole batch waits until you classify it on `/ledger`.
- **History.** For the time before the daily pull, run the same Flex Query in Client Portal once per year with a custom date range and upload each XML on `/ledger` → IBKR.
- **Token expiry.** Overview warns 14 days before the token expires. After that the daily pull stops until a new token is saved.

### Daily-bar fill <a name="sync-bars"></a>

Stored daily bars are otherwise only brought up to date when a page reads them, so a symbol that is only on a watchlist (the watchlist shows live prices, not daily bars) was never stored. `POST /api/market/sync-bars` fills every tracked symbol (held, basket, watchlists; at most 30, unchanged) without waiting for a page: symbols with nothing stored first, then the most out of date. One run makes at most 20 Tiingo requests, inside the shared budget (40 an hour, 200 a day); whatever is left waits for the next run. Each symbol's last failure (unknown symbol, no data, 429, network) shows in Profile → Data sources, and every run writes one `provider_events` row (provider `tiingo`, job `sync-bars`).

On the router, with the same `CRON_SECRET`, copy `scripts/sync-bars.sh` (it stands alone and runs from any directory) and add a second crontab line at 06:00 Singapore time, after the US close (`0 22 * * *` if the router runs on UTC), then `/etc/init.d/cron restart`:

```sh
0 6 * * * /mnt/nvme0n1p1/openstock/scripts/sync-bars.sh >> /mnt/nvme0n1p1/openstock/backups/sync-bars.log 2>&1
```

### One-click deploys

[![Deploy on RepoCloud](https://d16t0pc4846x52.cloudfront.net/deploylobe.svg)](https://repocloud.io/details/OpenStock/)
[![Deploy to ZopDay](https://zop.dev/deploytozopday-inkhard.svg)](https://zop.dev/zopday/app/deploy?repo=https://github.com/Open-Dev-Society/OpenStock&port=3000&name=openstock&utm_source=github&utm_medium=one_click&utm_content=openstock)
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/openstock-1?utm_medium=integration&utm_source=template&utm_campaign=generic)

### Railway <a name="deploy-on-railway"></a>

OpenStock ships a [`railway.json`](railway.json) that builds the `Dockerfile`, checks health on `/sign-in` and restarts on failure. The template above sets everything up; to do it by hand:

1. Create a project and add a **MongoDB** database (`+ New → Database → MongoDB`).
2. Add a service from this repository (`+ New → GitHub Repo`).
3. In the service's **Variables**, set:
   ```env
   MONGODB_URI=${{MongoDB.MONGO_URL}}
   BETTER_AUTH_SECRET=${{secret(32)}}
   BETTER_AUTH_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
   FINNHUB_API_KEY=your_finnhub_key
   NODEMAILER_EMAIL=youraddress@gmail.com
   NODEMAILER_PASSWORD=your_gmail_app_password
   ```
4. Under **Settings → Networking**, generate a public domain and redeploy.

To turn on realtime mode, also set `NEXT_PUBLIC_OPENSTOCK_DATA_MODE=realtime`; Railway passes it to the build.

### Vercel

Import the repository, and set the variables above for Production. [`vercel.json`](vercel.json) pins functions to Mumbai (`bom1`), next to the hosted database; change it to the region nearest yours.

## 🧱 Project structure <a name="project-structure"></a>

```
app/
  (auth)/         sign-in, sign-up, forgot-password, reset-password
  (root)/         the signed-in app: dashboard, watchlist, stocks/[symbol], profile
  api/            auth/[...all] (Better Auth), quotes (live prices)
components/       shell/ (sidebar, tabs), stocks/, watchlist/, profile/, forms/, ui/ (shadcn)
database/         MongoDB connection and models (watchlist, named lists, alert, user secret)
lib/
  actions/        server actions: auth, profile, API keys, watchlist, named lists, alerts, Finnhub, dividends, fundamentals, ledger
  better-auth/    auth setup (connects to MongoDB on first use, so builds need no database)
  secrets/        encryption of saved API keys, and picking the key a card uses
  nodemailer/     the password reset email
  markets.ts      the dashboard's markets            market-data.ts   cached vs realtime
  rate-limit.ts   MongoDB-backed limits for auth and live quotes
i18n/, messages/  next-intl setup and the Simplified Chinese and English strings
middleware.ts     app pages redirect signed-out visitors to sign-in
scripts/          check-env.mjs, test-db.mjs, and one-off maintenance scripts
__tests__/        Vitest tests
```

## 📡 How it works <a name="data--integrations"></a>

- **Finnhub**: search, quotes and company profiles. Responses are cached and shared (for an hour, or 15 seconds in realtime mode), with timeouts and a key pool, so a slow upstream never hangs a page.
- **Tiingo**: daily bars and dividends, stored in MongoDB (`market_daily_bars`), and live prices over its IEX WebSocket.
- **Alpha Vantage**: ETF holdings and annual income statements.
- **Charts**: drawn in the browser from the stored daily bars with the Lightweight Charts library (Apache-2.0); see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
- **Better Auth with MongoDB**: accounts and sessions. Pages and server actions check the session on the server; the middleware only redirects signed-out visitors.
- **Email**: Nodemailer (Gmail) sends only the password reset email. There are no background jobs: no welcome email, no digest, and price alerts are paused.

## 🌍 Market support <a name="market-support"></a>

| Market | Charts (Tiingo daily bars) | Quotes, watchlist prices, alerts (Finnhub free) |
|---|---|---|
| 🇺🇸 United States | End of day | Yes |
| Crypto (Binance pairs) | No | Yes |
| Everywhere else | No (empty state) | No |

The full table, and why some markets are limited, is in [MARKET_SUPPORT.md](MARKET_SUPPORT.md).

## 🧪 Scripts and tests <a name="scripts--tooling"></a>

| Command | What it does |
|---|---|
| `npm run dev` | Development server (Turbopack) |
| `npm run build`, `npm start` | Production build and server |
| `npm test` | Vitest tests (`npm run test:watch` to keep watching) |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type check. Builds skip type errors, so run this before opening a PR |
| `npm run e2e:screens` | Builds, seeds an in-memory MongoDB with demo data and screenshots nine pages (incl. `/stocks/QQQI`, `/stocks/SCHD`, `/market`) at 375, 1280 and 1440 px into `screens/`; fails on sideways scroll, console errors, outside chart requests or order information on a watch page |
| `npm run test:db` | Checks the MongoDB connection |
| `node scripts/check-env.mjs` | Checks your `.env` |

## 🤝 Contributing <a name="contributing"></a>

You belong here. Whether you're a student, a self-taught dev or a seasoned engineer, contributions are welcome.

1. Pick a [good first issue](https://github.com/Open-Dev-Society/OpenStock/issues?q=is%3Aopen+label%3A%22good+first+issue%22), or open an issue to talk about an idea or a bug first.
2. Fork the repo, branch from `main`, then `npm ci` and `cp .env.example .env`.
3. Keep the pull request focused: a test for new logic, a screenshot for UI changes.
4. Before you open it, run `npm test`, `npx tsc --noEmit` and `npm run lint`.

Every merged pull request, and every issue that leads to a fix, is credited below. Be kind, guide beginners, no gatekeeping: that's the Open Dev Society way. Participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md).

## 🏆 Contributors <a name="contributors"></a>

OpenStock is built by everyone below: the people who wrote the code and the people whose issues led to a fix.

[@ravixalgorithm](https://github.com/ravixalgorithm) founded and maintains OpenStock, and built it from the ground up: authentication, UI design, API and AI integration, and deployment.

<table>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/ravixalgorithm"><img src="https://github.com/ravixalgorithm.png?size=96" width="56" height="56" alt="ravixalgorithm"/><br/><sub><b>ravixalgorithm</b></sub></a><br/><sub>Maintainer · 54 PRs</sub></td>
    <td align="center" width="16%"><a href="https://github.com/keshav-005"><img src="https://github.com/keshav-005.png?size=96" width="56" height="56" alt="keshav-005"/><br/><sub><b>keshav-005</b></sub></a><br/><sub>7 PRs</sub></td>
    <td align="center" width="16%"><a href="https://github.com/ahmaddirar-ios"><img src="https://github.com/ahmaddirar-ios.png?size=96" width="56" height="56" alt="ahmaddirar-ios"/><br/><sub><b>ahmaddirar-ios</b></sub></a><br/><sub>3 PRs</sub></td>
    <td align="center" width="16%"><a href="https://github.com/gugamorato-svg"><img src="https://github.com/gugamorato-svg.png?size=96" width="56" height="56" alt="gugamorato-svg"/><br/><sub><b>gugamorato-svg</b></sub></a><br/><sub>3 PRs</sub></td>
    <td align="center" width="16%"><a href="https://github.com/octo-patch"><img src="https://github.com/octo-patch.png?size=96" width="56" height="56" alt="octo-patch"/><br/><sub><b>octo-patch</b></sub></a><br/><sub>3 PRs</sub></td>
    <td align="center" width="16%"><a href="https://github.com/pawisoon"><img src="https://github.com/pawisoon.png?size=96" width="56" height="56" alt="pawisoon"/><br/><sub><b>pawisoon</b></sub></a><br/><sub>3 PRs</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/akoweicollinxx"><img src="https://github.com/akoweicollinxx.png?size=96" width="56" height="56" alt="akoweicollinxx"/><br/><sub><b>akoweicollinxx</b></sub></a><br/><sub>2 PRs</sub></td>
    <td align="center" width="16%"><a href="https://github.com/alexander-schneider"><img src="https://github.com/alexander-schneider.png?size=96" width="56" height="56" alt="alexander-schneider"/><br/><sub><b>alexander-schneider</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/BambaSatoru"><img src="https://github.com/BambaSatoru.png?size=96" width="56" height="56" alt="BambaSatoru"/><br/><sub><b>BambaSatoru</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/Bortlesboat"><img src="https://github.com/Bortlesboat.png?size=96" width="56" height="56" alt="Bortlesboat"/><br/><sub><b>Bortlesboat</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/chinnsenn"><img src="https://github.com/chinnsenn.png?size=96" width="56" height="56" alt="chinnsenn"/><br/><sub><b>chinnsenn</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/Chukwuebuka-2003"><img src="https://github.com/Chukwuebuka-2003.png?size=96" width="56" height="56" alt="Chukwuebuka-2003"/><br/><sub><b>Chukwuebuka-2003</b></sub></a><br/><sub>1 PR</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/cosark"><img src="https://github.com/cosark.png?size=96" width="56" height="56" alt="cosark"/><br/><sub><b>cosark</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/cosmind-rusu"><img src="https://github.com/cosmind-rusu.png?size=96" width="56" height="56" alt="cosmind-rusu"/><br/><sub><b>cosmind-rusu</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/CrixusWen"><img src="https://github.com/CrixusWen.png?size=96" width="56" height="56" alt="CrixusWen"/><br/><sub><b>CrixusWen</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/dajiaohuang"><img src="https://github.com/dajiaohuang.png?size=96" width="56" height="56" alt="dajiaohuang"/><br/><sub><b>dajiaohuang</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/ettoreciolli"><img src="https://github.com/ettoreciolli.png?size=96" width="56" height="56" alt="ettoreciolli"/><br/><sub><b>ettoreciolli</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/fuxicodex"><img src="https://github.com/fuxicodex.png?size=96" width="56" height="56" alt="fuxicodex"/><br/><sub><b>fuxicodex</b></sub></a><br/><sub>1 PR</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/inshu5757"><img src="https://github.com/inshu5757.png?size=96" width="56" height="56" alt="inshu5757"/><br/><sub><b>inshu5757</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/kuishou68"><img src="https://github.com/kuishou68.png?size=96" width="56" height="56" alt="kuishou68"/><br/><sub><b>kuishou68</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/makeev"><img src="https://github.com/makeev.png?size=96" width="56" height="56" alt="makeev"/><br/><sub><b>makeev</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/mhatipog"><img src="https://github.com/mhatipog.png?size=96" width="56" height="56" alt="mhatipog"/><br/><sub><b>mhatipog</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/mjmcg"><img src="https://github.com/mjmcg.png?size=96" width="56" height="56" alt="mjmcg"/><br/><sub><b>mjmcg</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/Mubashirrrr"><img src="https://github.com/Mubashirrrr.png?size=96" width="56" height="56" alt="Mubashirrrr"/><br/><sub><b>Mubashirrrr</b></sub></a><br/><sub>1 PR</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/muskanbandta23"><img src="https://github.com/muskanbandta23.png?size=96" width="56" height="56" alt="muskanbandta23"/><br/><sub><b>muskanbandta23</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/nb-src"><img src="https://github.com/nb-src.png?size=96" width="56" height="56" alt="nb-src"/><br/><sub><b>nb-src</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/NicolasBohn"><img src="https://github.com/NicolasBohn.png?size=96" width="56" height="56" alt="NicolasBohn"/><br/><sub><b>NicolasBohn</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/parmeetkxur"><img src="https://github.com/parmeetkxur.png?size=96" width="56" height="56" alt="parmeetkxur"/><br/><sub><b>parmeetkxur</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/samki6576"><img src="https://github.com/samki6576.png?size=96" width="56" height="56" alt="samki6576"/><br/><sub><b>samki6576</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/TPTBusiness"><img src="https://github.com/TPTBusiness.png?size=96" width="56" height="56" alt="TPTBusiness"/><br/><sub><b>TPTBusiness</b></sub></a><br/><sub>1 PR</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/Yi-111-a"><img src="https://github.com/Yi-111-a.png?size=96" width="56" height="56" alt="Yi-111-a"/><br/><sub><b>Yi-111-a</b></sub></a><br/><sub>1 PR</sub></td>
    <td align="center" width="16%"><a href="https://github.com/nexitpl"><img src="https://github.com/nexitpl.png?size=96" width="56" height="56" alt="nexitpl"/><br/><sub><b>nexitpl</b></sub></a><br/><sub>6 issues</sub></td>
    <td align="center" width="16%"><a href="https://github.com/soarkit"><img src="https://github.com/soarkit.png?size=96" width="56" height="56" alt="soarkit"/><br/><sub><b>soarkit</b></sub></a><br/><sub>6 issues</sub></td>
    <td align="center" width="16%"><a href="https://github.com/a-lacruz"><img src="https://github.com/a-lacruz.png?size=96" width="56" height="56" alt="a-lacruz"/><br/><sub><b>a-lacruz</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/aaronwork1205"><img src="https://github.com/aaronwork1205.png?size=96" width="56" height="56" alt="aaronwork1205"/><br/><sub><b>aaronwork1205</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/brainistry10"><img src="https://github.com/brainistry10.png?size=96" width="56" height="56" alt="brainistry10"/><br/><sub><b>brainistry10</b></sub></a><br/><sub>1 issue</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/cn-zeus-jp"><img src="https://github.com/cn-zeus-jp.png?size=96" width="56" height="56" alt="cn-zeus-jp"/><br/><sub><b>cn-zeus-jp</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/danieldanielecki"><img src="https://github.com/danieldanielecki.png?size=96" width="56" height="56" alt="danieldanielecki"/><br/><sub><b>danieldanielecki</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/Greatz08"><img src="https://github.com/Greatz08.png?size=96" width="56" height="56" alt="Greatz08"/><br/><sub><b>Greatz08</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/juipeter-pixel"><img src="https://github.com/juipeter-pixel.png?size=96" width="56" height="56" alt="juipeter-pixel"/><br/><sub><b>juipeter-pixel</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/k2alzhang"><img src="https://github.com/k2alzhang.png?size=96" width="56" height="56" alt="k2alzhang"/><br/><sub><b>k2alzhang</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/khajaG321"><img src="https://github.com/khajaG321.png?size=96" width="56" height="56" alt="khajaG321"/><br/><sub><b>khajaG321</b></sub></a><br/><sub>1 issue</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/kumetin"><img src="https://github.com/kumetin.png?size=96" width="56" height="56" alt="kumetin"/><br/><sub><b>kumetin</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/maplelaef0320"><img src="https://github.com/maplelaef0320.png?size=96" width="56" height="56" alt="maplelaef0320"/><br/><sub><b>maplelaef0320</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/maxsyst"><img src="https://github.com/maxsyst.png?size=96" width="56" height="56" alt="maxsyst"/><br/><sub><b>maxsyst</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/raclure"><img src="https://github.com/raclure.png?size=96" width="56" height="56" alt="raclure"/><br/><sub><b>raclure</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/saschabrockel"><img src="https://github.com/saschabrockel.png?size=96" width="56" height="56" alt="saschabrockel"/><br/><sub><b>saschabrockel</b></sub></a><br/><sub>1 issue</sub></td>
    <td align="center" width="16%"><a href="https://github.com/soonfatt"><img src="https://github.com/soonfatt.png?size=96" width="56" height="56" alt="soonfatt"/><br/><sub><b>soonfatt</b></sub></a><br/><sub>1 issue</sub></td>
  </tr>
  <tr>
    <td align="center" width="16%"><a href="https://github.com/Terry0930"><img src="https://github.com/Terry0930.png?size=96" width="56" height="56" alt="Terry0930"/><br/><sub><b>Terry0930</b></sub></a><br/><sub>1 issue</sub></td>
  </tr>
</table>

Also thanks to **Priyanshuu00007**, who designed the OpenStock logo and visual identity, and **koevoet1221**, who fixed the MongoDB Docker build. Their GitHub accounts are no longer available, so they aren't linked above.

Want to be here? Pick a [good first issue](https://github.com/Open-Dev-Society/OpenStock/issues?q=is%3Aopen+label%3A%22good+first+issue%22) or report a bug you hit.

## 🛡️ Security <a name="security"></a>

Found a vulnerability? Please don't open a public issue. [Report it privately on GitHub](https://github.com/Open-Dev-Society/OpenStock/security/advisories/new); we'll work on a fix with you and credit you.

## 📜 License <a name="license"></a>

OpenStock is and will remain free and open for everyone. It's licensed under [AGPL-3.0](LICENSE): if you modify, redistribute or deploy it (including as a web service), you must release your source code under the same license and credit the original authors.

## 🌱 Open Dev Society manifesto <a name="manifesto"></a>

We live in a world where knowledge is hidden behind paywalls. Where tools are locked in subscriptions. Where information is twisted by bias. Where newcomers are told they’re not “good enough” to build.

We believe there’s a better way.

- **Our belief:** technology should belong to everyone. Knowledge should be open, free and accessible. Communities should welcome newcomers with trust, not gatekeeping.
- **Our mission:** build free, open-source projects that make a real difference: tools professionals and students can use without barriers, knowledge platforms where learning is free forever, communities where every beginner is guided, not judged, and resources that run on trust, not profit.
- **Our promise:** we will never lock knowledge. We will never charge for access. We will never trade trust for money.
- **Our call:** if you’ve ever felt you didn’t belong, struggled to find free resources, or wanted to build something meaningful, you belong here.

Because the future belongs to those who build it openly.

## 🙏 Acknowledgements <a name="acknowledgements"></a>

- [Finnhub](https://finnhub.io) for accessible market data, and [TradingView](https://www.tradingview.com) for the Lightweight Charts library the charts are drawn with
- [Tiingo](https://www.tiingo.com) for daily bars, dividends and live prices, and [Alpha Vantage](https://www.alphavantage.co) for ETF holdings
- shadcn/ui, Radix UI, Tailwind CSS and the Next.js community
- [Better Auth](https://www.better-auth.com) for simple, secure authentication
- [Adrian Hajdin (JavaScript Mastery)](https://github.com/adrianhajdin), whose [Stock Market App tutorial](https://www.youtube.com/watch?v=gu4pafNCXng) was where OpenStock started

Built openly, for everyone, forever free. © Open Dev Society.
