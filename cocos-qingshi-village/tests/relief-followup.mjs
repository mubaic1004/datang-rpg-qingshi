import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9280);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4222/';
const outputDir = process.argv[4] ?? 'temp';
const route = process.argv[5] === 'official' ? 'official' : 'investigate';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const url = `${baseUrl}?qa=luoyang-city&reliefTest=${route}`;
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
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
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const skipCinematic = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await delay(180);
  }
};
const interact = async (id) => {
  await waitFor(`document.querySelector('[data-hotspot="${id}"]') !== null`, `hotspot ${id}`);
  await click(`[data-hotspot="${id}"]`);
  await delay(180);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 'Luoyang map');

await interact('south-market');
await skipCinematic();
await interact('wine-shop');
await skipCinematic();
await interact('wine-shop');
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 'relief follow-up cinematic');
const opening = await evaluate(`({ title: document.getElementById('cinematic-title')?.textContent ?? '', shopHidden: document.getElementById('shop-panel')?.hidden !== false })`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/relief-followup-${route}.png`, Buffer.from(capture.data, 'base64'));
await skipCinematic();

await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).mapActions?.includes('side:relief-followup')`, 'saved follow-up');
const chapter = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'))`);
const profile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1'))`);
const item = route === 'official' ? 'relief-filing-receipt' : 'heyin-transfer-copy';
const milestone = `relief-followup-${route}`;
const failures = [];
if (!opening.shopHidden) failures.push('shop opened over route cinematic');
if (route === 'official' && opening.title !== '木牌没有沉下去') failures.push(`wrong official opening: ${opening.title}`);
if (route === 'investigate' && opening.title !== '同一个仓号') failures.push(`wrong investigate opening: ${opening.title}`);
if (!chapter.mapActions?.includes('side:relief-followup')) failures.push('chapter action missing');
if (!profile.milestones?.includes(milestone)) failures.push('route milestone missing');
if ((profile.inventory?.[item] ?? 0) < 1) failures.push('route evidence item missing');

await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'quests' } })); true`);
await waitFor(`[...document.querySelectorAll('.side-quests article.done strong')].some((node) => node.textContent === '木牌的回声')`, 'completed quest log');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = { passed: failures.length === 0, route, opening, item, milestone, runtimeErrors, failures };
await writeFile(`${outputDir}/relief-followup-${route}.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
