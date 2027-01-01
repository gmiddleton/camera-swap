// Runs inside the meeting page, before the page's own scripts.
//
// When the page asks for a camera it gets a "feed": a video track that we write
// frames into. The camera behind the feed can then change without the page
// noticing. Screen shares are watched to decide which camera that should be.
(() => {
  const INSTALLED = Symbol.for('camera-swap');
  if (window[INSTALLED] || !navigator.mediaDevices) return;
  if (!window.MediaStreamTrackProcessor || !window.MediaStreamTrackGenerator) return;
  Object.defineProperty(window, INSTALLED, { value: true });

  const WARM_UP_MS = 300; // Cameras often start dark, so skip the first frames.
  const OPEN_TIMEOUT_MS = 5000;
  const FIRST_SETTLE_MS = 3000;

  const devicesProto = MediaDevices.prototype;
  const trackProto = MediaStreamTrack.prototype;
  const streamProto = MediaStream.prototype;
  const native = {
    getUserMedia: devicesProto.getUserMedia,
    getDisplayMedia: devicesProto.getDisplayMedia,
    enumerateDevices: devicesProto.enumerateDevices,
    stop: trackProto.stop,
    clone: trackProto.clone,
    getSettings: trackProto.getSettings,
    getCapabilities: trackProto.getCapabilities,
    getConstraints: trackProto.getConstraints,
    applyConstraints: trackProto.applyConstraints,
    label: Object.getOwnPropertyDescriptor(trackProto, 'label').get,
    cloneStream: streamProto.clone,
  };

  const warn = (...args) => console.warn('[camera-swap]', ...args);
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // --- Settings -----------------------------------------------------------

  let settings = { enabled: true, normalCamera: '', sharingCamera: '' };
  const settingsLoaded = new Promise((resolve) => {
    window.addEventListener('camera-swap:settings', (event) => {
      try {
        settings = { ...settings, ...JSON.parse(event.detail) };
      } catch {
        return;
      }
      resolve();
      refreshFeeds();
    });
  });
  window.dispatchEvent(new CustomEvent('camera-swap:hello'));

  // --- Cameras ------------------------------------------------------------

  // Device ids differ from site to site, so settings refer to cameras by name.
  // Two cameras with the same name become "Name" and "Name #2".
  async function listCameras() {
    const devices = await native.enumerateDevices.call(navigator.mediaDevices);
    const seen = new Map();
    const cameras = [];
    for (const { kind, label, deviceId } of devices) {
      if (kind !== 'videoinput' || !label) continue;
      const count = (seen.get(label) ?? 0) + 1;
      seen.set(label, count);
      cameras.push({ name: count > 1 ? `${label} #${count}` : label, deviceId });
    }
    return cameras;
  }

  async function reportCameras() {
    const names = (await listCameras()).map((camera) => camera.name);
    if (!names.length) return;
    window.dispatchEvent(
      new CustomEvent('camera-swap:cameras', { detail: JSON.stringify(names) }),
    );
  }

  // --- Track groups -------------------------------------------------------

  // A group is a track plus every clone the page makes of it. It is finished
  // once all of them have ended.
  const groups = new WeakMap();

  class TrackGroup {
    constructor(onFinished, feed = null) {
      this.live = new Set();
      this.onFinished = onFinished;
      this.feed = feed;
    }

    add(track) {
      groups.set(track, this);
      this.live.add(track);
      track.addEventListener('ended', () => this.check());
    }

    check() {
      if (!this.live.size) return;
      for (const track of this.live) {
        if (track.readyState === 'ended') this.live.delete(track);
      }
      if (!this.live.size) this.onFinished();
    }
  }

  // --- Screen sharing -----------------------------------------------------

  // A huddle can use more than one window, so windows tell each other when they
  // are sharing.
  const windowId = crypto.randomUUID();
  const sharingElsewhere = new Set();
  let sharesHere = 0;

  let channel = null;
  try {
    channel = new BroadcastChannel('camera-swap');
  } catch {
    // Not available in some sandboxed frames.
  }

  const isSharing = () => sharesHere > 0 || sharingElsewhere.size > 0;
  const announce = (sharing) => channel?.postMessage({ windowId, sharing });

  channel?.addEventListener('message', ({ data }) => {
    if (data.hello) {
      if (sharesHere > 0) announce(true);
      return;
    }
    if (data.sharing) sharingElsewhere.add(data.windowId);
    else sharingElsewhere.delete(data.windowId);
    refreshFeeds();
  });
  channel?.postMessage({ hello: true });
  window.addEventListener('pagehide', () => announce(false));

  function changeShares(by) {
    sharesHere += by;
    announce(sharesHere > 0);
    refreshFeeds();
  }

  // --- Feeds --------------------------------------------------------------

  const feeds = new Set();

  function refreshFeeds() {
    for (const feed of feeds) {
      feed.failed.clear();
      feed.settle();
    }
  }

  class Feed {
    constructor(track) {
      const { deviceId, groupId, width, height, frameRate } = native.getSettings.call(track);
      // What the page asked for. The page keeps seeing this camera's identity.
      this.original = {
        deviceId,
        groupId,
        label: native.label.call(track),
        capabilities: native.getCapabilities.call(track),
      };
      this.constraints = native.getConstraints.call(track);
      this.size = { width, height, frameRate };
      this.failed = new Set();
      this.closed = false;
      this.started = false;

      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      this.generator = new MediaStreamTrackGenerator({ kind: 'video' });
      this.writer = this.generator.writable.getWriter();
      this.group = new TrackGroup(() => this.close(), this);
      this.use({ track, reader, deviceId });
      feeds.add(this);
    }

    // Nothing is shown before this, so the page never sees a camera that settle()
    // is about to replace.
    start() {
      this.started = true;
      this.pump(this.source);
    }

    handOut() {
      const track = native.clone.call(this.generator);
      this.group.add(track);
      return track;
    }

    // Makes `source` the camera behind the feed.
    use(source) {
      const previous = this.source;
      this.source = source;
      if (previous) this.release(previous);
      source.track.addEventListener('ended', () => {
        if (this.source !== source || this.closed) return;
        this.failed.add(source.deviceId);
        this.settle();
      });
      if (this.started) this.pump(source);
    }

    release(source) {
      native.stop.call(source.track);
      source.reader.cancel().catch(() => {});
    }

    async pump(source) {
      try {
        for (;;) {
          const { value: frame, done } = await source.reader.read();
          if (done) return;
          if (this.source !== source || this.closed) {
            frame.close();
            return;
          }
          // Each camera has its own clock. Restamp so time never goes back.
          const stamped = new VideoFrame(frame, {
            timestamp: Math.round(performance.now() * 1000),
          });
          frame.close();
          await this.writer.write(stamped);
        }
      } catch (error) {
        if (!this.closed && this.source === source) warn('camera feed stopped', error);
      }
    }

    async wantedDevice() {
      const cameras = await listCameras();
      const named = (name) => cameras.find((camera) => camera.name === name)?.deviceId;
      const choices = [];
      if (settings.enabled) {
        if (isSharing()) choices.push(named(settings.sharingCamera));
        choices.push(named(settings.normalCamera));
      }
      if (cameras.some((camera) => camera.deviceId === this.original.deviceId)) {
        choices.push(this.original.deviceId);
      }
      return choices.find((id) => id && !this.failed.has(id));
    }

    // Switches cameras until the feed shows the one it should. Calls that arrive
    // during a switch share the same run, which re-checks after each step.
    settle() {
      this.recheck = true;
      this.settling ??= this.runSettle().finally(() => {
        this.settling = null;
        if (this.recheck && !this.closed) this.settle();
      });
      return this.settling;
    }

    async runSettle() {
      while (this.recheck && !this.closed) {
        this.recheck = false;
        const live = this.source.track.readyState === 'live';
        let deviceId;
        try {
          deviceId = await this.wantedDevice();
        } catch (error) {
          warn('could not list cameras', error);
        }
        if (!deviceId) {
          if (!live) this.fail();
          return;
        }
        if (live && deviceId === this.source.deviceId) continue;

        this.recheck = true;
        try {
          const source = await this.open(deviceId);
          if (this.closed) this.release(source);
          else this.use(source);
        } catch (error) {
          warn('could not open camera', error);
          this.failed.add(deviceId);
        }
      }
    }

    // Resolves once the camera is delivering pictures, so there is no gap.
    async open(deviceId) {
      const video = { deviceId: { exact: deviceId } };
      for (const [key, value] of Object.entries(this.size)) {
        if (value) video[key] = { ideal: value };
      }
      const stream = await native.getUserMedia.call(navigator.mediaDevices, { video });
      const [track] = stream.getVideoTracks();
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      const source = { track, reader, deviceId };
      // Stopping the track makes a pending read finish, which ends the loop.
      const timer = setTimeout(() => native.stop.call(track), OPEN_TIMEOUT_MS);
      try {
        let firstFrameAt = null;
        for (;;) {
          const { value: frame, done } = await reader.read();
          if (done) throw new Error('The camera sent no pictures');
          frame.close();
          firstFrameAt ??= performance.now();
          if (performance.now() - firstFrameAt >= WARM_UP_MS) return source;
        }
      } catch (error) {
        this.release(source);
        throw error;
      } finally {
        clearTimeout(timer);
      }
    }

    async applyConstraints(constraints) {
      const { track } = this.source;
      // The page means its own camera, which may not be the one in use.
      const { deviceId, groupId, ...rest } = constraints ?? {};
      await native.applyConstraints.call(track, rest);
      this.constraints = constraints ?? {};
      const { width, height, frameRate } = native.getSettings.call(track);
      this.size = { width, height, frameRate };
    }

    getSettings() {
      const { deviceId, groupId } = this.original;
      return { ...native.getSettings.call(this.source.track), deviceId, groupId };
    }

    // No camera is left. Ends the page's tracks as an unplugged camera would.
    fail() {
      const tracks = [...this.group.live];
      this.close();
      for (const track of tracks) {
        if (track.readyState === 'ended') continue;
        native.stop.call(track);
        track.dispatchEvent(new Event('ended'));
      }
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      feeds.delete(this);
      this.release(this.source);
      this.writer.close().catch(() => {});
      native.stop.call(this.generator);
    }
  }

  navigator.mediaDevices.addEventListener('devicechange', () => {
    reportCameras().catch(() => {});
    refreshFeeds();
  });

  // --- Page-facing replacements -------------------------------------------

  const replacements = {
    async getUserMedia(constraints) {
      const stream = await native.getUserMedia.call(this, constraints);
      const [track] = stream.getVideoTracks();
      // Old-style screen capture also comes through here. Leave it alone.
      if (!track || constraints.video?.mandatory?.chromeMediaSource) return stream;

      reportCameras().catch(() => {});
      await Promise.race([settingsLoaded, delay(1000)]);
      if (!settings.enabled) return stream;

      try {
        const feed = new Feed(track);
        const handedOut = feed.handOut();
        // Already sharing, or a different normal camera: switch before showing
        // anything.
        await Promise.race([feed.settle(), delay(FIRST_SETTLE_MS)]);
        feed.start();
        stream.removeTrack(track);
        stream.addTrack(handedOut);
      } catch (error) {
        warn('using the camera directly', error);
      }
      return stream;
    },

    async getDisplayMedia(...args) {
      const stream = await native.getDisplayMedia.apply(this, args);
      const [track] = stream.getVideoTracks();
      if (track) {
        new TrackGroup(() => changeShares(-1)).add(track);
        changeShares(1);
      }
      return stream;
    },
  };

  const trackReplacements = {
    stop() {
      native.stop.call(this);
      groups.get(this)?.check();
    },
    clone() {
      const copy = native.clone.call(this);
      if (copy.readyState === 'live') groups.get(this)?.add(copy);
      return copy;
    },
    getSettings() {
      return groups.get(this)?.feed?.getSettings() ?? native.getSettings.call(this);
    },
    getCapabilities() {
      return groups.get(this)?.feed?.original.capabilities ?? native.getCapabilities.call(this);
    },
    getConstraints() {
      return groups.get(this)?.feed?.constraints ?? native.getConstraints.call(this);
    },
    async applyConstraints(constraints) {
      const feed = groups.get(this)?.feed;
      if (feed) return feed.applyConstraints(constraints);
      return native.applyConstraints.call(this, constraints);
    },
  };

  const streamReplacements = {
    clone() {
      const tracks = this.getTracks();
      if (!tracks.some((track) => groups.has(track))) return native.cloneStream.call(this);
      return new MediaStream(tracks.map((track) => track.clone()));
    },
  };

  const replace = (proto, functions) => {
    for (const [name, value] of Object.entries(functions)) {
      Object.defineProperty(proto, name, {
        value,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
  };
  replace(devicesProto, replacements);
  replace(trackProto, trackReplacements);
  replace(streamProto, streamReplacements);
  Object.defineProperty(trackProto, 'label', {
    get() {
      return groups.get(this)?.feed?.original.label ?? native.label.call(this);
    },
    configurable: true,
    enumerable: true,
  });
})();
