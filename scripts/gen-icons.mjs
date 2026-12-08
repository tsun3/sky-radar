// Renders public/favicon.svg into the PNG icons used by the manifest and iOS.
// Needs Playwright with Chromium (npx playwright install chromium).
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'public/favicon.svg'), 'utf8');
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

// Maskable icons are cropped to a circle of 80 % diameter at most: shrink the artwork into that zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#06090d"/>
<g transform="translate(256 256) scale(0.8) translate(-256 -256)">${inner}</g>
</svg>`;

const jobs = [
  { file: 'apple-touch-icon.png', size: 180, svg },
  { file: 'icon-192.png', size: 192, svg },
  { file: 'icon-512.png', size: 512, svg },
  { file: 'icon-maskable-512.png', size: 512, svg: maskable },
];

const outDir = join(root, 'public/icons');
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const job of jobs) {
    const page = await browser.newPage({ viewport: { width: job.size, height: job.size }, deviceScaleFactor: 1 });
    const src = `data:image/svg+xml;base64,${Buffer.from(job.svg).toString('base64')}`;
    await page.setContent(
      `<html><body style="margin:0;background:#06090d"><img src="${src}" width="${job.size}" height="${job.size}" style="display:block"></body></html>`,
    );
    await page.waitForFunction(() => document.images[0]?.complete);
    await page.screenshot({ path: join(outDir, job.file), omitBackground: false });
    await page.close();
    console.log(`public/icons/${job.file} (${job.size}px)`);
  }
} finally {
  await browser.close();
}
