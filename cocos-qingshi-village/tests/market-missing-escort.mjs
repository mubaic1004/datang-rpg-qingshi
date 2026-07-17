import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9268);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4214/';
const outputDir = process.argv[4] ?? 'temp';
const route = process.argv[5] === 'report' ? 'report' : 'rescue';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=luoyang-city`)}`, { method: 'PUT' });
if (!response.ok) throw new Error(`Could not create browser target: ${response.status}`);
const target = await response.json();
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
    if (message.error) callback.reject(new Error(message.error.message)); else callback.resolve(message.result);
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
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const skipCinematic = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await delay(150);
  }
};
const interact = async (id) => {
  await waitFor(`document.querySelector('[data-hotspot="${id}"]') !== null`, `hotspot ${id}`);
  await click(`[data-hotspot="${id}"]`);
  await delay(180);
  await skipCinematic();
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 'Luoyang map');
const mapCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/market-map-${route}.png`, Buffer.from(mapCapture.data, 'base64'));

await interact('south-market');
await interact('escort-bureau');
await click('[data-hotspot="gambling-den"]');
await waitFor(`document.getElementById('market-gambling-panel')?.hidden === false`, 'gambling game');
await evaluate(`Math.random = () => 0; true`);
for (let round = 0; round < 3; round += 1) {
  await click('[data-market-bet="even"]');
  await delay(80);
}
await waitFor(`document.getElementById('market-gambling-action')?.dataset.marketAction === 'claim'`, 'gambling victory');
const gamblingCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/market-gambling-${route}.png`, Buffer.from(gamblingCapture.data, 'base64'));
await click('#market-gambling-action');
await delay(180);
await skipCinematic();

await interact('smithy');
await click('[data-hotspot="black-market"]');
await waitFor(`document.getElementById('story-choice-panel')?.hidden === false && document.querySelector('[data-story-choice="market-rescue"]') !== null`, 'black market choice');
const choiceCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/market-black-choice-${route}.png`, Buffer.from(choiceCapture.data, 'base64'));
await click(`[data-story-choice="market-${route}"]`);
await delay(180);
await skipCinematic();

const profile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1'))`);
const chapter = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'))`);
const requiredActions = ['luoyang-city:escort-bureau', 'luoyang-city:gambling-den', 'luoyang-city:smithy', 'luoyang-city:black-market', 'side:missing-escort', `choice:market-${route}`];
if (!requiredActions.every((key) => chapter.mapActions?.includes(key))) throw new Error(`Market quest actions incomplete: ${JSON.stringify(chapter.mapActions)}`);
const requiredMilestones = ['market-missing-escort', 'market-gambling-witness', 'market-rivet-evidence', 'market-missing-escort-resolved', `choice-market-${route}`];
if (!requiredMilestones.every((key) => profile.milestones?.includes(key))) throw new Error(`Market quest milestones incomplete: ${JSON.stringify(profile.milestones)}`);
if (!profile.inventory?.['broken-wagon-rivet'] || !profile.inventory?.['gambling-witness-note'] || !profile.inventory?.['medicine-crate-seal']) throw new Error(`Market quest evidence incomplete: ${JSON.stringify(profile.inventory)}`);
if (route === 'rescue' && (profile.inventory?.['field-salve'] ?? 0) < 2) throw new Error(`Rescue medicine reward missing: ${JSON.stringify(profile.inventory)}`);
if (route === 'report' && ((profile.bonds?.['zhao-zhen'] ?? 0) < 2 || profile.money < 58)) throw new Error(`Report route rewards missing: ${JSON.stringify({ money: profile.money, bonds: profile.bonds })}`);

await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'quests' } })); true`);
await waitFor(`[...document.querySelectorAll('.side-quests article.done strong')].some((node) => node.textContent === '南市失镖')`, 'completed market quest log');
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { route: chapter.choices['market-missing-escort'], actions: requiredActions, milestones: requiredMilestones, fieldSalve: profile.inventory['field-salve'] ?? 0, money: profile.money, zhaoBond: profile.bonds?.['zhao-zhen'] ?? 0, questCompleted: true, runtimeErrors, screenshots: [`${outputDir}/market-map-${route}.png`, `${outputDir}/market-gambling-${route}.png`, `${outputDir}/market-black-choice-${route}.png`] };
await writeFile(`${outputDir}/market-missing-escort-${route}.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
