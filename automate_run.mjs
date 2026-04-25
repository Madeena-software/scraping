import { chromium } from 'playwright';

async function automateRun() {
  console.log('Connecting to CDP...');
  const browser = await chromium.connectOverCDP('http://localhost:9222');
  const defaultContext = browser.contexts()[0];
  const page = await defaultContext.newPage();

  console.log('Navigating to Apps Script editor...');
  await page.goto('https://script.google.com/d/1Pn_h72n7KZVvSO3D32wpjQK7Gof-pO34tyoTZdoctFknspzhT1eqYaid/edit', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);

  // First time running a script in Apps Script Editor requires authorizing the script itself.
  console.log('Clicking Run button...');
  // The Run button in the new editor usually has text "Run" or "Jalankan"
  const runBtn = page.getByRole('button', { name: /Run|Jalankan/i }).first();
  await runBtn.click();
  
  // Wait for Authorization required dialog
  console.log('Checking for authorization dialog...');
  try {
      const reviewBtn = page.getByRole('button', { name: /Review permissions|Tinjau Izin/i });
      if (await reviewBtn.count() > 0) {
          console.log('Authorization required, clicking Review Permissions...');
          await reviewBtn.click();
          
          // Wait for the popup window
          const popup = await page.waitForEvent('popup');
          await popup.waitForLoadState('domcontentloaded');
          
          // Click the account
          const accountBtn = popup.locator('[data-authuser="0"], [data-email]').first();
          if (await accountBtn.count() > 0) {
              await accountBtn.click();
          }
          await popup.waitForTimeout(1000);
          
          // Click Advanced
          const advancedBtn = popup.getByText(/Advanced|Lanjutan/i).first();
          if (await advancedBtn.count() > 0) {
              await advancedBtn.click();
              await popup.waitForTimeout(500);
              
              // Click Go to ... (unsafe)
              const unsafeLink = popup.getByText(/Go to|Buka /i).first();
              if (await unsafeLink.count() > 0) {
                  await unsafeLink.click();
                  await popup.waitForTimeout(1000);
                  
                  // Click Allow
                  const allowBtn = popup.getByRole('button', { name: /Allow|Izinkan/i }).last();
                  if (await allowBtn.count() > 0) {
                      await allowBtn.click();
                  }
              }
          }
      }
  } catch(e) {
      console.log('No auth dialog or error handling it:', e.message);
  }

  console.log('Waiting for execution to finish...');
  // The execution log will eventually print "Form created: https://docs.google.com/forms/..."
  let formUrl = null;
  for (let i = 0; i < 30; i++) {
      const logs = await page.locator('.execution-log').innerText().catch(() => '');
      const match = logs.match(/Form created: (https:\/\/docs\.google\.com\/forms\/[^\s]+)/);
      if (match) {
          formUrl = match[1];
          break;
      }
      await page.waitForTimeout(1000);
  }

  if (formUrl) {
      console.log('SUCCESS_FORM_CREATED=' + formUrl);
  } else {
      console.log('Execution finished but could not find Form URL in logs.');
  }

  // await page.close();
  await browser.close();
}

automateRun().catch(console.error);
