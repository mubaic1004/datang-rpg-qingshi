import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9259);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4205/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}

const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=finisher`)}`, { method: 'PUT' });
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
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const snapshot = () => evaluate(`(() => ({
  title: document.getElementById('cinematic-title')?.textContent ?? '',
  autoActive: document.getElementById('cinematic-auto')?.dataset.active ?? '',
  autoPaused: document.getElementById('cinematic-auto')?.dataset.paused ?? '',
  autoText: document.getElementById('cinematic-auto')?.textContent ?? '',
  logHidden: document.getElementById('cinematic-log-panel')?.hidden ?? true,
  logCount: document.querySelectorAll('#cinematic-log-list li').length,
  qteState: document.getElementById('cinematic-qte')?.dataset.state ?? '',
  phase: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase ?? '',
}))()`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('cinematic-title')?.textContent === '刀势已穷'`, 'first cinematic beat');
if (!(await evaluate(`document.getElementById('cinematic-auto')?.dataset.active === 'true'`))) await click('#cinematic-auto');
await waitFor(`document.getElementById('cinematic-auto')?.dataset.active === 'true'`, 'auto play enabled');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '花丫被擒'`, 'auto play second beat', 10000);

await click('#cinematic-log');
await waitFor(`document.getElementById('cinematic-log-panel')?.hidden === false`, 'story log open');
const logOpen = await snapshot();
if (logOpen.logCount < 2) throw new Error(`Story log missing entries: ${JSON.stringify(logOpen)}`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/cinematic-story-log.png`, Buffer.from(capture.data, 'base64'));
await delay(4300);
const logPaused = await snapshot();
if (logPaused.title !== '花丫被擒') throw new Error(`Auto play advanced behind story log: ${JSON.stringify(logPaused)}`);

await click('#cinematic-log-close');
await waitFor(`document.getElementById('cinematic-log-panel')?.hidden === true`, 'story log close');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'active'`, 'auto play reaches QTE', 10000);
const qtePaused = await snapshot();
if (qtePaused.autoPaused !== 'true' || !qtePaused.autoText.includes('等待出掌')) throw new Error(`Auto mode did not pause for QTE: ${JSON.stringify(qtePaused)}`);

await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'failed'`, 'QTE timeout while auto waits', 5000);
const qteFailed = await snapshot();
if (qteFailed.title !== '大悲无相' || qteFailed.phase !== 'finisher') throw new Error(`Auto mode completed QTE unexpectedly: ${JSON.stringify(qteFailed)}`);
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'active'`, 'QTE retry');
await delay(1120);
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'success'`, 'QTE manual success');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '全场俱寂'`, 'auto resumes after QTE');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'luoyang'`, 'auto completes remaining cinematic', 28000);
const completed = await snapshot();
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { logOpen, logPaused, qtePaused, qteFailed, completed, runtimeErrors, screenshot: `${outputDir}/cinematic-story-log.png` };
await writeFile(`${outputDir}/cinematic-controls.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
