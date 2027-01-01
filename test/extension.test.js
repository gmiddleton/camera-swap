import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { chromium } from 'playwright';

const root = path.join(import.meta.dirname, '..');
const URL = 'https://meet.google.com/test';

// Starts Chromium with the extension. Requests are answered locally, so nothing
// reaches the real Google Meet.
async function launch({ fakeCameras, args = [] }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'camera-swap-'));
  const extension = path.join(dir, 'extension');
  await cp(path.join(root, 'extension'), extension, { recursive: true });
  if (fakeCameras) {
    await cp(path.join(root, 'test/fake-cameras.js'), path.join(extension, 'fake-cameras.js'));
    const file = path.join(extension, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    manifest.content_scripts[0].js.unshift('fake-cameras.js');
    await writeFile(file, JSON.stringify(manifest));
  }
  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, ...args],
  });
  await context.route('https://**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>test</title>' }),
  );

  const finder = await context.newPage();
  await finder.goto('chrome://extensions');
  const id = await finder.evaluate(async () => {
    const all = await chrome.developerPrivate.getExtensionsInfo();
    return all.find((item) => item.name === 'camera-swap').id;
  });
  await finder.close();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  return {
    context,
    popup,
    async close() {
      await context.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

const save = (popup, settings) =>
  popup.evaluate((values) => chrome.storage.local.set(values), settings);

async function until(check, expected) {
  let actual;
  for (let i = 0; i < 60; i++) {
    actual = await check();
    if (JSON.stringify(actual) === JSON.stringify(expected)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepEqual(actual, expected);
}

describe('with coloured cameras', () => {
  let browser;
  let page;

  before(async () => {
    browser = await launch({ fakeCameras: true });
  });
  after(() => browser?.close());

  beforeEach(async () => {
    await save(browser.popup, {
      enabled: true,
      normalCamera: '',
      sharingCamera: 'Camera green',
    });
    page = await browser.context.newPage();
    await page.goto(URL);
  });
  afterEach(() => page.close());

  const start = (target = page) =>
    target.evaluate(async () => {
      window.stream = await navigator.mediaDevices.getUserMedia({ video: true });
      window.video = document.createElement('video');
      video.muted = true;
      video.srcObject = stream;
      document.body.append(video);
      await video.play();
    });
  const colour = (target = page) =>
    target.evaluate(() => {
      const context = new OffscreenCanvas(1, 1).getContext('2d');
      context.drawImage(video, 0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      const top = Math.max(r, g, b);
      return top < 100 ? 'black' : top === r ? 'red' : top === g ? 'green' : 'blue';
    });
  const openCameras = () => page.evaluate(() => fake.open());
  const share = (target = page) =>
    target.evaluate(async () => {
      window.screen1 = await navigator.mediaDevices.getDisplayMedia({ video: true });
    });
  const unshare = () => page.evaluate(() => screen1.getTracks().forEach((t) => t.stop()));

  test('switches while sharing and back after, closing the unused camera', async () => {
    await start();
    await until(colour, 'red');
    await share();
    await until(colour, 'green');
    await until(openCameras, ['green']);
    await unshare();
    await until(colour, 'red');
    await until(openCameras, ['red']);
  });

  test('the page keeps the same live track and camera identity', async () => {
    await start();
    await share();
    await until(colour, 'green');
    const seen = await page.evaluate(() => {
      const [track] = stream.getVideoTracks();
      return [track.readyState, track.label, track.getSettings().deviceId];
    });
    assert.deepEqual(seen, ['live', 'Camera red', 'red']);
  });

  test("notices Chrome's own Stop sharing button", async () => {
    await start();
    await share();
    await until(colour, 'green');
    await page.evaluate(() => {
      const [track] = screen1.getTracks();
      MediaStreamTrack.prototype.stop.call(track);
      track.dispatchEvent(new Event('ended'));
    });
    await until(colour, 'red');
  });

  test('keeps the sharing camera until every clone of the share ends', async () => {
    await start();
    await share();
    await page.evaluate(() => (window.copy = screen1.clone()));
    await unshare();
    await until(colour, 'green');
    await page.waitForTimeout(800);
    assert.equal(await colour(), 'green');
    await page.evaluate(() => copy.getTracks()[0].stop());
    await until(colour, 'red');
  });

  test('a camera turned on during a share starts on the sharing camera', async () => {
    await share();
    await start();
    assert.equal(await colour(), 'green');
  });

  test('releases the camera only when the page has stopped every clone', async () => {
    await start();
    await page.evaluate(() => {
      window.copy = stream.clone();
      stream.getTracks()[0].stop();
      video.srcObject = copy;
      return video.play();
    });
    await until(colour, 'red');
    await share();
    await until(colour, 'green');
    await page.evaluate(() => copy.getTracks()[0].stop());
    await until(openCameras, []);
  });

  test('ends up right after starting and stopping quickly', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await share();
      await unshare();
    }
    await page.waitForTimeout(1500);
    assert.equal(await colour(), 'red');
    assert.deepEqual(await openCameras(), ['red']);
  });

  test('falls back when the sharing camera is unplugged', async () => {
    await start();
    await share();
    await until(colour, 'green');
    await page.evaluate(() => fake.unplug('green'));
    await until(colour, 'red');
  });

  test('ends the track when no camera is left', async () => {
    await start();
    await page.evaluate(() => {
      window.ended = 0;
      stream.getTracks()[0].onended = () => ended++;
      fake.unplug('red');
    });
    await until(() => page.evaluate(() => [stream.getTracks()[0].readyState, ended]), ['ended', 1]);
  });

  test('settings apply during a call', async () => {
    await start();
    await save(browser.popup, { normalCamera: 'Camera blue' });
    await until(colour, 'blue');
    await share();
    await until(colour, 'green');
    await save(browser.popup, { enabled: false });
    await until(colour, 'red');
  });

  test('a share in another window of the same site also switches', async () => {
    await start();
    const other = await browser.context.newPage();
    await other.goto(URL);
    await share(other);
    await until(colour, 'green');
    await other.close();
    await until(colour, 'red');
  });

  test('the far end of a call sees the switch', async () => {
    await start();
    await page.evaluate(async () => {
      const a = new RTCPeerConnection();
      const b = new RTCPeerConnection();
      a.onicecandidate = (e) => b.addIceCandidate(e.candidate);
      b.onicecandidate = (e) => a.addIceCandidate(e.candidate);
      b.ontrack = (e) => {
        video.srcObject = new MediaStream([e.track]);
        video.play();
      };
      a.addTrack(stream.getTracks()[0], stream);
      await a.setLocalDescription();
      await b.setRemoteDescription(a.localDescription);
      await b.setLocalDescription();
      await a.setRemoteDescription(b.localDescription);
      window.peers = [a, b];
    });
    await until(colour, 'red');
    await save(browser.popup, { sharingCamera: 'Camera blue' }); // Different size too.
    await share();
    await until(colour, 'blue');
    await unshare();
    await until(colour, 'red');
  });

  test('the popup says so when no sharing camera is chosen', async () => {
    await start();
    const { popup } = browser;
    const shown = () => popup.locator('#choose').isVisible();
    await until(shown, false);
    await save(popup, { sharingCamera: '' });
    await until(shown, true);
    await save(popup, { enabled: false });
    await until(shown, false);
  });

  test('the popup lists cameras and saves the choice', async () => {
    await start();
    const { popup } = browser;
    const options = () => popup.locator('#sharingCamera option').allTextContents();
    await until(options, ["Don't switch", 'Camera red', 'Camera green', 'Camera blue']);
    await popup.selectOption('#sharingCamera', 'Camera blue');
    await share();
    await until(colour, 'blue');
  });
});

test("works with Chromium's own test cameras and screen capture", async () => {
  const browser = await launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream=device-count=2',
    ],
  });
  try {
    const page = await browser.context.newPage();
    const warnings = [];
    page.on('console', (message) => {
      if (message.text().includes('[camera-swap]')) warnings.push(message.text());
    });
    await page.goto(URL);
    const result = await page.evaluate(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      window.stream = stream;
      const video = document.createElement('video');
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      return { tracks: stream.getTracks().map((t) => t.kind).sort(), width: video.videoWidth };
    });
    assert.deepEqual(result.tracks, ['audio', 'video']);
    assert.ok(result.width > 0);

    const cameras = () =>
      browser.popup.evaluate(async () => (await chrome.storage.local.get('cameras')).cameras?.length);
    await until(cameras, 2);
    await page.evaluate(async () => {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screen.getTracks()[0].stop();
    });
    assert.deepEqual(warnings, []);
  } finally {
    await browser.close();
  }
});
