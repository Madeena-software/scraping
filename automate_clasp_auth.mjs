import { chromium } from 'playwright';

const AUTH_URL = process.argv[2];

async function automateAuth() {
  console.log('Connecting to browser via CDP...');
  const browser = await chromium.connectOverCDP('http://localhost:9222');
  const defaultContext = browser.contexts()[0];
  const page = await defaultContext.newPage();

  console.log('Navigating to auth URL...');
  await page.goto(AUTH_URL, { waitUntil: 'domcontentloaded' });

  // Wait for the account chooser or the consent screen
  // If user is already logged in, they might just see their account to click.
  try {
    console.log('Looking for account to click...');
    // Google usually uses a list item for accounts or a specific profile email
    // We will just wait and click the first account email we see or "Continue"
    const accountBtn = page.locator('[data-authuser="0"], [data-email]').first();
    if (await accountBtn.count() > 0) {
      await accountBtn.click();
    }
    
    // Wait for consent screen to load
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(2000);

    // Look for the "Allow" or "Lanjutkan" button
    console.log('Looking for Allow button...');
    const allowBtn = page.getByRole('button', { name: /Allow|Lanjutkan|Continue/i }).last();
    if (await allowBtn.count() > 0) {
      await allowBtn.click();
    }
  } catch (e) {
    console.log('Error during auth clicks, moving on to see if redirect happens:', e.message);
  }

  console.log('Waiting for redirect to localhost:8888...');
  let redirectUrl = null;
  page.on('framenavigated', frame => {
      const url = frame.url();
      if (url.includes('localhost:8888/?code=')) {
          redirectUrl = url;
      }
  });

  // Also check periodically in case we missed the event
  for (let i = 0; i < 30; i++) {
      const currentUrl = page.url();
      if (currentUrl.includes('localhost:8888/?code=')) {
          redirectUrl = currentUrl;
          break;
      }
      if (redirectUrl) break;
      await page.waitForTimeout(1000);
  }

  if (redirectUrl) {
      console.log('SUCCESS_URL_FOUND=' + redirectUrl);
  } else {
      console.log('FAILED_TO_FIND_URL');
  }

  await page.close();
  await browser.close();
}

automateAuth().catch(console.error);
