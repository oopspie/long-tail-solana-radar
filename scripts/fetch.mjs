/**
 * Build the sealed snapshot for the Long Tail Solana radar.
 *
 * Fetches real CoinGecko data (keyless: GeckoTerminal public API for
 * onchain + api.coingecko.com for market data; keyed: official CoinGecko
 * API when COINGECKO_API_KEY is set in .env), normalizes it, scores every
 * token with the transparent risk model, and writes:
 *   data/snapshot.json   — the sealed snapshot (source of truth)
 *   dashboard/data.js    — window.LONGTAIL, same content, so the dashboard
 *                          renders with no network at all
 *
 * Keyless public endpoints are rate-limited hard from shared egress IPs,
 * so calls are spaced 8s apart and retried with backoff. A failed section
 * is recorded as missing instead of aborting the whole build — the
 * dashboard renders what exists and says what is missing.
 *
 * Usage:  npm run fetch        (reads .env in the project root, if any)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  loadEnv, makeConfig, fetchJson, sleep,
  normalizePool, normalizeMarket, normalizeCategory, riskScore,
  normalizeTokenInfo, normalizeTopHolders, securityFlags,
} from './lib/coingecko.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GAP_MS = 8000;
const now = new Date();
const nowMs = now.getTime();

const STABLE_SYMBOLS = new Set([
  'USDT', 'USDC', 'DAI', 'USDE', 'PYUSD', 'USDS', 'FDUSD', 'TUSD', 'USDD',
  'FRAX', 'LUSD', 'GUSD', 'BUSD', 'USD1', 'USDB', 'USDL', 'EURC', 'USDK',
]);
const STABLE_IDS = new Set([
  'tether', 'usd-coin', 'dai', 'ethena-usde', 'paypal-usd', 'usds',
  'first-digital-usd', 'true-usd', 'usdd', 'frax', 'liquity-usd',
  'gemini-dollar', 'binance-usd', 'usd1-wlfi',
]);
const ROTATION_WANT = [
  'solana-ecosystem', 'solana-meme-coins', 'pump-fun-ecosystem',
  'artificial-intelligence', 'ai-agents', 'decentralized-finance-defi',
  'depin', 'gaming', 'real-world-assets', 'liquid-staking-tokens',
  'meme-token', 'solana',
];

const cfg = makeConfig(loadEnv(join(ROOT, '.env')));
console.log(`mode: ${cfg.mode} | onchain: ${cfg.onchainBase}`);

const meta = {
  generated_at: now.toISOString(),
  generated_at_cst: new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(now) + ' CST',
  provider: cfg.mode === 'keyed' ? 'coingecko-api (keyed)' : 'geckoterminal-public + coingecko-public',
  key_mode: cfg.mode,
  sources: [],
  sections: {},
  notes: [],
};

async function call(label, url, headers = {}, gapMs = GAP_MS) {
  console.log(`→ ${label}`);
  const r = await fetchJson(url, headers, { tries: 4, gapMs });
  if (r.ok) meta.sources.push(url);
  else console.log(`  !! ${label} failed: status ${r.status} ${r.raw || r.error || ''}`);
  await sleep(gapMs);
  return r;
}

/* ---------------------------------------------------------- onchain pools */

async function poolPages(kind) {
  const rows = [];
  for (const page of [1, 2]) {
    const url = `${cfg.onchainBase}/networks/solana/${kind}?include=base_token,quote_token,dex&page=${page}`;
    const r = await call(`${kind} p${page}`, url, cfg.onchainHeaders);
    if (r.ok && Array.isArray(r.json?.data)) {
      for (const p of r.json.data) rows.push(normalizePool(p, r.json.included || []));
    } else {
      meta.notes.push(`${kind} page ${page} unavailable (status ${r.status})`);
      break;
    }
  }
  return rows;
}

const trendingPools = await poolPages('trending_pools');
const newPools = await poolPages('new_pools');

// Top pools by volume (GeckoTerminal has this endpoint; skip if absent).
let topPools = [];
{
  const url = `${cfg.onchainBase}/networks/solana/top_pools?include=base_token,quote_token,dex&page=1`;
  const r = await call('top_pools p1', url, cfg.onchainHeaders);
  if (r.ok && Array.isArray(r.json?.data)) {
    topPools = r.json.data.map((p) => normalizePool(p, r.json.included || []));
  } else {
    meta.notes.push('top_pools endpoint unavailable on this provider — skipped');
  }
}

/* ---------------------------------------------------------- market data */

let market = [];
{
  const url = `${cfg.marketBase}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&sparkline=false&price_change_percentage=24h,7d`;
  const r = await call('coins/markets solana-ecosystem', url, cfg.marketHeaders);
  if (r.ok && Array.isArray(r.json)) market = r.json.map(normalizeMarket);
  else meta.notes.push(`coins/markets unavailable (status ${r.status})`);
}

