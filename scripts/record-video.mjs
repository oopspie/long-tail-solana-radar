/**
 * Screen-record the Long Tail dashboard for the demo video.
 * Serves from http://127.0.0.1:8931 (npm run serve, started separately).
 * Records one continuous 1440x900 webm with timed segments matching
 * VIDEO_SCRIPT.md. Logs wall-clock segment boundaries to stdout.
 */
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';

const BASE = 'http://127.0.0.1:8931';
const OUT_DIR = '/tmp/vid/raw';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function slowScrollTo(page, targetY, ms) {
  await page.evaluate(async ({ targetY, ms }) => {
    const startY = window.scrollY;
    const start = performance.now();
    await new Promise((res) => {
      function step(now) {
        const p = Math.min(1, (now - start) / ms);
        window.scrollTo(0, startY + (targetY - startY) * p);
        if (p < 1) requestAnimationFrame(step);
        else res();
      }
      requestAnimationFrame(step);
    });
  }, { targetY, ms });
}

async function scrollToHeading(page, text) {
  await page.evaluate((text) => {
    const h = [...document.querySelectorAll('h2')].find((e) => e.textContent.includes(text));
    if (h) h.scrollIntoView({ block: 'start' });
  }, text);
}

const browser = await chromium.launch({ executablePath });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT_DIR, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });

const t0 = Date.now();
const mark = (label) => console.log(`MARK ${label} ${((Date.now() - t0) / 1000).toFixed(2)}s`);

await page.goto(BASE + '/index.html#/', { waitUntil: 'networkidle' });
await sleep(800);
mark('seg1 board-top start');

// SEG 1 — board top (23s)
await sleep(23000);
mark('seg2 board-scroll start');

// SEG 2 — slow scroll down the board table, then back up (37s)
const maxScroll = await page.evaluate(() => document.body.scrollHeight - window.innerHeight);
await slowScrollTo(page, Math.min(maxScroll, 2600), 20000);
await sleep(3000);
await slowScrollTo(page, 0, 12000);
await sleep(2000);
mark('seg3 detail start');

// SEG 3 — Santa Hat detail (37s)
await page.locator('tr:has-text("SANTAHAT")').first().click();
await sleep(1000);
await sleep(9000); // score breakdown at top
await page.evaluate(() => { const c = document.getElementById('chart'); if (c) c.scrollIntoView({ block: 'center' }); });
await sleep(10000); // 14-day chart
await scrollToHeading(page, 'Pools');
await sleep(5000); // pools list
await scrollToHeading(page, 'Holders');
await sleep(10000); // holders & security
await sleep(2000);
mark('seg4 rotation start');

// SEG 4 — narrative rotation (32s)
await page.click('a[data-view="rotation"]');
await sleep(1000);
const rotMax = await page.evaluate(() => document.body.scrollHeight - window.innerHeight);
await slowScrollTo(page, Math.min(rotMax, 2200), 15000);
await sleep(3000);
await slowScrollTo(page, 0, 10000);
await sleep(2000);
mark('seg5 brief+method start');

// SEG 5 — daily brief, then method tab (27s)
await page.click('a[data-view="board"]');
await sleep(1000);
await sleep(7000); // daily brief at top of board
await page.click('a[data-view="method"]');
await sleep(1000);
const methMax = await page.evaluate(() => document.body.scrollHeight - window.innerHeight);
await slowScrollTo(page, Math.min(methMax, 2400), 14000);
await sleep(2000);
mark('seg6 board-close start');

// SEG 6 — back to board top (9s)
await page.click('a[data-view="board"]');
await sleep(1000);
await page.evaluate(() => window.scrollTo(0, 0));
await sleep(8000);
mark('end');

await page.close();
await browser.close();
console.log('PAGE ERRORS:', errors.length ? errors.join('\n') : 'none');
