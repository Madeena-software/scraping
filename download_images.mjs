/**
 * download_images_v6.mjs  (FINAL)
 *
 * Correctly fills the Indonesian Google Form by targeting fields
 * by their data-params question IDs and handling the custom dropdown.
 */

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname  = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_DIR = path.join(__dirname, 'images');
const JSON_PATH  = path.join(__dirname, 'form_data.json');
const FORM_URL   = 'https://docs.google.com/forms/d/e/1FAIpQLSdMBNBu1PGjGFsLjg_3Yu23_ei1dPY9yzsoStGMyZ6U1OKVOw/viewform';

const IMAGE_PAGES = {
  3: { imageId: '1ia-NLq4VH7HurrUzI9WoyGW892I_f9xaPsG4hk79om_AO5k', base: 'image-01-desain-produk-untuk-thorax-imaging-dan-general-check-up' },
  4: { imageId: '148HM69ICYidDtlal7qsRYglopbe-qAy7jp1TyVB7uhK5zzc', base: 'image-02-foto-prototype-produk' },
  7: { imageId: '1PxuNW-0RDR7zAAiiXrF9pg1a0a3g9q2MXfzvqrzOmMJZe0c', base: 'image-03-informasi-produk-ddr-madeena' },
};

// ── Fill a text input inside the question that has a specific question ID ──────
async function fillByQuestionId(page, questionId, value) {
  const container = page.locator(`[data-params*="${questionId}"]`).first();
  if ((await container.count()) === 0) {
    console.log(`    ⚠ Question ID ${questionId} not found`);
    return false;
  }
  const inp = container.locator('input[type="text"], input[type="email"], input[type="number"], input[type="tel"], textarea').first();
  if ((await inp.count()) === 0) {
    console.log(`    ⚠ No input in question ${questionId}`);
    return false;
  }
  await inp.fill(value);
  return true;
}

// ── Click a radio inside a specific question ───────────────────────────────────
async function clickRadioInQuestion(page, questionId, radioIndex = 0) {
  const container = page.locator(`[data-params*="${questionId}"]`).first();
  if ((await container.count()) === 0) return false;
  const radios = await container.locator('[role="radio"]').all();
  if (radios.length > radioIndex) {
    await radios[radioIndex].click().catch(() => {});
    await page.waitForTimeout(200);
    return true;
  }
  return false;
}

// ── Handle Google Forms custom dropdown ───────────────────────────────────────
async function selectDropdownByQuestionId(page, questionId) {
  const container = page.locator(`[data-params*="${questionId}"]`).first();
  if ((await container.count()) === 0) {
    console.log(`    ⚠ Dropdown question ${questionId} not found`);
    return null;
  }
  // The dropdown trigger is a div with role="listbox" inside the container
  const trigger = container.locator('[role="listbox"]').first();
  if ((await trigger.count()) === 0) return null;

  await trigger.click({ force: true });
  await page.waitForTimeout(300);

  // Keyboard navigation is the most reliable path for Google Forms dropdowns.
  await trigger.press('ArrowDown').catch(() => {});
  await page.waitForTimeout(120);
  await trigger.press('Enter').catch(() => {});
  await page.waitForTimeout(300);

  const selected = await container.locator('[role="option"][aria-selected="true"]').first().textContent().catch(() => '');
  const selectedText = (selected || '').trim();
  if (selectedText && selectedText !== 'Pilih') {
    console.log(`    Dropdown → "${selectedText}"`);
    return selectedText;
  }

  // Fallback: click the first visible non-placeholder option.
  const options = page.locator('[role="option"]');
  const count = await options.count();
  for (let i = 0; i < count; i++) {
    const opt = options.nth(i);
    const text = ((await opt.textContent()) || '').trim();
    const visible = await opt.isVisible().catch(() => false);
    if (visible && text && text !== 'Pilih') {
      await opt.click({ force: true });
      await page.waitForTimeout(300);
      console.log(`    Dropdown → "${text}"`);
      return text;
    }
  }

  return null;
}

