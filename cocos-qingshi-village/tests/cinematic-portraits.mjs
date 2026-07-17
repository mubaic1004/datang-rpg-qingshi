import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9268);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4214/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=arrival`)}`, { method: 'PUT' });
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
const portraitState = () => evaluate(`(() => {
  const root = document.getElementById('cinematic-portrait');
  return { hidden: root?.hidden ?? true, speaker: root?.querySelector('span')?.textContent ?? '', image: root ? getComputedStyle(root.querySelector('i')).backgroundImage : '', kind: root?.dataset.kind ?? '' };
})()`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('cinematic-title')?.textContent === '城门如山'`, 'arrival cinematic');
const narrator = await portraitState();
if (!narrator.hidden) throw new Error(`Narrator step should not force a portrait: ${JSON.stringify(narrator)}`);

await click('#cinematic-next');
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-portrait')?.hidden === false && document.querySelector('#cinematic-portrait span')?.textContent === '牛婉娘'`, 'Niu Wanniang portrait');
await delay(300);
const wanniang = await portraitState();
if (!wanniang.image.includes('niu-wanniang-v1.jpg') || wanniang.kind !== 'npc') throw new Error(`Wrong Wanniang portrait: ${JSON.stringify(wanniang)}`);
const wanniangCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/cinematic-portrait-wanniang.png`, Buffer.from(wanniangCapture.data, 'base64'));

await click('#cinematic-next');
await waitFor(`document.querySelector('#cinematic-portrait span')?.textContent === '周青'`, 'Zhou Qing portrait');
const zhouQing = await portraitState();
if (!zhouQing.image.includes('zhou-qing-v1.jpg')) throw new Error(`Wrong Zhou Qing portrait: ${JSON.stringify(zhouQing)}`);
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { narrator, wanniang, zhouQing, runtimeErrors, screenshot: `${outputDir}/cinematic-portrait-wanniang.png` };
await writeFile(`${outputDir}/cinematic-portraits.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