// CoinGecko returns null market_cap for the solana-ecosystem category, so
// measure the ecosystem from the market list itself (top 100 coins).
const ecoTotal = market.reduce((s, c) => s + (c.market_cap_usd || 0), 0);
const ecoW = market.reduce((s, c) => s + (c.market_cap_usd || 0) * (c.change_24h_pct || 0), 0);
const eco = {
  market_cap_usd: ecoTotal,
  change_24h_pct: ecoTotal ? ecoW / ecoTotal : null,
  coins: market.length,
};

let categories = [];
{
  const url = `${cfg.marketBase}/coins/categories?order=market_cap_desc`;
  const r = await call('coins/categories', url, cfg.marketHeaders);
  if (r.ok && Array.isArray(r.json)) {
    categories = r.json.map(normalizeCategory).filter((c) => ROTATION_WANT.includes(c.id));
  } else meta.notes.push(`coins/categories unavailable (status ${r.status})`);
}

let trendingSearch = { coins: [], nfts: [], categories: [] };
{
  const url = `${cfg.marketBase}/search/trending`;
  const r = await call('search/trending', url, cfg.marketHeaders);
  if (r.ok && r.json) {
    trendingSearch = {
      coins: (r.json.coins || []).map((c) => ({
        id: c.item.id, symbol: c.item.symbol, name: c.item.name,
        market_cap_rank: c.item.market_cap_rank ?? null,
        price_usd: c.item.data?.price ?? null,
        change_24h_pct: c.item.data?.price_change_percentage_24h?.usd ?? null,
        thumb: c.item.thumb || '',
      })),
      nfts: (r.json.nfts || []).slice(0, 5).map((n) => ({ id: n.id, name: n.name, symbol: n.symbol })),
      categories: (r.json.categories || []).slice(0, 5).map((c) => ({ id: c.id, name: c.name })),
    };
  } else meta.notes.push(`search/trending unavailable (status ${r.status})`);
}

/* ---------------------------------------------------------- radar union */

function isStable(p) {
  return STABLE_SYMBOLS.has((p.base_symbol || '').toUpperCase())
    || STABLE_IDS.has(p.coingecko_coin_id || '');
}

const poolByToken = new Map(); // mint -> best pool (highest liquidity)
const sourcesByToken = new Map(); // mint -> Set('trending' | 'new')
for (const p of trendingPools) p._src = 'trending';
for (const p of newPools) p._src = 'new';
for (const p of topPools) p._src = 'top';
for (const p of [...trendingPools, ...newPools]) {
  if (!p.base_address) continue;
  const s = sourcesByToken.get(p.base_address) || new Set();
  s.add(p._src);
  sourcesByToken.set(p.base_address, s);
}
for (const p of [...trendingPools, ...newPools, ...topPools]) {
  if (!p.base_address || isStable(p)) continue;
  const prev = poolByToken.get(p.base_address);
  if (!prev || (p.liquidity_usd || 0) > (prev.liquidity_usd || 0)) poolByToken.set(p.base_address, p);
}

const radar = [];
for (const p of poolByToken.values()) {
  const size = p.fdv_usd ?? p.market_cap_usd;
  if (size == null || size < 10_000 || size > 100_000_000) continue; // long tail only
  if (p.liquidity_usd == null || p.liquidity_usd <= 0) continue;
  const risk = riskScore(p, nowMs);
  radar.push({
    address: p.base_address,
    name: p.base_name || p.name.split(' / ')[0],
    symbol: p.base_symbol,
    image: p.base_image || '',
    price_usd: p.price_usd,
    price_sol: p.price_sol,
    fdv_usd: p.fdv_usd,
    market_cap_usd: p.market_cap_usd,
    liquidity_usd: p.liquidity_usd,
    volume_24h_usd: p.volume_24h_usd,
    txns_24h: p.txns_24h,
    buys_24h: p.buys_24h,
    sells_24h: p.sells_24h,
    change_24h_pct: p.change_24h_pct,
    change_6h_pct: p.change_6h_pct,
    change_1h_pct: p.change_1h_pct,
    pool_created_at: p.pool_created_at,
    pool_age_hours: risk.age_hours,
    top_pool: {
      address: p.pool_address, dex: p.dex, name: p.name,
      pair: `${p.base_symbol} / ${p.quote_symbol}`,
    },
    risk,
    sources: [...(sourcesByToken.get(p.base_address) || [])],
    coingecko_coin_id: p.coingecko_coin_id,
  });
}
radar.sort((a, b) => (b.volume_24h_usd || 0) - (a.volume_24h_usd || 0));