async function fillPage1(page) {
  console.log('  Page 1: Identitas Responden');

  // Identitas Responden (ID: 2116281469) — first radio = Rumah Sakit Tipe A
  await clickRadioInQuestion(page, '2116281469', 0);

  // Nama Instansi/Lembaga/Industri (ID: 809830762)
  await fillByQuestionId(page, '809830762', 'Rumah Sakit Umum Daerah Test');

  // Nama Responden (ID: 1163643653)
  await fillByQuestionId(page, '1163643653', 'Dr. Ahmad Santoso');

  // Profesi Responden (ID: 1062068893) — first radio = Dokter Umum
  await clickRadioInQuestion(page, '1062068893', 0);

  // Lokasi Responden (ID: 130420355)
  await selectDropdownByQuestionId(page, '130420355');

  // Nomor Telepon (ID: 638543428)
  await fillByQuestionId(page, '638543428', '081234567890');

  // Alamat Email (ID: 1758443223)
  await fillByQuestionId(page, '1758443223', 'test@example.com');
}

async function fillPageWithScales(page, pageNum) {
  console.log(`  Page ${pageNum}: linear scale + paragraphs`);
  const radioGroups = await page.locator('[role="radiogroup"]').all();
  for (const g of radioGroups) {
    const checked = await g.locator('[aria-checked="true"]').count().catch(() => 0);
    if (checked === 0) {
      const opts = await g.locator('[role="radio"]').all();
      if (opts.length >= 5) await opts[4].click().catch(() => {});
      else if (opts.length > 0) await opts[opts.length - 1].click().catch(() => {});
      await page.waitForTimeout(200);
    }
  }
  const tas = await page.locator('textarea').all();
  for (const ta of tas) {
    const v = await ta.inputValue().catch(() => '');
    if (!v) await ta.fill('Produk sudah sesuai dengan kebutuhan.').catch(() => {});
  }
}

async function fillPage6(page) {
  console.log('  Page 6: Kelayakan Produk');
  // Target each checkbox question by its data-params ID
  const questionIds = ['432847565', '541839192', '759933744', '1434746945', '1828090512', '226544490'];
  for (const qId of questionIds) {
    const container = page.locator(`[data-params*="${qId}"]`).first();
    if ((await container.count()) === 0) {
      console.log(`    ⚠ Q ${qId} not found`);
      continue;
    }
    const checked = await container.locator('[aria-checked="true"]').count().catch(() => 0);
    if (checked === 0) {
      // Click the first checkbox option
      const firstCheckbox = container.locator('[role="checkbox"]').first();
      if ((await firstCheckbox.count()) > 0) {
        await firstCheckbox.click({ force: true }).catch(() => {});
        await page.waitForTimeout(200);
        console.log(`    Checked Q ${qId}`);
      } else {
        // Try clicking the first option label
        const firstLabel = container.locator('label, [data-value]').first();
        await firstLabel.click({ force: true }).catch(() => {});
        await page.waitForTimeout(200);
      }
    }
  }
}

async function fillPage7(page) {
  console.log('  Page 7: Uji Penerimaan Pasar');
  // Linear scales
  const radioGroups = await page.locator('[role="radiogroup"]').all();
  for (const g of radioGroups) {
    const checked = await g.locator('[aria-checked="true"]').count().catch(() => 0);
    if (checked === 0) {
      const opts = await g.locator('[role="radio"]').all();
      if (opts.length >= 5) await opts[4].click().catch(() => {});
      else if (opts.length > 0) await opts[0].click().catch(() => {});
      await page.waitForTimeout(200);
    }
  }
  // Textareas
  const tas = await page.locator('textarea').all();
  for (const ta of tas) {
    const v = await ta.inputValue().catch(() => '');
    if (!v) await ta.fill('Bersedia membeli produk ini.').catch(() => {});
  }
  // Checkboxes
  const groups = await page.locator('[role="group"]').all();
  for (const g of groups) {
    const checked = await g.locator('[aria-checked="true"]').count().catch(() => 0);
    if (checked === 0) {
      await g.locator('[role="checkbox"]').first().click({ force: true }).catch(() => {});
      await page.waitForTimeout(150);
    }
  }
}

const PAGE_FILLERS = {
  1: fillPage1,
  2: (p) => fillPageWithScales(p, 2),
  3: (p) => fillPageWithScales(p, 3),
  4: (p) => fillPageWithScales(p, 4),
  5: (p) => fillPageWithScales(p, 5),
  6: fillPage6,
  7: fillPage7,
};

