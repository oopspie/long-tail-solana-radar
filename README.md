# Long Tail Solana Radar

[![CoinGecko API](https://img.shields.io/badge/data-CoinGecko%20API-4CC38A)](https://www.coingecko.com/en/api)
[![Solana](https://img.shields.io/badge/network-Solana-9945FF)](https://solana.com)

**[Live demo](https://oopspie.github.io/long-tail-solana-radar/)** · **[Demo video (2:22)](https://www.youtube.com/watch?v=dupHGmoixQI)**

A dashboard that finds and vets low-cap and newly launched Solana tokens,
built for the **Long Tail hackathon** (Superteam Earn, track: **Analytics,
Data & Media**; submissions close 15 Dec 2026, 23:59 UTC).

Every token people are actually trading right now — the trending pools and
the newest pools on Solana — is scored on liquidity, volume, activity, pool
age and price sanity, from real CoinGecko API data. Every input to the score
is shown, so a judge can check the maths by hand. A daily brief, a
narrative-rotation view and a watchlist sit on top of the same snapshot.

**This snapshot:** 37 long-tail tokens scored (median radar score 84/100;
Steady 17, Watch 11, Risky 7, Extreme 2), 40 trending pools, 40 new pools,
100 Solana-ecosystem coins, 9 sector categories. Sealed 9 Dec 2026, 00:00 CST.

![Radar board](screenshots/1-board.jpg)
![Token detail](screenshots/2-detail.jpg)
![Narrative rotation](screenshots/3-rotation.jpg)
![14-day price chart](screenshots/4-detail-chart.jpg)

## Run it

No build step, no backend. Node 22+ for the fetch script; any static server
(or even `file://`) for the dashboard.

```sh
# 1. (optional) refresh the snapshot — needs network, takes ~5 minutes
#    keyless; see "API key" below for the keyed mode
npm run fetch

# 2. serve the dashboard
npm run serve          # http://127.0.0.1:8931
# …or:  python3 -m http.server 8931 --directory dashboard
```

Open the page and use the tabs: **Radar** (the board), **Narrative
rotation** (sector shares and biggest movers), **Watchlist** (starred tokens,
saved in your browser), **Data & method**. Click any row for the token detail
— score breakdown, flags, a 14-day price chart and its pools. The
**Refresh live data** button re-pulls the two current GeckoTerminal lists in
your browser and re-scores them (60s cooldown).

Screenshots: `npm run shots` (headless Chromium, 1440×900).

## How CoinGecko API is used

CoinGecko data is the core of the product, not decoration — every number on
the board comes from it:

| What | Endpoint | Used for |
| --- | --- | --- |
| Trending pools | `GET /onchain/networks/solana/trending_pools` | the tokens people are trading now |
| New pools | `GET /onchain/networks/solana/new_pools` | the freshest launches |
| Pool OHLCV | `GET /onchain/networks/solana/pools/{address}/ohlcv/day` | 14-day price charts on detail pages |
| Token pools | `GET /onchain/networks/solana/tokens/{address}/pools` | how many pools trade a token |
| Token Info | `GET /onchain/networks/solana/tokens/{address}/info` | holder count + top-10 distribution, GT Score, honeypot flag, mint/freeze authority, developer holding |
| Top Holders | `GET /onchain/networks/solana/tokens/{address}/top_holders` | the 5 largest wallets and their share (Analyst plan and above) |
| Solana ecosystem | `GET /coins/markets?category=solana-ecosystem` | prices, market caps, 24h/7d changes, biggest movers |
| Categories | `GET /coins/categories` | narrative rotation: sector market caps and 24h change |
| Trending searches | `GET /search/trending` | what people are searching for |

Onchain data comes from CoinGecko's onchain API (GeckoTerminal public API
while keyless; the official CoinGecko API once a key is set — same JSON
shape, same code path). Market data comes from the public CoinGecko API.

Data is attributed wherever it is shown ("Market data from CoinGecko API.
Onchain data via GeckoTerminal (CoinGecko)."), following the
[CoinGecko attribution guide](https://brand.coingecko.com/).

### API key

Keyless mode works out of the box, but CoinGecko's own onchain endpoints
return 401 without a key, and the keyless public endpoints are rate-limited
hard from shared IPs — that is why this build ships a sealed snapshot and
spaces its fetch calls 8 seconds apart with retries.

To use a key (e.g. the complimentary Analyst key for hackathon builders,
claimable via the access form by 12 Dec 2026, 23:59 UTC):

```sh
cp .env.example .env
# put your key in .env — COINGECKO_API_KEY=...
npm run fetch
```

With a key, onchain calls switch to the official CoinGecko API
(`COINGECKO_API_BASE`, default `https://pro-api.coingecko.com/api/v3`).
**Never commit `.env`** — it is gitignored; `.env.example` ships with no
real key. With an Analyst key the fetch also adds the top-5 holder wallets
(Top Holders is Analyst-plan only); holder counts and security flags come
from Token Info, which works on both providers.

## How Solana is used

- All onchain data is Solana: network id `solana`, pools priced in SOL and
  USD, top pools per token from Solana DEXes (Orca, Raydium, Meteora …).
- The radar is scoped to Solana's long tail: fully diluted value (or market
  cap) between $10k and $100M, positive liquidity, stablecoins excluded.
- SOL-denominated prices are shown on detail pages, and pool links go to
  GeckoTerminal (Solana) and Solscan for verification.
- No wallet is required to use the dashboard; wallet connect was left out
  on purpose — onchain data alone satisfies the track's Solana rule, and a
  half-working wallet button would be worse than none.

## The radar score (0–100, higher is healthier)

```
score = liquidity (0–30) + volume (0–25) + activity (0–15)
      + pool age (0–15) + price sanity (0–15)
```

- **Liquidity 0–30** — log scale on pool reserves: $1k → 0, $10k → 10,
  $100k → 20, $1M → 30.
- **Volume 0–25** — log scale on 24h volume, halved when 24h turnover
  (volume ÷ liquidity) is below 0.02 or above 5 — dead or possibly washed.
- **Activity 0–15** — log scale on 24h transactions: 10 → 0, 1,000 → 15.
- **Pool age 0–15** — under 1h → 0, 1–6h → 5, 6–24h → 8, 1–7d → 12,
  over 7d → 15.
- **Price sanity 0–15** — |24h change| ≤50% → 15, ≤200% → 10, ≤500% → 5,
  beyond that → 0; minus 5 when FDV is more than 10× market cap.

Bands: 85+ Steady, 65–84 Watch, 40–64 Risky, below 40 Extreme. The score
is a vetting aid, not a buy signal — the flags under each breakdown say in
plain words what is wrong (thin liquidity, extreme move, pool minutes old).

Holder counts and security findings are shown next to the score as flags;
they do not change the 0–100 number. One documented exception: a token
CoinGecko flags as a honeypot is forced to Extreme whatever its score
(`risk.band_override: 'honeypot-detected'`), because a honeypot is
untradeable. Mint/freeze authority and holder concentration are flags only.

The formula lives in `scripts/lib/coingecko.mjs` (`riskScore`), is
re-implemented identically in `dashboard/app.js` for live refresh, and is
printed in the dashboard's Data & method tab.

## Layout

```
scripts/fetch.mjs        build the sealed snapshot (data/ + dashboard/data.js)
scripts/lib/coingecko.mjs  provider switch, fetching, normalizers, risk model
scripts/fixup-snapshot.mjs one-off repair of the sealed snapshot (see below)
scripts/shots.mjs        1440×900 screenshots with headless Chromium
data/snapshot.json       the sealed snapshot (source of truth)
dashboard/               the static app: index.html, app.css, app.js, data.js
screenshots/              1-board, 2-detail, 3-rotation, 4-detail-chart
VIDEO_SCRIPT.md          narration + shot list for the ≤3 min demo video
```

## How the snapshot was built, honestly

`scripts/fetch.mjs` ran once on 8 Dec 2026 and sealed
`data/snapshot.json`. Two data bugs were found while checking it and fixed
in place by `scripts/fixup-snapshot.mjs` (kept in the repo as provenance,
no network):

1. `/coins/categories` returns `market_cap_change_24h` **already in
   percent** (0.09 means +0.09%). The build had multiplied it by 100, so
   every sector change was 100× too big. Fixed by dividing back; verified
   against the CoinGecko docs and the market list.
2. The score bands were too loose (Steady from 75, median token 81).
   Tightened to 85/65/40 so the bands actually discriminate.
3. The Solana-ecosystem category returns `null` market cap, so the
   ecosystem total ($346.0B) and the sector shares are measured from the
   top-100 market list in the same snapshot instead.
4. The `top_pools` endpoint is unavailable on the keyless provider — the
   snapshot notes it and the board works without it.
5. The first keyed re-fetch (8 Dec 2026, 23:47 CST) sealed the snapshot
   but had no holder counts or security flags, because the fetch never
   called those endpoints — the key alone did not add them. The fetch was
   then extended with Token Info (holder count, distribution, GT Score,
   honeypot, mint/freeze authority, developer holding) and Top Holders
   (top 5 wallets), and the snapshot re-sealed with them. A token whose
   calls fail shows the fields as missing, never invented.

## Limits

- **Snapshot, not live.** Prices move fast; the board is true as of the
  snapshot time. Re-run `npm run fetch` (or hit "Refresh live data") for
  current numbers.
- **Top-holder wallet lists need an Analyst-plan key.** Holder counts and
  security flags come from Token Info and are in every snapshot; the top-5
  wallet list comes from Top Holders and is missing without a key.
- **Keyless rate limits are brutal** from shared IPs. The fetch spaces
  calls 8s apart and retries with backoff; a failed section is recorded in
  `meta.notes` instead of aborting the build.
- **Not investment advice.** Scores describe liquidity and trading
  activity, not whether a token is good.

## License

MIT. See [LICENSE](LICENSE). Market and onchain data © CoinGecko, used
under its API terms with attribution.
