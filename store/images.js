// Draws the Chrome Web Store images around the real settings popup.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.join(import.meta.dirname, '..');
const dataUrl = (type, buffer) => `data:${type};base64,${buffer.toString('base64')}`;
const icon = dataUrl('image/svg+xml', await readFile(path.join(root, 'design/icon.svg')));
await mkdir(path.join(root, 'dist'), { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });

const popup = await browser.newPage({
  viewport: { width: 312, height: 170 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
});
await popup.addInitScript(() => {
  const saved = {
    enabled: true,
    normalCamera: '',
    sharingCamera: 'Desk camera',
    cameras: ['Laptop camera', 'Desk camera'],
  };
  window.chrome = {
    storage: { local: { get: async () => saved }, onChanged: { addListener() {} } },
  };
});
await popup.goto(`file://${root}/extension/popup.html`);
const settings = dataUrl('image/png', await popup.screenshot());

const styles = `
  * { box-sizing: border-box; margin: 0; }
  body { font-family: system-ui, sans-serif; color: #fff; background: #312e81; }
  main { display: flex; align-items: center; height: 100vh; }`;

async function draw(name, width, height, body) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<style>${styles}</style>${body}`);
  await page.screenshot({ path: path.join(root, 'dist', name) });
}

await draw('screenshot.png', 1280, 800, `
  <main style="gap: 64px; padding: 0 72px">
    <div style="flex: 1">
      <img src="${icon}" width="88" />
      <h1 style="font-size: 54px; line-height: 1.1; margin: 28px 0 20px">Share your screen. Switch your camera.</h1>
      <p style="font-size: 24px; line-height: 1.45; color: #c7d2fe">Changes to your other camera while you share in Google Meet or a Slack huddle, then changes back when you stop.</p>
    </div>
    <img src="${settings}" width="546" style="border-radius: 14px; box-shadow: 0 24px 60px #0007" />
  </main>`);
await draw('promo.png', 440, 280, `
  <main style="gap: 24px; padding: 0 32px">
    <img src="${icon}" width="104" />
    <div>
      <h1 style="font-size: 32px">camera-swap</h1>
      <p style="font-size: 18px; line-height: 1.35; margin-top: 8px; color: #c7d2fe">Another camera while you share your screen</p>
    </div>
  </main>`);
await browser.close();