/* ------------------------------------------- holders & token security */

/**
 * One Token Info call per radar token returns both halves of the
 * enrichment: holder count + top-10 distribution, and the security
 * signals (GT Score, honeypot flag, mint/freeze authority, developer
 * holding). Token Info works on both providers (keyed pro-api and
 * keyless GeckoTerminal, same shape). Top Holders is Analyst-plan only,
 * so it runs in keyed mode only and stays null otherwise.
 *
 * The 0–100 score formula is NOT changed. Security findings are added as
 * plain-language flags next to the score. One exception, documented in
 * the README and the dashboard method tab: a confirmed honeypot forces
 * the band to Extreme (score number kept as computed), because a
 * honeypot is untradeable whatever its liquidity and volume say.
 */
{
  // Analyst keys allow 500 RPM, so the enrichment can run much tighter
  // than the 8s spacing the keyless public endpoints need.
  const gap = cfg.mode === 'keyed' ? 1500 : GAP_MS;
  let infoOk = 0;
  let infoFail = 0;
  let holdersOk = 0;
  let holdersFail = 0;
  let honeypots = 0;
  for (const t of radar) {
    const infoUrl = `${cfg.onchainBase}/networks/solana/tokens/${t.address}/info`;
    const ri = await call(`token info ${t.symbol}`, infoUrl, cfg.onchainHeaders, gap);
    if (ri.ok && ri.json?.data?.attributes) {
      const info = normalizeTokenInfo(ri.json.data.attributes);
      t.holder_count = info.holder_count;
      t.holders = {
        count: info.holder_count,
        top_10_pct: info.top_10_pct,
        dist_11_20_pct: info.dist_11_20_pct,
        dist_21_40_pct: info.dist_21_40_pct,
        rest_pct: info.rest_pct,
        updated_at: info.holders_updated_at,
      };
      t.security = {
        gt_score: info.gt_score,
        gt_verified: info.gt_verified,
        honeypot: info.honeypot,
        mint_authority: info.mint_authority,
        freeze_authority: info.freeze_authority,
        is_nsfw: info.is_nsfw,
        dev_holding_pct: info.dev_holding_pct,
      };
      infoOk++;
      for (const f of securityFlags(info)) t.risk.flags.push(f);
      if (info.honeypot === 'yes') {
        t.risk.band = 'Extreme';
        t.risk.band_override = 'honeypot-detected';
        honeypots++;
      }
    } else {
      infoFail++;
      t.holder_count = null;
      t.holders = null;
      t.security = null;
    }
    if (cfg.mode === 'keyed') {
      const thUrl = `${cfg.onchainBase}/networks/solana/tokens/${t.address}/top_holders?holders=5`;
      const rt = await call(`top holders ${t.symbol}`, thUrl, cfg.onchainHeaders, gap);
      if (rt.ok && rt.json?.data?.attributes) {
        t.top_holders = normalizeTopHolders(rt.json).holders;
        holdersOk++;
      } else {
        holdersFail++;
        t.top_holders = null;
      }
    } else {
      t.top_holders = null; // Top Holders needs an Analyst-plan key.
    }
  }
  meta.sections.token_info = infoOk;
  meta.sections.top_holders = holdersOk;
  if (infoFail) meta.notes.push(`token info unavailable for ${infoFail} token(s) — holders/security shown as missing`);
  if (holdersFail) meta.notes.push(`top holders unavailable for ${holdersFail} token(s)`);
  if (honeypots) meta.notes.push(`${honeypots} honeypot(s) detected — band forced to Extreme`);
  console.log(`holders/security: token info ${infoOk}/${radar.length}, top holders ${holdersOk}/${radar.length}, honeypots ${honeypots}`);
}

/* ------------------------------------------- detail data for top tokens */

const charts = {};
const detailTop = radar.slice(0, 8);
for (const t of detailTop) {
  // OHLCV (14 days) for the token's top pool — powers the detail chart.
  const ohlcvUrl = `${cfg.onchainBase}/networks/solana/pools/${t.top_pool.address}/ohlcv/day?aggregate=1&limit=14`;
  const r = await call(`ohlcv ${t.symbol}`, ohlcvUrl, cfg.onchainHeaders);
  if (r.ok) {
    const list = r.json?.data?.attributes?.ohlcv_list || [];
    charts[t.address] = { pool: t.top_pool.address, points: list };
  } else {
    meta.notes.push(`ohlcv for ${t.symbol} unavailable (status ${r.status})`);
  }
  // How many pools trade this token (first page only).
  const poolsUrl = `${cfg.onchainBase}/networks/solana/tokens/${t.address}/pools?include=dex&page=1`;
  const rp = await call(`token pools ${t.symbol}`, poolsUrl, cfg.onchainHeaders);
  if (rp.ok && Array.isArray(rp.json?.data)) {
    const pools = rp.json.data.map((p) => normalizePool(p, rp.json.included || []));
    t.pools_count = pools.length;
    t.other_pools = pools
      .filter((p) => p.pool_address !== t.top_pool.address)
      .slice(0, 3)
      .map((p) => ({ address: p.pool_address, dex: p.dex, liquidity_usd: p.liquidity_usd }));
  }
}

