const DEFAULTS = { enabled: true, normalCamera: '', sharingCamera: '', cameras: [] };
const byId = (id) => document.getElementById(id);

function fill(select, emptyText, cameras, chosen) {
  select.replaceChildren(new Option(emptyText, ''));
  for (const name of cameras) select.add(new Option(name, name));
  if (chosen && !cameras.includes(chosen)) {
    select.add(new Option(`${chosen} (not connected)`, chosen));
  }
  select.value = chosen;
}

async function render() {
  const saved = await chrome.storage.local.get(DEFAULTS);
  byId('enabled').checked = saved.enabled;
  fill(byId('sharingCamera'), "Don't switch", saved.cameras, saved.sharingCamera);
  fill(byId('normalCamera'), 'Camera chosen in the meeting', saved.cameras, saved.normalCamera);
  const hasCameras = saved.cameras.length > 0;
  byId('hint').hidden = hasCameras;
  byId('choose').hidden = !(hasCameras && saved.enabled && !saved.sharingCamera);
}

byId('enabled').addEventListener('change', (event) => {
  chrome.storage.local.set({ enabled: event.target.checked });
});
for (const id of ['sharingCamera', 'normalCamera']) {
  byId(id).addEventListener('change', (event) => {
    chrome.storage.local.set({ [id]: event.target.value });
  });
}
chrome.storage.onChanged.addListener(render);
render();
