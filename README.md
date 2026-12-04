# Perp Race: RWA round

A latency derby on gold and stock perps, run as a horse race. SomniaX, an onchain order book on Somnia, lines up against QFEX, Hyperliquid (trade.xyz), Aster, Binance and Bybit. Pick a market (gold, Nvidia or SpaceX), go long or short, and one real order leaves for every venue at the same instant. The first venue to confirm the order crosses the line.

Live: https://rwa-race.vercel.app
Code: https://github.com/emrestay/rwa-race

The code is open so that anyone can check what is measured and run it themselves.

## What a race does

1. One server function (on Vercel, region `hnd1`, Tokyo) opens a connection to every venue and warms it with two pings.
2. It fires all orders in the same instant. Signing happens inside the timed window.
3. The clock for a venue stops when that venue reports the order's final state. An acknowledgement alone never counts.
4. Every order is priced away from the market so that it cannot trade: no position opens and no fee is paid.

| Venue | Market | Order | Clock stops at | Proof |
|---|---|---|---|---|
| SomniaX | Somnia Tokyo mainnet | limit order via `eth_sendRawTransactionSync`, cancelled right after (untimed) | the transaction receipt | tx on the Somnia explorer |
| QFEX | GOLD-USD, NVDA-USD, SPCX-USD | LIMIT IOC over the trading WebSocket | the final `order_responses` update (IOC_CANCELLED) | QFEX's own reply (no public record of a single order) |
| Hyperliquid | trade.xyz HIP-3 dex (`xyz:GOLD`, `xyz:NVDA`, `xyz:SPCX`) | IOC order over the WebSocket `post` action | Hyperliquid's order response | tx on the Hyperliquid explorer |
| Aster | XAUUSDT, NVDAUSDT, SPCXUSDT | IOC limit via REST `/fapi/v3/order`, signed by an API wallet | the REST reply with the final status (EXPIRED) | Aster's own reply (no public record of a single order) |
| Binance | XAUUSDT, NVDAUSDT, SPCXUSDT (TradFi perpetuals) | IOC limit via REST, `newOrderRespType=RESULT` | the REST reply with the final status (EXPIRED) | Binance's own reply |
| Bybit | XAUUSDT, NVDAUSDT, SPCXUSDT (linear) | IOC limit via REST | the final state on the private `order` stream | Bybit's own reply |

Known differences, stated on the page as well:

- The SomniaX leg is a resting limit order (an IOC order with nothing to match reverts on chain); every other venue gets an IOC order. Prices sit 2% from mark (3% on Hyperliquid and on SomniaX, 1.5% on Aster), or less where a venue's price band is tighter.
- QFEX publishes a fixed delay on taker orders: it holds new limit and market orders in a 500 ms speed bump (only post-only orders skip it).
- Lighter is not in this round: it refuses connections from the server's fixed outbound IPs as a restricted jurisdiction, so Aster takes its lane.
- These are stocks and gold. When a venue reports the market closed (its own status, QFEX market hours, a halt or a reduce-only market), its lane shows "market closed" and the rest still race.
- Order sizes are each venue's minimum, about 7 to 16 USD; a computed size above 100 USD is refused (`MAX_NOTIONAL_USD`). A venue without credentials on the server is left out of the race.
- The accounts are small standard accounts on public API endpoints, with no fee tier upgrades and no colocation. The server leaves Vercel through fixed outbound IPs for every venue, because Binance only accepts trading keys tied to an IP allowlist.
- If the event loop stalls by more than 25 ms during a round, the round is run again (at most three attempts).

## Layout

```
api/race.js        GET /api/race?market=XAU&side=short  one race (rate limited, cached for 12 s)
api/health.js      GET /api/health                      which venues have credentials, never a secret
lib/race.js        connect, warm, fire, settle, rank
lib/<venue>.js     one adapter per venue (signing, order, final state, proof, market state)
lib/cex.js         shared exchange helpers (HMAC, step rounding, probe price)
lib/markets.js     market mapping for every venue, plus the size guard
public/index.html  the page (vanilla JS, canvas)
dev-server.mjs     local server that runs the same handlers
scripts/           Keychain helper, self-test, Vercel env helper, jitter run and report
```

## Run it

Node 22 or newer.

```bash
npm install
npm run selftest
npm run dev
```

`npm run dev` serves the page on http://localhost:5219. Credentials are read from environment variables, or on macOS from the Keychain (service `perp-race`):

```bash
node scripts/secrets.mjs list
node scripts/secrets.mjs set QFEX_API_KEY
```

The names are in `.env.example`. Every venue is optional; without a key a venue only reports network time. On a local or preview deployment, add `?noreal` to the page URL to send only the SomniaX order (production rejects it).

Never commit keys. Use keys that can trade but cannot withdraw, and keep only a few dollars on each account.

## Deploy

```bash
vercel link
bash scripts/vercel-env.sh preview
vercel deploy
```

## License

MIT, see `LICENSE`.

The horse, track and fence art in `public/derby/` comes from [Chain Derby](https://github.com/SmoothBot/chain-derby) by SmoothBot (MIT); see `public/derby/CREDITS.txt`. Each venue logo in `public/logos/` belongs to that venue and is used only to identify it (taken from each venue's own site or app icon).