async function clickNext(page) {
  const btn = page.locator('div[jsname="OCpkoe"][role="button"]');
  if ((await btn.count()) === 0) return false;
  await btn.click();
  await page.waitForTimeout(2500);
  const invalid = await page.locator('[aria-invalid="true"]').count().catch(() => 0);
  if (invalid > 0) {
    const msgs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[aria-live="assertive"]'))
        .map((e) => e.textContent.trim()).filter(Boolean)
    ).catch(() => []);
    console.log(`  ⚠ ${invalid} error(s): ${msgs.slice(0, 3).join(' | ')}`);
    return false;
  }
  return true;
}

async function downloadImageFromElement(page, filePath) {
  const candidate = page.locator('img[src*="googleusercontent.com"]').first();
  if ((await candidate.count()) === 0) {
    return false;
  }

  const imageUrl = await candidate.evaluate((element) => element.currentSrc || element.src || '').catch(() => '');
  if (!imageUrl) {
    return false;
  }

  const response = await fetch(imageUrl, {
    headers: {
      'user-agent': 'Mozilla/5.0',
      accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
    redirect: 'follow',
  });

  if (!response.ok) {
    return false;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/')) {
    return false;
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length) {
    return false;
  }

  await writeFile(filePath, buffer);
  return contentType;
}

async function main() {
  await rm(IMAGES_DIR, { recursive: true, force: true });
  await mkdir(IMAGES_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    viewport:  { width: 1280, height: 900 },
  });

  const page = await context.newPage();
  console.log('📋 Loading form…');
  await page.goto(FORM_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(2000);

  const results = new Map();

  for (let formPage = 1; formPage <= 7; formPage++) {
    console.log(`\n📄 Form Page ${formPage}`);
    await page.waitForTimeout(1000);

    const imgInfo = IMAGE_PAGES[formPage];
    if (imgInfo) {
      const fileName = `${imgInfo.base}.png`;
      const filePath = path.join(IMAGES_DIR, fileName);
      const fetchedContentType = await downloadImageFromElement(page, filePath);
      if (fetchedContentType) {
        console.log(`  🖼️ ${fileName}`);
        results.set(imgInfo.imageId, { fileName, contentType: fetchedContentType, downloadMode: 'direct-fetch' });
      } else {
        const fallbackPath = path.join(IMAGES_DIR, `page-${formPage}-full.png`);
        await page.screenshot({ path: fallbackPath, fullPage: true });
        console.log(`  📸 page-${formPage}-full.png`);
        results.set(imgInfo.imageId, { fileName: path.basename(fallbackPath), contentType: 'image/png', downloadMode: 'page-screenshot' });
      }
    }

    if (formPage === 7) {
      console.log('  ✓ Final page reached.');
      break;
    }

    const filler = PAGE_FILLERS[formPage];
    if (filler) await filler(page);
    await page.waitForTimeout(600);

    // Try advancing (max 3 attempts)
    let advanced = false;
    for (let retry = 0; retry < 3; retry++) {
      if (await clickNext(page)) { advanced = true; break; }
      console.log(`  Retry ${retry + 1} — re-filling…`);
      if (filler) await filler(page);
      await page.waitForTimeout(500);
    }

    if (!advanced) {
      console.log(`  ❌ Stuck on page ${formPage}`);
      await page.screenshot({ path: path.join(IMAGES_DIR, `stuck-${formPage}.png`), fullPage: true });
      break;
    }
    console.log(`  ✅ → Page ${formPage + 1}`);
  }

  await browser.close();

  // Update JSON
  const data = JSON.parse(await readFile(JSON_PATH, 'utf8'));
  for (const [imageId, res] of results) {
    if (!res) continue;
    const rel = path.join('images', res.fileName);
    for (const p of data.pages)
      for (const item of p.items)
        if (item.kind === 'image' && item.imageId === imageId)
          Object.assign(item, { downloadedFile: rel, contentType: res.contentType, downloadMode: res.downloadMode });
    for (const im of data.images)
      if (im.imageId === imageId)
        Object.assign(im, { ...res, filePath: path.join(IMAGES_DIR, res.fileName) });
  }
  data.generatedAt = new Date().toISOString();
  await writeFile(JSON_PATH, `${JSON.stringify(data, null, 2)}\n`);

  const ok = [...results.values()].filter(Boolean).length;
  console.log(`\n✅ Done: ${ok}/${Object.keys(IMAGE_PAGES).length} images — form_data.json updated`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
