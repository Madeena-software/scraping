import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORM_DATA_PATH = path.join(__dirname, 'form_data.json');
const IMAGES_DIR = path.join(__dirname, 'images');
const USER_DATA_DIR = path.join(__dirname, '.google-forms-profile');
const FORMS_HOME_URL = 'https://docs.google.com/forms/u/0/?hl=en';

const GOOGLE_USER = process.env.GOOGLE_USER || '';
const GOOGLE_PASS = process.env.GOOGLE_PASS || '';
const HEADLESS = String(process.env.HEADLESS || '').toLowerCase() === 'true';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isGoogleSignInUrl(url) {
  return /accounts\.google\.com/.test(url);
}

async function loadFormData() {
  const raw = await readFile(FORM_DATA_PATH, 'utf8');
  return JSON.parse(raw);
}

async function waitForGoogleForms(page) {
  if (!isGoogleSignInUrl(page.url())) {
    return;
  }

  console.log('Google sign-in is required. Complete any 2-step verification in the browser window.');

  const emailField = page.getByRole('textbox', { name: /Email or phone/i }).first();
  if (await emailField.count().catch(() => 0)) {
    if (GOOGLE_USER) {
      await emailField.fill(GOOGLE_USER);
      const nextButton = page.getByRole('button', { name: /^Next$/i }).first();
      await nextButton.click().catch(() => {});
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(1000);
    }
  }

  const passwordField = page.locator('input[type="password"]').first();
  if (await passwordField.count().catch(() => 0)) {
    if (GOOGLE_PASS) {
      await passwordField.fill(GOOGLE_PASS);
      const nextButton = page.getByRole('button', { name: /^Next$/i }).first();
      await nextButton.click().catch(() => {});
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(1000);
    }
  }

  while (isGoogleSignInUrl(page.url())) {
    await sleep(1000);
  }
}

async function clickVisibleButton(page, names) {
  for (const name of names) {
    const button = page.getByRole('button', { name: new RegExp(name, 'i') }).first();
    if (await button.count().catch(() => 0)) {
      await button.click();
      return true;
    }
  }
  return false;
}

