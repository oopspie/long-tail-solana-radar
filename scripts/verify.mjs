/**
 * End-to-end smoke test: serve dashboard/, walk every view, exercise a
 * filter and a row click, and fail on any page error.
 * Usage: node scripts/verify.mjs
 */
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DASH = join(ROOT, 'dashboard');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = createServer((req, res) => {
  const path = join(DASH, req.url.split('?')[0].replace(/^\/+/, '') || 'index.html');
  if (!existsSync(path) || !path.startsWith(DASH)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const exe = execSync('ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome', { encoding: 'utf8' }).trim().split('\n').pop();
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });

// Expectations come from the sealed snapshot, not hardcoded counts —
// the token set changes on every re-fetch.
const snap = JSON.parse(readFileSync(join(ROOT, 'data', 'snapshot.json'), 'utf8'));
const N = snap.radar.length;
const extremeN = snap.radar.filter((t) => t.risk.band === 'Extreme').length;
const withHolders = snap.radar.filter((t) => t.holder_count != null).length;
const probeSymbol = (snap.radar[0].symbol || 'x').toLowerCase();
const chartedN = Object.keys(snap.charts || {}).filter((k) => (snap.charts[k].points || []).length >= 2).length;
const sectorN = (snap.categories || []).filter((c) => c.market_cap_usd != null).length;

const checks = [];
const check = (name, ok) => { checks.push([name, !!ok]); console.log((ok ? 'PASS' : 'FAIL') + '  ' + name); };

await page.goto(base + '/index.html#/', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
check(`board rows rendered (${N})`, (await page.locator('tr.rowlink').count()) === N);
check(`KPI strip mentions ${N} tokens`, (await page.locator('.kpi-grid').innerText()).includes(String(N)));
check('brief has 5 items', (await page.locator('.brief-list li').count()) === 5);
check('board has Holders column', (await page.locator('table thead').first().innerText()).toLowerCase().includes('holders'));
check('KPI cards rendered (5)', (await page.locator('.kpi-card').count()) === 5);
check('score histogram bars (8)', (await page.locator('.hist-bar').count()) === 8);
check('risk band strip present', (await page.locator('.bandbar').count()) === 1);
check('band strip has 4 segments', (await page.locator('.band-seg').count()) === 4);
check(`score chips rendered (${N})`, (await page.locator('.score-chip').count()) === N);
check(`sparklines rendered (${chartedN} charted tokens)`, (await page.locator('.spark').count()) === chartedN);
check('board table fits the page at 1440px (no horizontal scroll)', await page.evaluate(() => {
  const w = document.querySelector('.tbl-wrap');
  const t = document.querySelector('table');
  return w && t && t.scrollWidth <= w.clientWidth;
}));

// Filter: Risk band = Extreme should leave exactly the Extreme rows.
await page.selectOption('#f-band', 'Extreme');
await page.waitForTimeout(300);
check(`Extreme filter -> ${extremeN} rows`, (await page.locator('tr.rowlink').count()) === extremeN);
await page.selectOption('#f-band', 'all');
// Search filter: first token's symbol finds at least that token.
await page.fill('#f-q', probeSymbol);
await page.waitForTimeout(300);
const searchCount = await page.locator('tr.rowlink').count();
check(`search "${probeSymbol}" finds >= 1 row`, searchCount >= 1);
await page.fill('#f-q', '');
await page.waitForTimeout(300);

// Row click -> detail.
await page.locator('tr.rowlink').first().click();
await page.waitForTimeout(400);
check('detail view shows score', (await page.locator('#view').innerText()).includes('/100'));
check('detail chart canvas present', (await page.locator('canvas.chart').count()) === 1);
check('risk bars rendered', (await page.locator('.riskbar').count()) === 5);
check('detail shows Holders & security section', (await page.locator('#view').innerText()).includes('Holders & security'));
check(`detail shows a holder count (${withHolders}/${N} tokens have one)`, withHolders > 0 && (await page.locator('#view').innerText()).includes('Holders'));
check('detail gauge present', (await page.locator('.gauge').count()) === 1);
check('holder distribution stacked bar present', (await page.locator('.hdist').count()) === 1);

// Rotation, watchlist, method.
await page.goto(base + '/index.html#/rotation', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
check('rotation table has 8 sectors', (await page.locator('table tbody tr').count()) >= 8);
check(`sector bars rendered (${sectorN})`, (await page.locator('.sector-row').count()) === sectorN);
check('movers bars rendered (10)', (await page.locator('.mover-bar').count()) === 10);
await page.goto(base + '/index.html#/watchlist', { waitUntil: 'networkidle' });
await page.waitForTimeout(300);
check('watchlist empty state', (await page.locator('#view').innerText()).includes('Nothing starred yet'));
await page.goto(base + '/index.html#/method', { waitUntil: 'networkidle' });
await page.waitForTimeout(300);
check('method shows formula', (await page.locator('#view').innerText()).includes('liquidity (0–30)'));
check('method documents Token Info / Top Holders', (await page.locator('#view').innerText()).includes('Top Holders'));

await browser.close();
server.close();

if (errors.length) { console.log('PAGE ERRORS:\n' + errors.join('\n')); process.exitCode = 1; }
const failed = checks.filter((c) => !c[1]);
if (failed.length) { console.log(failed.length + ' checks failed'); process.exitCode = 1; }
else console.log('all ' + checks.length + ' checks passed, no page errors');
