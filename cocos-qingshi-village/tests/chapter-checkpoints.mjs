import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9251);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? '.';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const version = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
    if (version.ok) break;
  } catch {}
  await delay(500);
}

const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=camp`)}`, { method: 'PUT' });
if (!targetResponse.ok) throw new Error(`Could not create CDP target: ${targetResponse.status}`);
const target = await targetResponse.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let callId = 0;
const pending = new Map();
let runtimeErrors = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const callback = pending.get(message.id);
    if (!callback) return;
    pending.delete(message.id);
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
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
const waitFor = async (expression, timeout = 24000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(350);
  }
  throw new Error(`Timed out waiting for ${expression}`);
};
const screenshot = async (name) => {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(result.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

const cases = [
  { phase: 'battle', kind: 'battle' },
  { phase: 'rescue', kind: 'cinematic', expectedTone: 'danger', expectedTitle: '马蹄声近' },
  { phase: 'camp', kind: 'map', expectedMap: 'camp' },
  // The dream sequence deliberately opens on the fevered camp in the night
  // before the second beat dissolves into the snow mountain.
  { phase: 'dream', kind: 'cinematic', expectedTone: 'night' },
  { phase: 'escort', kind: 'map', expectedMap: 'escort' },
  { phase: 'forest', kind: 'map', expectedMap: 'forest', forestAlert: true },
  { phase: 'patrol', kind: 'battle' },
  { phase: 'ambush', kind: 'battle' },
  { phase: 'arrival', kind: 'cinematic', expectedTone: 'city' },
  { phase: 'luoyang-city', kind: 'map', expectedMap: 'luoyang-city' },
  { phase: 'wharf', kind: 'map', expectedMap: 'wharf' },
  { phase: 'prison', kind: 'map', expectedMap: 'prison', prisonArt: true },
  { phase: 'complete', kind: 'complete' },
];

const results = [];
for (const entry of cases) {
  runtimeErrors = [];
  await send('Page.navigate', { url: `${baseUrl}?qa=${entry.phase}` });
  await waitFor(`document.readyState === 'complete' && document.getElementById('quest-title')?.textContent?.trim().length > 0`);
  await delay(900);

  if (entry.kind === 'map') {
    await waitFor(`document.getElementById('story-map')?.hidden === false && document.getElementById('story-map')?.dataset.map === '${entry.expectedMap}'`);
  } else if (entry.kind === 'cinematic') {
    await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('chapter-cinematic')?.dataset.tone === '${entry.expectedTone}'`);
    if (entry.expectedTitle) await waitFor(`document.getElementById('cinematic-title')?.textContent === '${entry.expectedTitle}'`);
  } else if (entry.kind === 'battle') {
    await waitFor(`document.getElementById('battle-screen')?.hidden === false`);
  } else if (entry.kind === 'complete') {
    await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`);
    await evaluate(`document.getElementById('cinematic-skip')?.click(); true`);
    await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`);
  }

  const state = await evaluate(`(() => {
    const map = document.getElementById('story-map');
    const prisonBackground = map ? getComputedStyle(map.querySelector('.story-back')).backgroundImage : '';
    return {
      phase: '${entry.phase}',
      quest: document.getElementById('quest-title')?.textContent?.trim() ?? '',
      mapVisible: map?.hidden === false,
      map: map?.dataset.map ?? '',
      progress: document.getElementById('story-map-progress')?.textContent?.trim() ?? '',
      cinematicVisible: document.getElementById('chapter-cinematic')?.hidden === false,
      tone: document.getElementById('chapter-cinematic')?.dataset.tone ?? '',
      battleVisible: document.getElementById('battle-screen')?.hidden === false,
      completeVisible: document.getElementById('chapter-complete-panel')?.hidden === false,
      forestAlertVisible: document.getElementById('forest-alert')?.hidden === false,
      prisonBackground,
    };
  })()`);

  const failures = [];
  if (entry.forestAlert && !state.forestAlertVisible) failures.push('forest alert HUD is hidden');
  if (entry.prisonArt && !state.prisonBackground.includes('luoyang-prison-yard-night-v1.png')) failures.push('dedicated prison art is not active');
  if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
  results.push({ ...state, passed: failures.length === 0, failures });
  console.log(`[checkpoint] ${entry.phase}: ${failures.length ? `FAIL - ${failures.join('; ')}` : 'PASS'}`);
  if (entry.phase === 'prison' || entry.phase === 'complete') await screenshot(`chapter-${entry.phase}.png`);
}

const report = { passed: results.every((entry) => entry.passed), results };
await writeFile(`${outputDir}/chapter-checkpoints.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
