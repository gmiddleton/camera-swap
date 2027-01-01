// Loaded before inject.js in tests. Stands in for the browser's own camera and
// screen capture: each camera is a plain colour, so tests can see which is on.
(() => {
  const CAMERAS = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255] };
  const details = new WeakMap();
  const open = new Set();
  const plugged = new Set(Object.keys(CAMERAS));

  function paint(rgb, width, height) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    context.fillStyle = `rgb(${rgb})`;
    context.fillRect(0, 0, width, height);
    const generator = new MediaStreamTrackGenerator({ kind: 'video' });
    const writer = generator.writable.getWriter();
    const timer = setInterval(() => {
      if (generator.readyState === 'ended') return clearInterval(timer);
      writer.write(new VideoFrame(canvas, { timestamp: performance.now() * 1000 })).catch(() => {});
    }, 33);
    return generator;
  }

  const { getSettings } = MediaStreamTrack.prototype;
  MediaStreamTrack.prototype.getSettings = function () {
    return details.get(this) ?? getSettings.call(this);
  };
  Object.defineProperty(MediaStreamTrack.prototype, 'label', {
    get() {
      return `Camera ${details.get(this)?.deviceId}`;
    },
    configurable: true,
  });
  MediaDevices.prototype.enumerateDevices = async () =>
    [...plugged].map((id) => ({ kind: 'videoinput', deviceId: id, groupId: id, label: `Camera ${id}` }));
  MediaDevices.prototype.getUserMedia = async ({ video }) => {
    const id = video.deviceId?.exact ?? 'red';
    if (!plugged.has(id)) throw new DOMException('missing', 'NotFoundError');
    const track = paint(CAMERAS[id], id === 'blue' ? 320 : 640, id === 'blue' ? 240 : 480);
    details.set(track, { deviceId: id, groupId: id, width: 640, height: 480, frameRate: 30 });
    open.add({ id, track });
    return new MediaStream([track]);
  };
  MediaDevices.prototype.getDisplayMedia = async () => new MediaStream([paint([9, 9, 9], 64, 64)]);

  window.fake = {
    open: () => [...open].filter((c) => c.track.readyState === 'live').map((c) => c.id),
    unplug(id) {
      plugged.delete(id);
      for (const camera of open) {
        if (camera.id !== id || camera.track.readyState === 'ended') continue;
        camera.track.stop();
        camera.track.dispatchEvent(new Event('ended'));
      }
    },
  };
})();
