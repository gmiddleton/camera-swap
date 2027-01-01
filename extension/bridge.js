// Runs in the extension's isolated world. Passes settings from extension
// storage to inject.js, and the camera names inject.js sees back to storage.
(() => {
  const DEFAULTS = { enabled: true, normalCamera: '', sharingCamera: '' };

  async function sendSettings() {
    // After the extension is reloaded, scripts in open tabs lose its APIs.
    if (!chrome.runtime?.id) return;
    const settings = await chrome.storage.local.get(DEFAULTS);
    window.dispatchEvent(
      new CustomEvent('camera-swap:settings', { detail: JSON.stringify(settings) }),
    );
  }

  window.addEventListener('camera-swap:hello', sendSettings);

  window.addEventListener('camera-swap:cameras', (event) => {
    if (!chrome.runtime?.id) return;
    try {
      const cameras = JSON.parse(event.detail);
      if (Array.isArray(cameras) && cameras.every((name) => typeof name === 'string')) {
        chrome.storage.local.set({ cameras });
      }
    } catch {
      // Not one of our messages.
    }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (Object.keys(DEFAULTS).some((key) => key in changes)) sendSettings();
  });

  sendSettings();
})();
