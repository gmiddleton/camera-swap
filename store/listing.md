# Chrome Web Store listing

Copy each answer into the matching field in the developer dashboard. `npm run build` makes the files in `dist/`, including the `camera-swap.zip` to upload.

## Store listing

**Description**

Use one camera for talking and another for presenting. camera-swap changes to your other camera when you share your screen in Google Meet or a Slack huddle, then changes back when you stop.

How to set it up:
1. Open a meeting in Chrome and turn your camera on.
2. Click the camera-swap icon and pick a camera under "While sharing".
3. Share your screen as usual.

Good to know:
• You need at least two cameras connected.
• It works for meetings opened in Chrome, not in the Slack desktop app.
• Reload any meeting tabs that were open when you installed it.
• Your current camera stays on until the other one is ready, so there is no black gap.
• If your sharing camera is unplugged, it goes back to your normal one.

Private by design: your video is never recorded or sent to the developer. Your settings stay in Chrome on your computer. There are no accounts, ads or tracking.

camera-swap is free and open source: https://github.com/gmiddleton/camera-swap

It is an independent project and is not affiliated with or endorsed by Google or Slack.

**Category:** Tools

**Language:** English (United Kingdom)

**Store icon:** `extension/icons/128.png`

**Screenshot:** `dist/screenshot.png` (1280×800)

**Small promo tile:** `dist/promo.png` (440×280)

## Privacy

**Single purpose**

Switches the user's camera to another one while they share their screen in Google Meet or a Slack huddle, and switches it back when they stop.

**Why it needs `storage`**

Saves the user's camera choices, whether switching is on, and the names of their cameras, so that the popup can list them. This stays on the user's computer.

**Why it needs access to meet.google.com and app.slack.com**

The extension has to run in the meeting page to supply the chosen camera and to notice when screen sharing starts and stops. It runs on these two sites only, because they are the meeting services it supports.

**Remote code:** No, I am not using remote code.

**Data usage:** Tick **Website content** only, because the extension handles camera video. Google asks for this [even when data stays on the user's computer](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq). Nothing is sent to the developer, and the video goes only to the meeting page that asked for it. Then tick the three statements below it.

**Privacy policy URL:** https://gmiddleton.github.io/camera-swap/

## Notes for the reviewer

To test, connect two cameras. Open a Google Meet call and turn the camera on. Click the extension icon and pick the second camera under "While sharing". Share a tab: the video changes to the second camera. Stop sharing: it changes back.
