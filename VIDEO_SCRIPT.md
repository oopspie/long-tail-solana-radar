# Demo video script — Long Tail Solana Radar (≤ 3 min)

Target: 2 min 30 s narration. Record at 1440×900, dashboard served locally
(`npm run serve`). Shots 1–4 are the screenshots in `screenshots/`.

## Narration

**[0:00 – 0:20 | Shot: board, top]**
"Every day, hundreds of new tokens launch on Solana — and most of their
pools are dead within a week. If you trade the long tail, the question isn't
which token will 100x. It's which pool won't disappear tomorrow. This is the
Long Tail Solana Radar: it scores every token people are actually trading
right now, on the numbers that decide whether a pool survives."

**[0:20 – 0:55 | Shot: board, scroll the table]**
"The board pulls the trending pools and the newest pools from CoinGecko's
onchain API, filters to the long tail — fully diluted value between ten
thousand and a hundred million dollars, stablecoins out — and scores each
token out of a hundred. Liquidity, 24-hour volume, how many trades happened,
how old the pool is, and whether the price move looks sane. Thirty-seven
tokens in this snapshot, median score eighty-four — and two flagged Extreme
risk. Everything is sortable and filterable — including by holder count."

**[0:55 – 1:30 | Shot: token detail + chart]**
"Open any token and the score opens up with it. Santa Hat did six hundred
and seventeen percent in a day on thirty thousand dollars of liquidity —
the score shows you exactly why it only gets fifty-one: volume is a hundred
times its liquidity, and the pool is less than a day old. The breakdown, the
flags in plain words, a fourteen-day price chart from real OHLCV, and every
pool the token trades in. Below that, holders and security: three thousand
and eighty-six holders, the top ten own twenty-eight percent, mint authority
renounced — and the five biggest wallets with their share."

**[1:30 – 2:00 | Shot: rotation view]**
"The Analytics track is about insight, not just numbers — so there's a
narrative rotation view. Which Solana sectors are gaining share, from
CoinGecko category data: AI up zero point seven percent today, AI agents down
four point six. And the biggest movers in the long tail, with the losers next
to them, because a one-sided board is a sales pitch."

**[2:00 – 2:25 | Shot: daily brief + method tab]**
"Every snapshot writes its own daily brief — biggest mover, biggest loser,
most traded new pool — computed from the data, not typed by hand. And the
method is on the page: the formula, the endpoints, the limits. This snapshot
was built with an Analyst key, so every token carries holder counts and
security flags — honeypot, mint and freeze authority, and the top five
wallets."

**[2:25 – 2:30 | Shot: board]**
"Long Tail Solana Radar. Real CoinGecko data, a score you can check by hand,
and no token that can't show its work."

## Shot list

| # | Shot | File |
| --- | --- | --- |
| 1 | Board top: brief + first rows | `screenshots/1-board.jpg` |
| 2 | Token detail: score breakdown | `screenshots/2-detail.jpg` |
| 3 | Rotation: sector table | `screenshots/3-rotation.jpg` |
| 4 | Detail chart: 14-day OHLCV | `screenshots/4-detail-chart.jpg` |

## Recording notes

- Serve locally; do not record the "Refresh live data" click (it hits the
  network and can be rate-limited on camera). The snapshot is the demo.
- The numbers in the narration are from the sealed snapshot of 9 Dec 2026,
  00:00 CST — re-record the figures if the snapshot is refreshed.
- Keep the CoinGecko attribution footer visible in at least one shot.
- No wallet, no transaction, no real funds anywhere in the demo.
