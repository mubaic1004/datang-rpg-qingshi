import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9264);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4210/';
const outputDir = process.argv[4] ?? 'temp';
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
  await delay(220);
  await skipCinematic();
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 'Luoyang map');
await evaluate(`(() => {
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1'));
  profile.inventory['wild-mugwort'] = 2;
  profile.milestones = Array.from(new Set([...(profile.milestones || []), 'camp-lost-pouch']));
  localStorage.setItem('datang-rpg-profile-v1', JSON.stringify(profile));
  return true;
})()`);

await interact('south-market');
await interact('wan-niang');
await interact('clinic');
let profile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1'))`);
if (!profile.milestones.includes('clinic-remedy-requested')) throw new Error('Clinic remedy quest did not start.');

await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'crafting' } })); true`);
await waitFor(`document.querySelector('[data-craft-recipe="field-salve"]') !== null`, 'field salve recipe');
await click('[data-craft-recipe="field-salve"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).inventory?.['field-salve'] === 1`, 'crafted field salve');
await click('#rpg-menu-close');
await click('[data-hotspot="clinic"]');
await waitFor(`document.getElementById('story-choice-panel')?.hidden === false`, 'clinic delivery choice');
const choiceCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/clinic-remedy-choice.png`, Buffer.from(choiceCapture.data, 'base64'));
await click('[data-story-choice="clinic-child"]');
await skipCinematic();

profile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1'))`);
const chapter = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'))`);
if (!profile.milestones.includes('clinic-remedy-resolved') || !profile.milestones.includes('clinic-remedy-child')) throw new Error(`Clinic route was not persisted: ${JSON.stringify(profile.milestones)}`);
if (profile.inventory['field-salve']) throw new Error('Delivered field salve was not consumed.');
if ((profile.inventory['healing-herb'] ?? 0) < 3) throw new Error(`Child-route medicine reward missing: ${JSON.stringify(profile.inventory)}`);
if (profile.crafting?.['field-salve'] !== 1 || chapter.choices?.['clinic-remedy'] !== 'child' || !chapter.mapActions?.includes('side:clinic-remedy')) throw new Error('Clinic quest state is incomplete.');

await click('[data-hotspot="clinic"]');
await waitFor(`document.getElementById('shop-panel')?.hidden === false`, 'clinic shop after quest');
await click('#shop-close');
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'quests' } })); true`);
await waitFor(`[...document.querySelectorAll('.side-quests article.done strong')].some((node) => node.textContent === '一包救命药')`, 'completed quest log');
await evaluate(`(() => { const heading = [...document.querySelectorAll('.side-quests article strong')].find((node) => node.textContent === '一包救命药'); heading?.closest('article')?.scrollIntoView({ block: 'center' }); return true; })()`);
await delay(250);
const questCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/clinic-remedy-quest.png`, Buffer.from(questCapture.data, 'base64'));
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { route: chapter.choices['clinic-remedy'], crafted: profile.crafting['field-salve'], healingHerb: profile.inventory['healing-herb'], shopReopened: true, questCompleted: true, runtimeErrors, screenshots: [`${outputDir}/clinic-remedy-choice.png`, `${outputDir}/clinic-remedy-quest.png`] };
await writeFile(`${outputDir}/clinic-remedy.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
