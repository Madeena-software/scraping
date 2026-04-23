/**
 * inspect_form.mjs
 * Deeply inspect the form DOM, iframes, and network requests to find
 * how images are actually loaded and what their real URLs are.
 */

import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORM_URL  = 'https://docs.google.com/forms/d/e/1FAIpQLSdMBNBu1PGjGFsLjg_3Yu23_ei1dPY9yzsoStGMyZ6U1OKVOw/viewform';
const TARGET_IDS = [
  '1ia-NLq4VH7HurrUzI9WoyGW892I_f9xaPsG4hk79om_AO5k',
  '148HM69ICYidDtlal7qsRYglopbe-qAy7jp1TyVB7uhK5zzc',
  '1PxuNW-0RDR7zAAiiXrF9pg1a0a3g9q2MXfzvqrzOmMJZe0c',
];

const allRequests = [];

async function advancePage(page) {
  // Fill text inputs
  for (const inp of await page.locator('input[type="text"]:visible').all()) {
    if (!(await inp.inputValue().catch(() => ''))) await inp.fill('Test').catch(() => {});
  }
  for (const area of await page.locator('textarea:visible').all()) {
    if (!(await area.inputValue().catch(() => ''))) await area.fill('Test answer.').catch(() => {});
  }
  // Radio groups
  for (const group of await page.locator('[role="radiogroup"]:visible').all()) {
    if ((await group.locator('[aria-checked="true"]').count().catch(() => 0)) === 0) {
      await group.locator('[role="radio"]').first().click({ force: true }).catch(() => {});
      await page.waitForTimeout(200);
    }
  }
  // Checkbox groups
  for (const group of await page.locator('[role="group"]:visible').all()) {
    if ((await group.locator('[aria-checked="true"]').count().catch(() => 0)) === 0) {
      await group.locator('[role="checkbox"]').first().click({ force: true }).catch(() => {});
      await page.waitForTimeout(200);
    }
  }
  // Dropdowns
  for (const sel of await page.locator('select:visible').all()) {
    if (!(await sel.evaluate((e) => e.value))) await sel.selectOption({ index: 1 }).catch(() => {});
  }

  const btn = page.locator('div[jsname="OCpkoe"]').last();
  if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
    await btn.click({ force: true });
    await page.waitForTimeout(2500);
    return true;
  }
  return false;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
    viewport: { width: 1280, height: 900 },
  });

  // Capture ALL network requests
  context.on('request',  (req) => allRequests.push({ type: 'req',  url: req.url(), method: req.method() }));
  context.on('response', async (res) => {
    const url = res.url();
    const ct  = res.headers()['content-type'] || '';
    const relevant = TARGET_IDS.some((id) => url.includes(id)) || ct.startsWith('image/');
    if (relevant) {
      allRequests.push({ type: 'res', url, status: res.status(), ct });
    }
  });

  const page = await context.newPage();
  console.log('Loading form…');
  await page.goto(FORM_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000);

  // ── Inspect iframes ───────────────────────────────────────────────────────
  async function inspectPage(page, depth = 0) {
    const prefix = '  '.repeat(depth);

    // Iframes
    const frames = page.frames();
    console.log(`${prefix}Frames on page: ${frames.length}`);
    for (const frame of frames) {
      console.log(`${prefix}  Frame URL: ${frame.url()}`);
      const frameImgs = await frame.evaluate(() =>
        Array.from(document.querySelectorAll('img')).map((i) => ({
          src: i.src,
          currentSrc: i.currentSrc,
          dataSrc: i.dataset?.src,
          width: i.naturalWidth,
          height: i.naturalHeight,
        }))
      ).catch(() => []);
      if (frameImgs.length) {
        console.log(`${prefix}    Images in frame:`);
        frameImgs.forEach((i) => console.log(`${prefix}      ${JSON.stringify(i)}`));
      }
    }

    // All img tags on main frame
    const imgs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img')).map((i) => ({
        src: i.src,
        currentSrc: i.currentSrc,
        width: i.naturalWidth,
        height: i.naturalHeight,
      }))
    ).catch(() => []);
    console.log(`${prefix}Img tags: ${imgs.length}`);
    imgs.forEach((i) => console.log(`${prefix}  ${JSON.stringify(i)}`));

    // Look for background-image CSS
    const bgImgs = await page.evaluate(() => {
      const results = [];
      document.querySelectorAll('*').forEach((el) => {
        const bg = window.getComputedStyle(el).backgroundImage;
        if (bg && bg !== 'none' && bg.includes('http')) {
          results.push(bg.slice(0, 200));
        }
      });
      return [...new Set(results)];
    }).catch(() => []);
    if (bgImgs.length) {
      console.log(`${prefix}Background images:`);
      bgImgs.forEach((b) => console.log(`${prefix}  ${b}`));
    }
  }

  console.log('\n=== PAGE 1 ===');
  await inspectPage(page);

  // Navigate through pages
  for (let i = 1; i <= 7; i++) {
    const advanced = await advancePage(page);
    if (!advanced) break;
    console.log(`\n=== PAGE ${i + 1} ===`);
    await inspectPage(page);
    await page.waitForTimeout(1000);
  }

  await browser.close();

  // Print all relevant network requests
  console.log('\n=== RELEVANT NETWORK ACTIVITY ===');
  const relevant = allRequests.filter(
    (r) => TARGET_IDS.some((id) => r.url.includes(id)) || (r.ct && r.ct.startsWith('image/'))
  );
  relevant.forEach((r) => console.log(JSON.stringify(r)));
  console.log(`Total relevant: ${relevant.length}`);

  // Save to file
  await writeFile(path.join(__dirname, 'inspect_results.json'), JSON.stringify({ allRequests }, null, 2));
  console.log('\nFull results saved to inspect_results.json');
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
