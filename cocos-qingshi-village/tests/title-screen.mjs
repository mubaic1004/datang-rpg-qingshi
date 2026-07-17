import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9271);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4217/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(baseUrl)}`, { method: 'PUT' });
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
const waitFor = async (expression, label, timeout = 25000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const screenshot = async (name) => {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(capture.data, 'base64'));
};
const navigate = async (url) => {
  await send('Page.navigate', { url });
  await waitFor(`location.protocol === 'http:' && document.readyState === 'complete'`, `navigate ${url}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('title-screen')?.hidden === false && document.getElementById('title-new-game') !== null`, 'fresh title screen');
await evaluate(`(() => {
  localStorage.removeItem('datang-rpg-chapter-one-v1');
  localStorage.removeItem('datang-rpg-profile-v1');
  localStorage.removeItem('datang-rpg-qingshi-pickups-v1');
  localStorage.removeItem('datang-rpg-save-slots-v1');
  localStorage.setItem('datang-rpg-cinematic-auto-v1', '1');
  location.reload();
  return true;
})()`);
await waitFor(`document.getElementById('title-screen')?.hidden === false && document.getElementById('cinematic-title')?.textContent === '天下未乱' && document.querySelectorAll('.title-slot').length === 3`, 'clean title over intro');
const fresh = await evaluate(`({ continueDisabled: document.getElementById('title-continue')?.disabled, emptySlots: document.querySelectorAll('.title-slot:disabled').length, title: document.querySelector('.title-screen h1')?.textContent })`);
if (!fresh.continueDisabled || fresh.emptySlots !== 3 || fresh.title !== '大唐异闻录') throw new Error(`Fresh title state incorrect: ${JSON.stringify(fresh)}`);
await screenshot('title-screen-fresh.png');
console.log('[title-screen] fresh title verified');
await delay(5800);
const pausedTitle = await evaluate(`document.getElementById('cinematic-title')?.textContent`);
if (pausedTitle !== '天下未乱') throw new Error(`Cinematic auto-play advanced behind title: ${pausedTitle}`);

await click('#title-new-game');
await waitFor(`document.getElementById('title-screen')?.hidden === true && document.getElementById('chapter-cinematic')?.hidden === false`, 'new journey starts');
await click('#cinematic-skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'village'`, 'village phase');
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'save' } })); true`);
await waitFor(`document.getElementById('rpg-menu')?.hidden === false`, 'save menu');
await click('[data-save-slot="0"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]')[0] !== null`, 'manual slot written');
console.log('[title-screen] manual slot written');

await navigate(baseUrl);
await waitFor(`document.getElementById('title-screen')?.hidden === false && document.getElementById('title-continue')?.disabled === false && document.querySelectorAll('.title-slot').length === 3 && document.querySelectorAll('[data-title-slot]').length === 1 && document.getElementById('title-continue-copy')?.textContent?.includes('青石村')`, 'progress title screen');
const progress = await evaluate(`({ copy: document.getElementById('title-continue-copy')?.textContent, activeSlots: document.querySelectorAll('[data-title-slot]').length, battleHidden: document.getElementById('battle-screen')?.hidden })`);
if (progress.activeSlots !== 1 || !progress.copy?.includes('青石村')) throw new Error(`Progress summary incorrect: ${JSON.stringify(progress)}`);
await screenshot('title-screen-progress.png');
console.log('[title-screen] progress title verified');
await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true })); true`);
await delay(300);
if (!(await evaluate(`document.getElementById('battle-screen')?.hidden === true`))) throw new Error('Battle opened behind title screen.');
await click('#title-continue');
await waitFor(`document.getElementById('title-screen')?.hidden === true`, 'continue current game');
console.log('[title-screen] continue verified');

await navigate(baseUrl);
await waitFor(`document.getElementById('title-screen')?.hidden === false && document.querySelector('[data-title-slot="0"]') !== null`, 'manual slot on title');
console.log('[title-screen] manual slot visible on title');
await click('[data-title-slot="0"]');
await waitFor(`document.getElementById('title-screen')?.hidden === true && JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'village'`, 'manual slot restored');
console.log('[title-screen] manual slot restored');

await navigate(baseUrl);
await waitFor(`document.getElementById('title-screen')?.hidden === false && document.querySelectorAll('.title-slot').length === 3 && document.getElementById('title-continue')?.disabled === false`, 'title before reset');
await evaluate(`window.confirm = () => true; true`);
await click('#title-new-game');
await waitFor(`document.getElementById('title-screen')?.hidden === true && JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || 'null')?.phase === 'intro' && JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || 'null')?.level === 1 && Boolean(JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]')[0]) && !location.search.includes('newGame')`, 'confirmed new game reload');
console.log('[title-screen] new-game reset verified');
const reset = await evaluate(`(() => {
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1'));
  const slots = JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]');
  return { level: profile.level, money: profile.money, manualSlotKept: Boolean(slots[0]), query: location.search };
})()`);
if (reset.level !== 1 || reset.money !== 12 || !reset.manualSlotKept || reset.query.includes('newGame')) throw new Error(`New-game reset boundary incorrect: ${JSON.stringify(reset)}`);
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { fresh, pausedTitle, progress, reset, runtimeErrors, screenshots: [`${outputDir}/title-screen-fresh.png`, `${outputDir}/title-screen-progress.png`] };
await writeFile(`${outputDir}/title-screen.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
