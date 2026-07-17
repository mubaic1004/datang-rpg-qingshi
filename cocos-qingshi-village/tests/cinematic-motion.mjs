import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9294);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4232/';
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
const waitFor = async (expression, label, timeout = 22000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const navigate = async (qa, title) => {
  await send('Page.navigate', { url: `${baseUrl}?qa=${qa}` });
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent === ${JSON.stringify(title)}`, `${qa} cinematic`);
};
const motionState = () => evaluate(`(() => {
  const root = document.getElementById('chapter-cinematic');
  const matte = root?.querySelector('.cinematic-matte');
  const dust = root?.querySelector('.cinematic-dust');
  const portrait = document.getElementById('cinematic-portrait');
  return {
    title: document.getElementById('cinematic-title')?.textContent ?? '',
    tone: root?.dataset.tone ?? '', shot: root?.dataset.shot ?? '', beat: root?.dataset.beat ?? '',
    matteAnimation: matte ? getComputedStyle(matte).animationName : '',
    matteTransform: matte ? getComputedStyle(matte).transform : '',
    dustAnimation: dust ? getComputedStyle(dust).animationName : '',
    dustTransform: dust ? getComputedStyle(dust).transform : '',
    portraitHidden: portrait?.hidden ?? true,
    portraitAnimation: portrait ? getComputedStyle(portrait).animationName : '',
    portraitSpeaker: portrait?.querySelector('span')?.textContent ?? '',
  };
})()`);
const capture = async (name) => {
  await delay(450);
  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(image.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('cinematic-title')?.textContent === '城门如山'`, 'arrival wide shot');
const arrivalStart = await motionState();
await delay(650);
const arrivalMoving = await motionState();
if (arrivalStart.shot !== 'wide' || arrivalStart.matteAnimation !== 'cinematic-wide-shot') throw new Error(`Arrival wide shot missing: ${JSON.stringify(arrivalStart)}`);
if (arrivalStart.matteTransform === arrivalMoving.matteTransform) throw new Error(`Arrival camera did not move: ${JSON.stringify({ arrivalStart, arrivalMoving })}`);
if (arrivalStart.dustAnimation !== 'cinematic-lantern-dust') throw new Error(`City atmosphere missing: ${JSON.stringify(arrivalStart)}`);

await click('#cinematic-next');
await waitFor(`document.getElementById('chapter-cinematic')?.dataset.shot === 'pan-right'`, 'arrival pan shot');
const arrivalPan = await motionState();
await click('#cinematic-next');
await waitFor(`document.getElementById('chapter-cinematic')?.dataset.shot === 'close' && document.querySelector('#cinematic-portrait span')?.textContent === '牛婉娘'`, 'arrival close-up');
const arrivalClose = await motionState();
if (arrivalClose.portraitAnimation !== 'cinematic-portrait-close') throw new Error(`Portrait close-up animation missing: ${JSON.stringify(arrivalClose)}`);
await capture('cinematic-motion-arrival.png');

await navigate('dream', '高热');
const campNight = await motionState();
if (campNight.dustAnimation !== 'cinematic-embers') throw new Error(`Night embers missing: ${JSON.stringify(campNight)}`);
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '火星变成了雪'`, 'snow dream');
const snowDream = await motionState();
if (snowDream.tone !== 'dream' || snowDream.dustAnimation !== 'cinematic-snow') throw new Error(`Snow atmosphere missing: ${JSON.stringify(snowDream)}`);
await capture('cinematic-motion-dream.png');

await navigate('epilogue', '更鼓后的洛阳');
for (let index = 0; index < 6; index += 1) await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '夜风里的邀约'`, 'prison epilogue');
const prisonEpilogue = await motionState();
if (prisonEpilogue.tone !== 'prison' || prisonEpilogue.dustAnimation !== 'cinematic-mist') throw new Error(`Prison mist missing: ${JSON.stringify(prisonEpilogue)}`);
await capture('cinematic-motion-prison.png');

const failures = [];
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, arrivalStart, arrivalMoving, arrivalPan, arrivalClose, campNight, snowDream, prisonEpilogue, runtimeErrors, failures };
await writeFile(`${outputDir}/cinematic-motion.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
