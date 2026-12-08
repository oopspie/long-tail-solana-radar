/**
 * Screenshots for the README / submission (1440x900).
 * Serves dashboard/ over HTTP, opens the board, a token detail view and
 * the rotation view in headless Chromium, and writes JPGs to screenshots/.
 *
 * Usage: npm run shots
 */
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DASH = join(ROOT, 'dashboard');
const OUT = join(ROOT, 'screenshots');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = createServer((req, res) => {
  const path = join(DASH, req.url.split('?')[0].replace(/^\/+/, '') || 'index.html');
  if (!existsSync(path) || !path.startsWith(DASH)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

// Prefer the cached Playwright chromium; fall back to any system chrome.
let executablePath;
try {
  const cache = execSync('ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome 2>/dev/null || true', { encoding: 'utf8' }).trim();
  executablePath = cache.split('\n').filter(Boolean).sort().pop();
} catch { /* ignore */ }
if (!executablePath) {
  try {
    executablePath = execSync('which chromium chromium-browser google-chrome 2>/dev/null | head -1', { encoding: 'utf8' }).trim() || undefined;
  } catch { /* ignore */ }
}
console.log('chromium:', executablePath || '(bundled default)');

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });

const snap = JSON.parse(readFileSync(join(ROOT, 'data', 'snapshot.json'), 'utf8'));
const firstToken = snap.radar[0];

async function shot(name, hash) {
  await page.goto(base + '/index.html' + hash, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, name), type: 'jpeg', quality: 88 });
  console.log('shot:', name);
}

await shot('1-board.jpg', '#/');
await shot('2-detail.jpg', '#/token=' + firstToken.address);
await shot('3-rotation.jpg', '#/rotation');

// Detail view scrolled to the 14-day chart, so the chart is visible.
await page.goto(base + '/index.html#/token=' + firstToken.address, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.evaluate(() => { const c = document.getElementById('chart'); if (c) c.scrollIntoView({ block: 'center' }); });
await page.waitForTimeout(400);
await page.screenshot({ path: join(OUT, '4-detail-chart.jpg'), type: 'jpeg', quality: 88 });
console.log('shot: 4-detail-chart.jpg');

// Board table scrolled into view, so the score chips and sparklines show.
await page.goto(base + '/index.html#/', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.evaluate(() => { const t = document.querySelector('.tbl-wrap'); if (t) t.scrollIntoView({ block: 'start' }); });
await page.waitForTimeout(400);
await page.screenshot({ path: join(OUT, '5-board-table.jpg'), type: 'jpeg', quality: 88 });
console.log('shot: 5-board-table.jpg');

// Detail view scrolled to the Holders & security section.
await page.goto(base + '/index.html#/token=' + firstToken.address, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.evaluate(() => {
  const h2 = Array.from(document.querySelectorAll('h2')).find((el) => el.textContent.includes('Holders & security'));
  if (h2) h2.scrollIntoView({ block: 'start' });
});
await page.waitForTimeout(400);
await page.screenshot({ path: join(OUT, '6-detail-holders.jpg'), type: 'jpeg', quality: 88 });
console.log('shot: 6-detail-holders.jpg');

await browser.close();
server.close();

if (errors.length) {
  console.log('PAGE ERRORS:\n' + errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('no page errors');
}
