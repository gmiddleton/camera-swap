# camera-swap

A Chrome extension that switches to another camera while you share your screen in Google Meet or a Slack huddle, then switches back when you stop.

<img src="docs/screenshot.png" width="720" alt="The camera-swap popup, with Desk camera chosen under While sharing and Camera chosen in the meeting under The rest of the time.">

- Works in meetings opened in Chrome. It can't reach the Slack desktop app.
- The meeting sees one continuous camera, so its own camera setting doesn't change.
- The old camera stays on until the new one is ready, so there is no black gap. The camera not in use is turned off.
- If the sharing camera is unplugged, it goes back to the normal one.
- Nothing is recorded or sent anywhere. The extension saves only your choices and the names of your cameras, in Chrome on your computer. See the [privacy policy](https://gmiddleton.github.io/camera-swap/).

## Install

Requires Chrome 119 or later.

camera-swap is available on the [Chrome Web Store](https://chrome.google.com/webstore/detail/gamfcbjlaefmocfjmobedjcghdifjpoh). After you add it, reload any Meet or Slack tabs that were already open.

To install it from source instead:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder.
3. Reload any Meet or Slack tabs that were already open.

## Set up

1. Open a meeting in Chrome and turn your camera on, so that the extension can see your cameras.
2. Click the camera-swap icon in the toolbar. It may be under the puzzle-piece menu.
3. Under **While sharing**, pick the camera to switch to.

**The rest of the time** uses the camera chosen in the meeting, unless you pick another. Changes apply straight away, including during a call.

## Good to know

- Your sharing state is shared between tabs of the same site. With two Meet calls open, sharing in one switches the camera in both.
- If you turn the extension on during a call, turn your camera off and on again for it to take effect.
- Cameras are remembered by name. Two identical cameras are told apart by the order Chrome lists them, which can change when you plug them in again.
- It relies on `MediaStreamTrackProcessor` and `MediaStreamTrackGenerator`, which are specific to Chromium browsers. Without them, the extension does nothing and the meeting uses the camera as usual.

## Test

```bash
npm install
npx playwright install chromium
npm test
```

The tests run the extension in Chromium on a stand-in page with simulated cameras. They don't join real Meet or Slack calls.

## Build

```bash
npm run build
```

This makes everything to upload to the Chrome Web Store, in `dist/`:

- `camera-swap.zip`: the extension
- `screenshot.png` and `promo.png`: the listing images

GitHub builds the same files on every push. Download them from the **Artifacts** section of the run.

Raise `version` in `extension/manifest.json` before each upload. The text for the listing is in `store/listing.md`, and the [privacy policy](https://gmiddleton.github.io/camera-swap/) is in `store/privacy-policy.html`. GitHub Pages publishes the policy again whenever it changes on `main`.

## Files

- `extension/inject.js`: runs in the meeting page. Supplies the camera and watches for screen sharing.
- `extension/bridge.js`: passes settings between the page and the extension.
- `extension/popup.html`, `extension/popup.js`: the settings popup.
- `extension/icons/`: the icon at each size Chrome uses, rendered from the drawings in `design/`.
- `store/`: the text for the Chrome Web Store listing, the privacy policy, and the script that draws the images.
- `docs/screenshot.png`: the picture at the top of this page, copied from `dist/` after `npm run build`.
- `test/`: the tests and simulated cameras.

## License

MIT. See [LICENSE](LICENSE).
