import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const DEFAULT_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSdMBNBu1PGjGFsLjg_3Yu23_ei1dPY9yzsoStGMyZ6U1OKVOw/viewform';
const OUTPUT_JSON = path.resolve('form_data.json');
const IMAGES_DIR = path.resolve('images');

const FORM_URL = process.argv[2] || DEFAULT_URL;

function parseTitle(html) {
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  return titleMatch ? titleMatch[1].replace(/\s*-\s*Google Forms\s*$/i, '').trim() : null;
}

function extractJsArrayLiteral(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error(`Could not find marker: ${marker}`);
  }

  const arrayStart = source.indexOf('[', markerIndex);
  if (arrayStart === -1) {
    throw new Error('Could not find start of FB_PUBLIC_LOAD_DATA_ array');
  }

  let depth = 0;
  let inString = null;
  let escaped = false;

  for (let index = arrayStart; index < source.length; index += 1) {
    const char = source[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === inString) {
        inString = null;
      }
      continue;
    }

    if (char === '"' || char === '\'' || char === '`') {
      inString = char;
      continue;
    }

    if (char === '[') {
      depth += 1;
      continue;
    }

    if (char === ']') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(arrayStart, index + 1);
      }
    }
  }

  throw new Error('Could not balance FB_PUBLIC_LOAD_DATA_ array literal');
}

function safeSlug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'item';
}

function detectExtension(contentType) {
  const normalized = (contentType || '').toLowerCase();
  if (normalized.includes('image/jpeg') || normalized.includes('image/jpg')) return 'jpg';
  if (normalized.includes('image/png')) return 'png';
  if (normalized.includes('image/webp')) return 'webp';
  if (normalized.includes('image/gif')) return 'gif';
  if (normalized.includes('image/svg+xml')) return 'svg';
  if (normalized.includes('image/bmp')) return 'bmp';
  return 'bin';
}

function parseOptions(optionArray = []) {
  return optionArray.map((option) => ({
    label: option?.[0] ?? '',
    isOther: Boolean(option?.[4]),
  }));
}

function parseQuestion(entry) {
  const [id, title, description, type, payload, , extra] = entry;
  const base = {
    id,
    title,
    description: description || null,
    rawType: type,
  };

  if (type === 0 || type === 1) {
    const config = payload?.[0] || [];
    return {
      ...base,
      kind: 'question',
      questionType: type === 0 ? 'short_text' : 'paragraph',
      required: Boolean(config?.[2]),
      validation: config?.[4] || null,
    };
  }

  if (type === 2 || type === 3 || type === 4) {
    const config = payload?.[0] || [];
    const options = parseOptions(config?.[1] || []);
    return {
      ...base,
      kind: 'question',
      questionType: type === 2 ? 'multiple_choice' : type === 3 ? 'dropdown' : 'checkboxes',
      required: Boolean(config?.[2]),
      options,
      hasOtherOption: options.some((option) => option.isOther),
    };
  }

  if (type === 5) {
    const config = payload?.[0] || [];
    const scaleValues = (config?.[1] || []).map((value) => value?.[0] ?? value);
    return {
      ...base,
      kind: 'question',
      questionType: 'linear_scale',
      required: Boolean(config?.[2]),
      scale: {
        values: scaleValues,
        leftLabel: config?.[3]?.[0] ?? null,
        rightLabel: config?.[3]?.[1] ?? null,
      },
    };
  }

  if (type === 11) {
    const imageMeta = extra || entry?.[6] || [];
    const imageId = imageMeta?.[0] || null;
    const dimensions = imageMeta?.[2] || [];
    return {
      ...base,
      kind: 'image',
      imageId,
      imageUrl: imageId ? `https://lh3.googleusercontent.com/d/${imageId}` : null,
      width: dimensions?.[0] ?? null,
      height: dimensions?.[1] ?? null,
    };
  }

  if (type === 6) {
    return {
      ...base,
      kind: 'content_block',
    };
  }

  if (type === 8) {
    return {
      ...base,
      kind: 'section_break',
    };
  }

  return {
    ...base,
    kind: 'unknown',
    payload: payload || null,
  };
}

