/**
 * One-off repair of data/snapshot.json after two data bugs were found:
 *  1. /coins/categories market_cap_change_24h is ALREADY a percent — the
 *     build multiplied it by 100, so every category change was 100x too big.
 *  2. Radar bands were too loose (Steady from 75). Tightened to 85/65/40.
 *  3. Radar rows were missing `sources` (trending/new) — recompute from the
 *     pool lists already sealed in the snapshot.
 *  4. Solana ecosystem total was $0.0B (category market_cap is null) —
 *     measure it from the market list instead.
 * Rewrites data/snapshot.json and dashboard/data.js. No network.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const snapPath = ROOT + 'data/snapshot.json';
const s = JSON.parse(readFileSync(snapPath, 'utf8'));

// 1. category changes: divide by 100 (they were stored x100).
for (const c of s.categories) {
  if (c.market_cap_change_24h_pct != null) c.market_cap_change_24h_pct = c.market_cap_change_24h_pct / 100;
}

// 2. bands from the tightened thresholds.
const band = (t) => (t >= 85 ? 'Steady' : t >= 65 ? 'Watch' : t >= 40 ? 'Risky' : 'Extreme');
for (const t of s.radar) t.risk.band = band(t.risk.score);

// 3. sources from the sealed pool lists.
const srcByMint = new Map();
for (const p of s.trendingPools || []) {
  const m = p.base_address;
  if (m) (srcByMint.get(m) || srcByMint.set(m, new Set()).get(m)).add('trending');
}
for (const p of s.newPools || []) {
  const m = p.base_address;
  if (m) (srcByMint.get(m) || srcByMint.set(m, new Set()).get(m)).add('new');
}
for (const t of s.radar) t.sources = [...(srcByMint.get(t.address) || [])];

// 4. ecosystem totals from the market list.
const ecoTotal = s.market.reduce((a, c) => a + (c.market_cap_usd || 0), 0);
const ecoW = s.market.reduce((a, c) => a + (c.market_cap_usd || 0) * (c.change_24h_pct || 0), 0);
s.eco = {
  market_cap_usd: ecoTotal,
  change_24h_pct: ecoTotal ? ecoW / ecoTotal : null,
  coins: s.market.length,
};

// 5. regenerate the two brief lines that depended on the fixed numbers.
const scores = s.radar.map((t) => t.risk.score).sort((a, b) => a - b);
const median = scores.length ? scores[Math.floor(scores.length / 2)] : null;
const extreme = s.radar.filter((t) => t.risk.band === 'Extreme').length;
s.brief.items[3] = s.eco.coins
  ? `Solana ecosystem (top ${s.eco.coins} coins in this snapshot): $${(s.eco.market_cap_usd / 1e9).toFixed(1)}B market cap, ${s.eco.change_24h_pct != null ? (s.eco.change_24h_pct >= 0 ? '+' : '') + s.eco.change_24h_pct.toFixed(2) + '%' : 'n/a'} in 24h (market-cap weighted).`
  : 'No Solana ecosystem data in this snapshot.';
s.brief.items[4] = median != null
  ? `Radar check: ${s.radar.length} long-tail tokens scored, median radar score ${median}/100, ${extreme} flagged Extreme risk.`
  : 'No radar scores in this snapshot.';

writeFileSync(snapPath, JSON.stringify(s, null, 2));
writeFileSync(
  ROOT + 'dashboard/data.js',
  `/* Sealed snapshot — generated ${s.meta.generated_at} (${s.meta.generated_at_cst}) from ${s.meta.provider}. */\nwindow.LONGTAIL = ${JSON.stringify(s)};\n`,
);
console.log('bands:', JSON.stringify(s.radar.reduce((m, t) => { m[t.risk.band] = (m[t.risk.band] || 0) + 1; return m; }, {})));
console.log('categories fixed:', s.categories.map((c) => `${c.id}=${c.market_cap_change_24h_pct}`).join(' | '));
console.log('eco: $' + (s.eco.market_cap_usd / 1e9).toFixed(1) + 'B, ' + s.eco.change_24h_pct.toFixed(2) + '%');
console.log('brief[3]:', s.brief.items[3]);
console.log('brief[4]:', s.brief.items[4]);
console.log('sources sample:', s.radar.slice(0, 5).map((t) => `${t.symbol}:${t.sources.join('+') || '-'}`).join('  '));
