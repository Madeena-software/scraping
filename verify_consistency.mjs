import { chromium } from 'playwright';
import path from 'path';

async function verify() {
  console.log('Connecting to browser...');
  const browser = await chromium.connectOverCDP('http://localhost:9222');
  const context = browser.contexts()[0];
  const page = await context.newPage();

  const originalUrl = 'https://docs.google.com/forms/d/e/1FAIpQLSdMBNBu1PGjGFsLjg_3Yu23_ei1dPY9yzsoStGMyZ6U1OKVOw/viewform';
  const newUrl = 'https://docs.google.com/forms/d/1WwtC9iwYEBbEqrjAYmi7YZKs_SKWTT3o1AInN6MtGls/viewform';

  console.log('Loading new form...');
  await page.goto(newUrl, { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(__dirname, 'new_form_screenshot.png'), fullPage: true });

  console.log('Done.');
  await page.close();
  await browser.close();
}

verify().catch(console.error);
