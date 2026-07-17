import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9276);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4218/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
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
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const screenshot = async (name) => {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(capture.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

const reports = [];
for (const qa of ['camp', 'forest', 'luoyang-city', 'prison']) {
  await evaluate(`location.href = ${JSON.stringify(`${baseUrl}?qa=${qa}`)}`);
  await waitFor(`document.getElementById('story-map')?.hidden === false`, `${qa} story map`);
  await waitFor(`document.querySelectorAll('.story-hotspot').length >= 4`, `${qa} hotspots`);
  await delay(700);
  const state = await evaluate(`(() => {
    const nodes = [...document.querySelectorAll('.story-hotspot')];
    const images = [...document.querySelectorAll('.story-hotspot .hotspot-figure img')];
    return {
      map: document.getElementById('story-map')?.dataset.map ?? '',
      hotspotCount: nodes.length,
      visualizedCount: nodes.filter((node) => node.querySelector('.hotspot-figure,.hotspot-prop')).length,
      kinds: [...new Set(nodes.map((node) => node.dataset.visual))],
      figureCount: images.length,
      brokenImages: images.filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.getAttribute('src')),
      playerFacingLeft: document.getElementById('story-map-player')?.classList.contains('facing-left') ?? false,
      background: getComputedStyle(document.querySelector('.story-back')).backgroundImage,
      campPanelBackground: getComputedStyle(document.getElementById('camp-panel')).backgroundImage,
      stealthPanelBackground: getComputedStyle(document.getElementById('stealth-panel')).backgroundImage,
    };
  })()`);
  reports.push({ qa, ...state });
  await screenshot(`story-map-${qa}.png`);
}

const battleReports = [];
for (const scenario of ['story', 'patrol', 'ambush', 'bounty']) {
  await evaluate(`location.href = ${JSON.stringify(`${baseUrl}?battleTest=${scenario}`)}`);
  await waitFor(`document.getElementById('battle-screen')?.hidden === false`, `${scenario} battle`);
  await delay(500);
  await evaluate(`document.querySelector('#battle-tutorial button')?.click(); true`);
  await delay(250);
  const state = await evaluate(`(() => {
    const screen = document.getElementById('battle-screen');
    return { scenario: screen?.dataset.scenario ?? '', background: getComputedStyle(screen).backgroundImage };
  })()`);
  battleReports.push(state);
  await screenshot(`battle-location-${scenario}.png`);
}

const failures = [];
const expectedMapBackgrounds = {
  camp: 'escort-camp-night-v1.png',
  forest: 'forest-ambush-night-v1.png',
  'luoyang-city': 'luoyang-market-v1.png',
  prison: 'luoyang-prison-yard-night-v1.png',
};
for (const report of reports) {
  if (report.map !== report.qa) failures.push(`${report.qa}: wrong active map ${report.map}`);
  if (report.visualizedCount !== report.hotspotCount) failures.push(`${report.qa}: ${report.visualizedCount}/${report.hotspotCount} hotspots visualized`);
  if (report.kinds.length < 3) failures.push(`${report.qa}: insufficient visual variety (${report.kinds.join(', ')})`);
  if (report.brokenImages.length) failures.push(`${report.qa}: broken portrait ${report.brokenImages.join(', ')}`);
  if (report.playerFacingLeft) failures.push(`${report.qa}: player should initially face right`);
  if (!report.background.includes(expectedMapBackgrounds[report.qa])) failures.push(`${report.qa}: wrong location background ${report.background}`);
  if (report.qa === 'camp' && !report.campPanelBackground.includes('escort-camp-night-v1.png')) failures.push(`camp: wrong chore background ${report.campPanelBackground}`);
  if (report.qa === 'forest' && !report.stealthPanelBackground.includes('forest-ambush-night-v1.png')) failures.push(`forest: wrong stealth background ${report.stealthPanelBackground}`);
}
for (const report of battleReports) {
  const expected = report.scenario === 'patrol' || report.scenario === 'ambush' ? 'forest-ambush-night-v1.png' : report.scenario === 'bounty' ? 'luoshui-wharf-v1.png' : 'zezhou-mountain-road-v1.png';
  if (!report.background.includes(expected)) failures.push(`${report.scenario}: wrong battle background ${report.background}`);
}
if (!reports.some((report) => report.figureCount > 0)) failures.push('no character figures rendered');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = {
  reports,
  battleReports,
  runtimeErrors,
  screenshots: [
    ...reports.map(({ qa }) => `${outputDir}/story-map-${qa}.png`),
    ...battleReports.map(({ scenario }) => `${outputDir}/battle-location-${scenario}.png`),
  ],
};
await writeFile(`${outputDir}/story-map-visuals.json`, `${JSON.stringify(report, null, 2)}\n`);
socket.close();
if (failures.length) throw new Error(failures.join('\n'));
console.log(JSON.stringify(report, null, 2));
