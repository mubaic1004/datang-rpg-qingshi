import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9282);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4228/';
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
const press = (key) => evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true })); true`);
const screenshot = async (name) => {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(capture.data, 'base64'));
};
const navigate = async (url) => {
  await send('Page.navigate', { url });
  await waitFor(`location.href.startsWith(${JSON.stringify(url.split('?')[0])}) && document.readyState === 'complete'`, `navigate ${url}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.querySelectorAll('.title-slot').length === 3`, 'initial title ready');
await evaluate(`(() => {
  localStorage.removeItem('datang-rpg-audio-level');
  localStorage.removeItem('datang-rpg-audio-muted');
  localStorage.removeItem('datang-rpg-cinematic-auto-v1');
  localStorage.removeItem('datang-rpg-battle-speed-v1');
  location.reload();
  return true;
})()`);
await waitFor(`document.querySelectorAll('.title-slot').length === 3 && document.getElementById('title-settings') !== null`, 'clean title ready');
await click('#title-settings');
await waitFor(`document.getElementById('system-menu')?.hidden === false && document.getElementById('system-menu')?.dataset.origin === 'title'`, 'title settings open');
const initial = await evaluate(`({
  audio: document.querySelector('#system-audio strong')?.textContent,
  auto: document.querySelector('#system-auto strong')?.textContent,
  speed: document.querySelector('#system-battle-speed strong')?.textContent,
  returnDisplay: getComputedStyle(document.getElementById('system-return-title')).display,
  cinematicTitle: document.getElementById('cinematic-title')?.textContent,
})`);
if (initial.audio !== '标准' || initial.auto !== '关闭' || initial.speed !== '×1' || initial.returnDisplay !== 'none') throw new Error(`Initial settings incorrect: ${JSON.stringify(initial)}`);
await click('#system-audio');
await click('#system-auto');
await click('#system-battle-speed');
await waitFor(`localStorage.getItem('datang-rpg-audio-level') === 'low' && localStorage.getItem('datang-rpg-cinematic-auto-v1') === '1' && localStorage.getItem('datang-rpg-battle-speed-v1') === '1.5'`, 'settings persisted');
await screenshot('system-menu-title.png');
await delay(5800);
const pausedTitle = await evaluate(`document.getElementById('cinematic-title')?.textContent`);
if (pausedTitle !== initial.cinematicTitle) throw new Error(`Cinematic advanced behind system menu: ${initial.cinematicTitle} -> ${pausedTitle}`);
await press('Escape');
await waitFor(`document.getElementById('system-menu')?.hidden === true`, 'title settings closed');

await navigate(`${baseUrl}?battleTest=story`);
await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 'battle started');
if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) await click('#cinematic-skip');
await click('#battle-tutorial button');
await waitFor(`parseFloat(document.getElementById('hero-atb-bar')?.style.width || '0') > 64`, 'battle gauge moving');
await press('p');
await waitFor(`document.getElementById('system-menu')?.hidden === false && document.getElementById('system-menu')?.dataset.origin === 'game'`, 'battle settings open');
const beforeGauge = await evaluate(`document.getElementById('hero-atb-bar')?.style.width`);
await delay(900);
const paused = await evaluate(`({
  before: ${JSON.stringify(beforeGauge)},
  after: document.getElementById('hero-atb-bar')?.style.width,
  speedButton: document.getElementById('battle-speed')?.textContent,
  settingSpeed: document.querySelector('#system-battle-speed strong')?.textContent,
  returnDisplay: getComputedStyle(document.getElementById('system-return-title')).display,
})`);
if (paused.before !== paused.after || paused.speedButton !== '速度 ×1.5' || paused.settingSpeed !== '×1.5' || paused.returnDisplay === 'none') throw new Error(`Battle pause/settings incorrect: ${JSON.stringify(paused)}`);
await screenshot('system-menu-battle.png');
await press('p');
await waitFor(`document.getElementById('system-menu')?.hidden === true`, 'battle settings closed');
await delay(500);
const resumedGauge = await evaluate(`document.getElementById('hero-atb-bar')?.style.width`);
if (resumedGauge === beforeGauge) throw new Error(`Battle gauge did not resume: ${beforeGauge}`);

await press('p');
await waitFor(`document.getElementById('system-menu')?.hidden === false`, 'settings reopened');
await evaluate(`window.confirm = () => true; true`);
await click('#system-return-title');
await waitFor(`location.search === '' && document.getElementById('title-screen')?.hidden === false && document.querySelectorAll('.title-slot').length === 3`, 'returned to title');
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = {
  initial,
  persisted: { audio: 'low', cinematicAuto: true, battleSpeed: 1.5 },
  pausedTitle,
  battlePause: paused,
  resumedGauge,
  returnedToTitle: true,
  runtimeErrors,
  screenshots: [`${outputDir}/system-menu-title.png`, `${outputDir}/system-menu-battle.png`],
};
await writeFile(`${outputDir}/system-menu.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
