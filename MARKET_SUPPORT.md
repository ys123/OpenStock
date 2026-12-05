# Market support

What OpenStock can show depends on free data sources: TradingView embeds, Finnhub and Tiingo (US only). This table was tested on the free plans (September 2026; Saudi Arabia and Poland in November 2026). Paid Finnhub or TradingView plans unlock more.

| Market | Charts and widgets (TradingView embeds) | Our quotes, watchlist prices, alerts (Finnhub free) |
|---|---|---|
| 🇺🇸 United States (NYSE, Nasdaq, AMEX) | Live | Yes |
| Crypto (Binance pairs, e.g. `BINANCE:BTCUSDT`) | Live | Yes |
| Forex (e.g. `FX:EURUSD`) | Live | No |
| 🇨🇦 Canada (TSX) | Delayed | No |
| 🇦🇺 Australia (ASX) | Delayed | No |
| 🇸🇦 Saudi Arabia (Tadawul, `.SR`) | Blocked in embeds | No |
| 🇵🇱 Poland (GPW Warsaw, `.WA`; WIG20, WIG, mWIG40, sWIG80) | End of day, charts included | No |
| 🇮🇳 India, through BSE (`.BO`; `.NS` symbols are charted on BSE) | End of day | No |
| 🇩🇪 Germany (Xetra) | End of day | No |
| India NSE (charted on BSE instead) | Blocked in embeds | No |
| London, Tokyo, Hong Kong, Korea, Taiwan, Singapore, New Zealand, Thailand, Malaysia, Istanbul, TSX Venture, Mexico, Johannesburg | Candle chart blocked; financials, technicals and profile work | No |
| Index tickers such as NIFTY, FTSE 100, DAX, Nikkei 225, Hang Seng | Blocked in embeds | No |

## What that means in the app

- **Dashboard:** pick a market (US, India, Germany, Canada, Australia, Saudi Arabia, Poland, Crypto, Forex). Widgets come from TradingView.
- **Stock pages:** symbols Finnhub can price get the full header (price, day range, market cap), refreshed hourly on the community site and about every 15 seconds in realtime mode. Others show the symbol without a price.
- **Alerts:** an OpenStock Cloud feature (or self-hosted in realtime mode). US stocks and crypto only, because the alert checker needs a quote source it can call every five minutes. Moving-average alerts (SMA 20, 50, 100 or 200 days) work out the average from the stored Tiingo daily closes.
- **Search:** Finnhub search returns listings worldwide. On exchanges whose chart is blocked, the stock page links to the chart on TradingView instead (the list is `CHART_BLOCKED_EXCHANGES` in `lib/utils.ts`, each confirmed with two tickers).

## Adding a market

Add an entry to `lib/markets.ts` with symbols from an exchange that renders in TradingView embeds (open one symbol in a quote widget first). To price and alert on more exchanges, you need a data plan that covers them.
