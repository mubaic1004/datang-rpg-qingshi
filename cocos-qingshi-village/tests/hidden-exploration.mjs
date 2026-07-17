import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9286);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 60; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}

const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=camp`)}`, { method: 'PUT' });
if (!targetResponse.ok) throw new Error(`Could not create browser target: ${targetResponse.status}`);
const target = await targetResponse.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let callId = 0;
const pending = new Map();
const runtimeErrors = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const callback = pending.get(message.id);
    if (!callback) return;
    pending.delete(message.id);
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++callId;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
};
const waitFor = async (expression, label, timeout = 20000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(120);
  }
  const snapshot = await evaluate(`({ href: location.href, ready: document.readyState, map: document.getElementById('story-map')?.dataset.map, mapHidden: document.getElementById('story-map')?.hidden, titleHidden: document.getElementById('title-screen')?.hidden, body: document.body?.innerText?.slice(0, 180) })`);
  throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(snapshot)} errors=${runtimeErrors.join(' | ')}`);
};
const navigate = async (url, map) => {
  await send('Page.navigate', { url });
  await waitFor(`document.readyState === 'complete' && document.getElementById('story-map')?.dataset.map === '${map}' && document.getElementById('story-map')?.hidden === false`, `${map} map`);
};
const dismissCinematic = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await evaluate(`document.getElementById('cinematic-skip')?.click(); true`);
    await delay(180);
  }
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'camp'`, 'initial camp map');

const cases = [
  { map: 'camp', anchor: 'fire', hidden: 'worn-prayer-bead', item: 'worn-prayer-bead', milestone: 'hidden-worn-prayer-bead', completed: ['camp:fire'] },
  { map: 'forest', anchor: 'black-feather', hidden: 'grey-cloth-thread', item: 'grey-cloth-thread', milestone: 'hidden-grey-cloth-thread', completed: ['forest:bell-rope', 'forest:black-feather'] },
  { map: 'prison', anchor: 'cart-floor', hidden: 'cold-incense-ash', item: 'cold-incense-ash', milestone: 'hidden-cold-incense-ash', completed: ['prison:zhaozhen', 'prison:iron-lock', 'prison:cart-floor'] },
];
const reports = [];

for (const entry of cases) {
  await navigate(`${baseUrl}?qa=${entry.map}`, entry.map);
  await evaluate(`(() => {
    const key = 'datang-rpg-chapter-one-v1';
    const save = JSON.parse(localStorage.getItem(key));
    save.phase = '${entry.map}';
    save.mapActions = Array.from(new Set([...(save.mapActions ?? []), ...${JSON.stringify(entry.completed)}]));
    localStorage.setItem(key, JSON.stringify(save));
    return true;
  })()`);
  await navigate(`${baseUrl}?continue=1`, entry.map);

  const hiddenBefore = await evaluate(`document.querySelector('[data-hotspot="${entry.hidden}"]') !== null`);
  if (entry.map === 'camp') {
    await evaluate(`document.getElementById('story-map-scan')?.click(); true`);
    await delay(120);
    const miss = await evaluate(`({ log: document.getElementById('story-map-log')?.textContent ?? '', found: document.querySelector('[data-hotspot="${entry.hidden}"]') !== null })`);
    if (!miss.log.includes('细察') || miss.found) throw new Error(`scan miss feedback failed: ${JSON.stringify(miss)}`);
    await delay(720);
  }

  await evaluate(`document.querySelector('[data-hotspot="${entry.anchor}"]')?.click(); true`);
  await delay(180);
  await dismissCinematic();
  await evaluate(`document.getElementById('story-map-scan')?.click(); true`);
  await waitFor(`document.querySelector('[data-hotspot="${entry.hidden}"].done') !== null`, `${entry.hidden} revealed`);
  const revealed = await evaluate(`(() => {
    const save = JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'));
    const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1'));
    return {
      visible: document.querySelector('[data-hotspot="${entry.hidden}"].done') !== null,
      saved: save.mapActions.includes('${entry.map}:${entry.hidden}'),
      item: profile.inventory?.['${entry.item}'] ?? 0,
      milestone: profile.milestones?.includes('${entry.milestone}') ?? false,
      scanActive: document.getElementById('story-map-scan')?.classList.contains('active') ?? false,
    };
  })()`);
  await dismissCinematic();
  await navigate(`${baseUrl}?continue=1`, entry.map);
  const persisted = await evaluate(`document.querySelector('[data-hotspot="${entry.hidden}"].done') !== null`);
  reports.push({ map: entry.map, hiddenBefore, revealed, persisted });
}

const failures = [];
for (const report of reports) {
  if (report.hiddenBefore) failures.push(`${report.map}: hidden trace visible before scanning`);
  if (!report.revealed.visible || !report.revealed.saved || report.revealed.item < 1 || !report.revealed.milestone) failures.push(`${report.map}: reveal reward incomplete`);
  if (!report.revealed.scanActive) failures.push(`${report.map}: scan feedback animation did not activate`);
  if (!report.persisted) failures.push(`${report.map}: revealed trace did not survive reload`);
}
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = { passed: failures.length === 0, reports, runtimeErrors, failures };
await writeFile(`${outputDir}/hidden-exploration.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