/* ---------------------------------------------------------- daily brief */

function movers(list) {
  const rows = list.filter((c) =>
    !STABLE_IDS.has(c.id) && c.id !== 'solana' && c.id !== 'wrapped-solana'
    && c.market_cap_usd != null && c.market_cap_usd >= 100_000 && c.market_cap_usd <= 100_000_000
    && c.change_24h_pct != null);
  const gain = [...rows].sort((a, b) => b.change_24h_pct - a.change_24h_pct)[0];
  const loss = [...rows].sort((a, b) => a.change_24h_pct - b.change_24h_pct)[0];
  return { gain, loss };
}
const { gain, loss } = movers(market);
const newTop = [...newPools].sort((a, b) => (b.volume_24h_usd || 0) - (a.volume_24h_usd || 0))[0];
const scores = radar.map((t) => t.risk.score).sort((a, b) => a - b);
const medianScore = scores.length ? scores[Math.floor(scores.length / 2)] : null;
const extremeCount = radar.filter((t) => t.risk.band === 'Extreme').length;

const brief = {
  as_of: meta.generated_at_cst,
  items: [
    gain ? `Biggest mover (24h) in the Solana long tail: ${gain.name} (${gain.symbol}) ${gain.change_24h_pct >= 0 ? '+' : ''}${gain.change_24h_pct.toFixed(1)}% at $${gain.price_usd} — market cap $${Math.round(gain.market_cap_usd).toLocaleString('en-US')}.` : 'No 24h mover data in this snapshot.',
    loss ? `Biggest loser (24h): ${loss.name} (${loss.symbol}) ${loss.change_24h_pct.toFixed(1)}% at $${loss.price_usd}.` : 'No 24h loser data in this snapshot.',
    newTop ? `Most traded new pool: ${newTop.name} — $${Math.round(newTop.volume_24h_usd || 0).toLocaleString('en-US')} in 24h volume on $${Math.round(newTop.liquidity_usd || 0).toLocaleString('en-US')} liquidity (pool created ${newTop.pool_created_at}).` : 'No new-pool data in this snapshot.',
    eco.coins ? `Solana ecosystem (top ${eco.coins} coins in this snapshot): $${(eco.market_cap_usd / 1e9).toFixed(1)}B market cap, ${eco.change_24h_pct != null ? (eco.change_24h_pct >= 0 ? '+' : '') + eco.change_24h_pct.toFixed(2) + '%' : 'n/a'} in 24h (market-cap weighted).` : 'No Solana ecosystem data in this snapshot.',
    medianScore != null
      ? `Radar check: ${radar.length} long-tail tokens scored, median radar score ${medianScore}/100, ${extremeCount} flagged Extreme risk.`
      : 'No radar scores in this snapshot.',
  ],
};

/* ------------------------------------------------------------- assemble */

meta.sections = {
  trending_pools: trendingPools.length,
  new_pools: newPools.length,
  top_pools: topPools.length,
  radar_tokens: radar.length,
  market_rows: market.length,
  categories: categories.length,
  charts: Object.keys(charts).length,
  token_info: meta.sections.token_info || 0,
  top_holders: meta.sections.top_holders || 0,
};

const snapshot = {
  meta,
  eco,
  radar,
  trendingPools: trendingPools.slice(0, 40),
  newPools: newPools.slice(0, 40),
  topPools: topPools.slice(0, 20),
  market: market.slice(0, 100),
  categories,
  trendingSearch,
  charts,
  brief,
};

mkdirSync(join(ROOT, 'data'), { recursive: true });
mkdirSync(join(ROOT, 'dashboard'), { recursive: true });
writeFileSync(join(ROOT, 'data', 'snapshot.json'), JSON.stringify(snapshot, null, 2));
writeFileSync(
  join(ROOT, 'dashboard', 'data.js'),
  `/* Sealed snapshot — generated ${meta.generated_at} (${meta.generated_at_cst}) from ${meta.provider}. */\nwindow.LONGTAIL = ${JSON.stringify(snapshot)};\n`,
);
console.log('\n=== snapshot done ===');
console.log(JSON.stringify(meta.sections, null, 2));
console.log('radar tokens:', radar.length, '| median score:', medianScore);
if (meta.notes.length) console.log('notes:\n - ' + meta.notes.join('\n - '));