function buildPages(formData, title) {
  const introText = formData?.[1]?.[0] ?? null;
  const entries = formData?.[1]?.[1] ?? [];
  const pages = [];
  let currentPage = {
    pageNumber: 1,
    title: null,
    description: null,
    items: [],
  };

  for (const entry of entries) {
    const type = entry?.[3];
    if (type === 8) {
      if (currentPage.items.length || currentPage.title !== null || currentPage.description !== null || pages.length === 0) {
        pages.push(currentPage);
      }
      currentPage = {
        pageNumber: pages.length + 1,
        title: entry?.[1] ?? null,
        description: entry?.[2] ?? null,
        items: [],
      };
      continue;
    }

    currentPage.items.push(parseQuestion(entry));
  }

  pages.push(currentPage);

  return {
    sourceUrl: FORM_URL,
    title,
    introText,
    pages,
  };
}

async function downloadImages(pages) {
  await rm(IMAGES_DIR, { recursive: true, force: true });
  await mkdir(IMAGES_DIR, { recursive: true });
  const downloaded = [];

  const imageItems = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (item.kind === 'image' && item.imageId) {
        imageItems.push({ pageNumber: page.pageNumber, ...item });
      }
    }
  }

  for (let index = 0; index < imageItems.length; index += 1) {
    const image = imageItems[index];
    const response = await fetch(image.imageUrl, {
      headers: {
        'user-agent': 'Mozilla/5.0',
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      redirect: 'follow',
    });

    const contentType = response.headers.get('content-type') || '';
    const fileBase = `image-${String(index + 1).padStart(2, '0')}-${safeSlug(image.title || image.imageId)}`;
    const buffer = Buffer.from(await response.arrayBuffer());
    const looksLikeImage = contentType.startsWith('image/') || buffer[0] === 0xff || buffer[0] === 0x89 || buffer[0] === 0x47 || buffer[0] === 0x42;

    let fileName;
    let filePath;
    let downloadMode;

    if (response.ok && looksLikeImage) {
      const extension = detectExtension(contentType || 'image/octet-stream');
      fileName = `${fileBase}.${extension}`;
      filePath = path.join(IMAGES_DIR, fileName);
      await writeFile(filePath, buffer);
      downloadMode = 'fetched';
    } else {
      fileName = `${fileBase}.svg`;
      filePath = path.join(IMAGES_DIR, fileName);
      const placeholder = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" role="img" aria-labelledby="title desc">\n  <title>${escapeXml(image.title || image.imageId)}</title>\n  <desc>Image unavailable in this environment. Original source URL: ${escapeXml(image.imageUrl || '')}</desc>\n  <rect width="1200" height="800" fill="#f6f7fb"/>\n  <rect x="48" y="48" width="1104" height="704" rx="28" fill="#ffffff" stroke="#d9dbe7"/>\n  <text x="88" y="150" fill="#111827" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700">${escapeXml(image.title || 'Image')}</text>\n  <text x="88" y="220" fill="#4b5563" font-family="Arial, Helvetica, sans-serif" font-size="26">${escapeXml(image.imageId || '')}</text>\n  <text x="88" y="290" fill="#6b7280" font-family="Arial, Helvetica, sans-serif" font-size="24">Original image could not be fetched here.</text>\n  <text x="88" y="340" fill="#6b7280" font-family="Arial, Helvetica, sans-serif" font-size="24">See form JSON for the source image URL and dimensions.</text>\n</svg>\n`;
      await writeFile(filePath, placeholder);
      downloadMode = 'placeholder';
    }

    const record = {
      pageNumber: image.pageNumber,
      id: image.id,
      title: image.title,
      description: image.description,
      imageId: image.imageId,
      imageUrl: image.imageUrl,
      width: image.width,
      height: image.height,
      contentType,
      downloadMode,
      fileName,
      filePath,
    };
    downloaded.push(record);

    for (const page of pages) {
      for (const item of page.items) {
        if (item.kind === 'image' && item.imageId === image.imageId) {
          item.downloadedFile = path.join('images', fileName);
          item.contentType = contentType;
        }
      }
    }
  }

  return downloaded;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function main() {
  const response = await fetch(FORM_URL, {
    headers: {
      'user-agent': 'Mozilla/5.0',
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch form: ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const title = parseTitle(html);
  const arrayLiteral = extractJsArrayLiteral(html, 'var FB_PUBLIC_LOAD_DATA_ = ');
  const formData = vm.runInNewContext(`(${arrayLiteral})`, {}, { timeout: 2000 });
  const structure = buildPages(formData, title);
  const images = await downloadImages(structure.pages);

  const output = {
    generatedAt: new Date().toISOString(),
    sourceUrl: FORM_URL,
    title: structure.title,
    introText: structure.introText,
    pages: structure.pages,
    images,
  };

  await writeFile(OUTPUT_JSON, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`Wrote ${OUTPUT_JSON}`);
  console.log(`Downloaded ${images.length} images into ${IMAGES_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