async function openBlankForm(page) {
  await page.goto(FORMS_HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  if (isGoogleSignInUrl(page.url())) {
    await waitForGoogleForms(page);
    await page.goto(FORMS_HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  }

  const initialPages = page.context().pages().length;
  const blankForm = page.getByText('Blank form', { exact: true }).first();
  if (!(await blankForm.count().catch(() => 0))) {
    throw new Error('Could not find the Blank form tile on Google Forms home.');
  }

  await blankForm.click();
  await sleep(2500);

  const allPages = page.context().pages();
  const editor = allPages.length > initialPages ? allPages[allPages.length - 1] : page;
  await editor.waitForLoadState('networkidle').catch(() => {});

  return editor;
}

async function fillFirstMatchingField(container, selectors, value) {
  for (const selector of selectors) {
    const field = container.locator(selector).first();
    if (await field.count().catch(() => 0)) {
      await field.fill(value);
      return true;
    }
  }
  return false;
}

function resolveImagePath(item) {
  if (item.downloadedFile) {
    return path.join(__dirname, item.downloadedFile);
  }

  if (item.fileName) {
    return path.join(IMAGES_DIR, item.fileName);
  }

  return null;
}

async function waitForListItemCount(page, previousCount) {
  await page.waitForFunction(
    ({ selector, previous }) => document.querySelectorAll(selector).length > previous,
    { selector: '[role="listitem"]', previous: previousCount },
    { timeout: 15000 }
  );
}

async function clickToolbar(page, names) {
  for (const name of names) {
    const button = page.getByRole('button', { name: new RegExp(name, 'i') }).first();
    if (await button.count().catch(() => 0)) {
      await button.click();
      return true;
    }
  }
  return false;
}

async function getNewListItem(page, previousCount) {
  await waitForListItemCount(page, previousCount);
  return page.locator('[role="listitem"]').last();
}

async function setEditorTitle(editor, title, description) {
  const documentTitleCandidates = [
    'input[aria-label="Document title"]',
    '[role="textbox"][aria-label="Document title"]',
    '[contenteditable="true"][aria-label="Document title"]',
  ];
  await fillFirstMatchingField(editor, documentTitleCandidates, title);

  const titleFieldCandidates = [
    '[contenteditable="true"][aria-label*="Form title"]',
    'input[placeholder="Untitled form"]',
    'textarea[placeholder="Untitled form"]',
    '[contenteditable="true"]',
  ];
  await fillFirstMatchingField(editor, titleFieldCandidates, title);

  const descriptionCandidates = [
    '[contenteditable="true"][aria-label*="Form description"]',
    'textarea[placeholder="Form description"]',
    'input[placeholder="Form description"]',
  ];
  await fillFirstMatchingField(editor, descriptionCandidates, description);
}

async function setBlockText(itemCard, title, description) {
  const fields = itemCard.locator('[contenteditable="true"], textarea, input[type="text"]');
  const count = await fields.count();
  if (count > 0) {
    await fields.nth(0).fill(title);
  }
  if (count > 1) {
    await fields.nth(1).fill(description || '');
  }
}

async function setSectionText(itemCard, title, description) {
  const titleField = itemCard.getByRole('textbox', { name: /Section title/i }).first();
  if (await titleField.count().catch(() => 0)) {
    await titleField.fill(title || '');
  }

  const descriptionField = itemCard.getByRole('textbox', { name: /Description/i }).first();
  if (await descriptionField.count().catch(() => 0)) {
    await descriptionField.fill(description || '');
  }
}

async function setContentBlockText(itemCard, title, description) {
  const titleField = itemCard.getByRole('textbox', { name: /^Title$/i }).first();
  if (await titleField.count().catch(() => 0)) {
    await titleField.fill(title || '');
  }

  const descriptionField = itemCard.getByRole('textbox', { name: /Description \(optional\)/i }).first();
  if (await descriptionField.count().catch(() => 0)) {
    await descriptionField.fill(description || '');
  }
}

async function setImageText(itemCard, title, description) {
  const titleField = itemCard.getByRole('textbox', { name: /Image title/i }).first();
  if (await titleField.count().catch(() => 0)) {
    await titleField.fill(title || '');
  }

  const hoverField = itemCard.getByRole('textbox', { name: /Hover text/i }).first();
  if (description && (await hoverField.count().catch(() => 0))) {
    await hoverField.fill(description);
  }
}

async function selectQuestionType(page, questionCard, desiredType) {
  const menuCandidates = [
    questionCard.getByRole('button', { name: /Multiple choice|Short answer|Paragraph|Dropdown|Checkboxes|Linear scale/i }).first(),
    questionCard.getByText(/Multiple choice|Short answer|Paragraph|Dropdown|Checkboxes|Linear scale/i).first(),
  ];

  let trigger = null;
  for (const candidate of menuCandidates) {
    if (await candidate.count().catch(() => 0)) {
      trigger = candidate;
      break;
    }
  }

  if (!trigger) {
    return false;
  }

  await trigger.click();
  await sleep(500);

  const option = page.getByRole('menuitemradio', { name: new RegExp(`^${desiredType}$`, 'i') }).first();
  if (await option.count().catch(() => 0)) {
    await option.click();
    await sleep(500);
    return true;
  }

  const fallback = page.getByText(new RegExp(`^${desiredType}$`, 'i')).first();
  if (await fallback.count().catch(() => 0)) {
    await fallback.click();
    await sleep(500);
    return true;
  }

  return false;
}

async function setQuestionTitle(questionCard, title) {
  const titleFieldCandidates = [
    questionCard.getByRole('textbox', { name: /^Question$/i }).first(),
    questionCard.getByRole('textbox', { name: /^Title$/i }).first(),
  ];

  for (const candidate of titleFieldCandidates) {
    if (await candidate.count().catch(() => 0)) {
      await candidate.fill(title);
      return true;
    }
  }

  return false;
}

async function setRequired(questionCard, required) {
  if (!required) {
    return;
  }

  const switchCandidates = [
    questionCard.getByRole('switch', { name: /Required/i }).first(),
    questionCard.getByRole('checkbox', { name: /Required/i }).first(),
  ];

  for (const candidate of switchCandidates) {
    if (await candidate.count().catch(() => 0)) {
      const checked = await candidate.isChecked().catch(() => false);
      if (!checked) {
        await candidate.click();
      }
      return;
    }
  }
}

async function fillChoiceQuestion(page, questionCard, item) {
  const desiredType = item.questionType === 'multiple_choice'
    ? 'Multiple choice'
    : item.questionType === 'dropdown'
      ? 'Dropdown'
      : 'Checkboxes';

  await selectQuestionType(page, questionCard, desiredType);

  await setQuestionTitle(questionCard, item.title);

  const optionLabels = item.options.filter((option) => !option.isOther).map((option) => option.label).filter(Boolean);

  const optionFields = () => questionCard.getByRole('textbox', { name: /option value/i });

  while ((await optionFields().count().catch(() => 0)) < optionLabels.length) {
    const addOption = questionCard.getByRole('button', { name: /Add option/i }).first();
    if (!(await addOption.count().catch(() => 0))) {
      break;
    }
    await addOption.click();
    await sleep(250);
  }

  for (let index = 0; index < optionLabels.length; index += 1) {
    const field = optionFields().nth(index);
    if (await field.count().catch(() => 0)) {
      await field.fill(optionLabels[index]);
    }
  }

  if (item.hasOtherOption) {
    const otherButton = questionCard.getByRole('button', { name: /Other/i }).first();
    if (await otherButton.count().catch(() => 0)) {
      await otherButton.click();
    }
  }

  await setRequired(questionCard, item.required);
}

async function fillTextQuestion(page, questionCard, item) {
  const desiredType = item.questionType === 'paragraph' ? 'Paragraph' : 'Short answer';
  await selectQuestionType(page, questionCard, desiredType);
  await setQuestionTitle(questionCard, item.title);
  await setRequired(questionCard, item.required);

  if (item.validation) {
    const validationButton = questionCard.getByRole('button', { name: /More|⋮/i }).first();
    if (await validationButton.count().catch(() => 0)) {
      await validationButton.click().catch(() => {});
    }
  }
}

async function fillScaleQuestion(page, questionCard, item) {
  await selectQuestionType(page, questionCard, 'Linear scale');
  await setQuestionTitle(questionCard, item.title);

  const numberFields = questionCard.locator('input[type="number"]');
  if ((await numberFields.count().catch(() => 0)) >= 2) {
    await numberFields.nth(0).fill(item.scale.values[0]);
    await numberFields.nth(1).fill(item.scale.values[item.scale.values.length - 1]);
  }

  const textFields = questionCard.locator('[contenteditable="true"], textarea, input[type="text"]');
  const count = await textFields.count();
  if (count >= 3) {
    const leftField = textFields.nth(count - 2);
    const rightField = textFields.nth(count - 1);
    await leftField.fill(item.scale.leftLabel || '');
    await rightField.fill(item.scale.rightLabel || '');
  }

  await setRequired(questionCard, item.required);
}

async function addImageItem(page, item) {
  const beforeCount = await page.locator('[role="listitem"]').count();
  await clickToolbar(page, ['Add image']);
  await sleep(600);

  const filePath = resolveImagePath(item);
  if (!filePath) {
    throw new Error(`Missing local image path for ${item.title || item.imageId}`);
  }
  const chooserPromise = page.waitForEvent('filechooser').catch(() => null);
  
  // The picker is inside an iframe
  const pickerFrame = page.frameLocator('iframe.picker-frame, iframe[src*="picker"]').first();
  
  // Try to click Upload tab if it exists
  const uploadTab = pickerFrame.getByRole('tab', { name: /Upload/i });
  if (await uploadTab.count().catch(() => 0)) {
    await uploadTab.click().catch(() => {});
  }

  // Find the Browse button inside the picker iframe
  const uploadButton = pickerFrame.getByRole('button', { name: /Upload from computer|Upload|Browse/i }).first();
  if (await uploadButton.count().catch(() => 0)) {
    await uploadButton.click().catch(() => {});
  } else {
    console.warn("Could not find upload button in picker frame.");
  }

  const chooser = await chooserPromise;
  if (chooser) {
    await chooser.setFiles(filePath);
  } else {
    let inputSet = false;
    // Look in all frames, including the likely picker iframe
    for (const frame of page.frames()) {
      try {
        const fileInput = frame.locator('input[type="file"]').first();
        if (await fileInput.count() > 0) {
          await fileInput.setInputFiles(filePath);
          inputSet = true;
          break;
        }
      } catch (e) {
        // Ignore cross-origin frame errors if any
      }
    }
    if (!inputSet) {
      console.warn(`Could not find file input for ${filePath}`);
    }
  }

  await sleep(2000);
  const imageCard = await getNewListItem(page, beforeCount);
  await setImageText(imageCard, item.title || '', item.description || '');
}

async function addContentBlockItem(page, item) {
  const beforeCount = await page.locator('[role="listitem"]').count();
  await clickToolbar(page, ['Add title and description']);
  await sleep(600);
  const card = await getNewListItem(page, beforeCount);
  await setContentBlockText(card, item.title || '', item.description || '');
}

async function addSectionBreak(page, pageInfo) {
  const beforeCount = await page.locator('[role="listitem"]').count();
  await clickToolbar(page, ['Add section']);
  await sleep(600);
  const card = await getNewListItem(page, beforeCount);
  await setSectionText(card, pageInfo.title || '', pageInfo.description || '');
}

async function addQuestion(page, item) {
  const beforeCount = await page.locator('[role="listitem"]').count();
  await clickToolbar(page, ['Add question']);
  await sleep(700);
  const card = await getNewListItem(page, beforeCount);

  if (item.questionType === 'short_text' || item.questionType === 'paragraph') {
    await fillTextQuestion(page, card, item);
  } else if (item.questionType === 'linear_scale') {
    await fillScaleQuestion(page, card, item);
  } else if (item.questionType === 'multiple_choice' || item.questionType === 'dropdown' || item.questionType === 'checkboxes') {
    await fillChoiceQuestion(page, card, item);
  } else {
    await setQuestionTitle(card, item.title);
    await setRequired(card, item.required);
  }
}

async function setFormTitleAndDescription(editor, data) {
  await setEditorTitle(editor, data.title, data.introText);
}

async function buildForm(editor, data) {
  await setFormTitleAndDescription(editor, data);

  for (const pageInfo of data.pages) {
    if (pageInfo.pageNumber > 1) {
      await addSectionBreak(editor, pageInfo);
    }

    for (const item of pageInfo.items) {
      if (item.kind === 'content_block') {
        await addContentBlockItem(editor, item);
        continue;
      }

      if (item.kind === 'image') {
        await addImageItem(editor, item);
        continue;
      }

      if (item.kind === 'question') {
        await addQuestion(editor, item);
      }
    }
  }
}

async function getPreviewUrl(editor) {
  const previewButton = editor.getByRole('button', { name: /Preview/i }).first();
  if (!(await previewButton.count().catch(() => 0))) {
    return null;
  }

  const context = editor.context();
  const popupPromise = context.waitForEvent('page').catch(() => null);
  await previewButton.click();
  const previewPage = await popupPromise;
  if (!previewPage) {
    return null;
  }

  await previewPage.waitForLoadState('networkidle').catch(() => {});
  return previewPage.url();
}

async function main() {
  const data = await loadFormData();
  
  const cdpUrl = process.env.CDP_URL || 'http://localhost:9222';
  console.log(`Connecting to existing browser via CDP: ${cdpUrl}...`);
  const browser = await chromium.connectOverCDP(cdpUrl);
  
  const defaultContext = browser.contexts()[0];
  
  // Clean up any old tabs, especially stuck sign-in ones
  let page;
  const existingPages = defaultContext.pages();
  for (const p of existingPages) {
     const url = p.url();
     if (isGoogleSignInUrl(url)) {
         await p.close().catch(() => {});
     } else if (!page) {
         page = p;
     }
  }
  if (!page) {
     page = await defaultContext.newPage();
  }

  const editor = await openBlankForm(page);
  await buildForm(editor, data);
  await sleep(2000);

  const editUrl = editor.url();
  const publishedUrl = await getPreviewUrl(editor);

  console.log(`Edit URL: ${editUrl}`);
  console.log(`Published URL: ${publishedUrl || 'unavailable'}`);

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});