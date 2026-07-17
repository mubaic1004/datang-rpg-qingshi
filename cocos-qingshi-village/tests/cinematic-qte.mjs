import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9257);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4203/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}

const createTarget = async (url) => {
  const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  if (!response.ok) throw new Error(`Could not create browser target: ${response.status}`);
  return response.json();
};
const target = await createTarget(`${baseUrl}?qa=finisher`);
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
    await delay(80);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const screenshot = async (name) => {
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(capture.data, 'base64'));
};
const state = () => evaluate(`(() => ({
  title: document.getElementById('cinematic-title')?.textContent ?? '',
  tone: document.getElementById('chapter-cinematic')?.dataset.tone ?? '',
  beat: document.getElementById('chapter-cinematic')?.dataset.beat ?? '',
  background: getComputedStyle(document.querySelector('.cinematic-matte')).backgroundImage,
  qteState: document.getElementById('cinematic-qte')?.dataset.state ?? '',
  qteHidden: document.getElementById('cinematic-qte')?.hidden ?? true,
  qteStatus: document.getElementById('cinematic-qte-status')?.textContent ?? '',
  next: document.getElementById('cinematic-next')?.textContent ?? '',
  cinematicHidden: document.getElementById('chapter-cinematic')?.hidden ?? true,
  phase: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase ?? '',
}))()`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('cinematic-title')?.textContent === '刀势已穷'`, 'ambush cinematic');
const openingShot = await state();
if (openingShot.tone !== 'ambush' || openingShot.beat !== 'aftermath' || !openingShot.background.includes('forest-ambush-night-v1.png')) {
  throw new Error(`Dedicated ambush shot did not load: ${JSON.stringify(openingShot)}`);
}
await click('#cinematic-next');
const threatShot = await state();
if (threatShot.title !== '花丫被擒' || threatShot.beat !== 'threat') throw new Error(`Threat shot missing: ${JSON.stringify(threatShot)}`);
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'active'`, 'active QTE');

// An immediate strike must fail; the same action button then becomes retry.
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'failed'`, 'early QTE failure');
const failed = await state();
if (failed.next !== '重新凝神' || !failed.qteStatus.includes('太急')) throw new Error(`Unexpected failure state: ${JSON.stringify(failed)}`);

await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'active'`, 'QTE retry');
await delay(1120);
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'success'`, 'QTE success');
const success = await state();
await screenshot('cinematic-qte-success.png');
if (success.next !== '掌力迸发' || !success.qteStatus.includes('救下花丫')) throw new Error(`Unexpected success state: ${JSON.stringify(success)}`);

await waitFor(`document.getElementById('cinematic-title')?.textContent === '全场俱寂'`, 'impact beat');
const impactShot = await state();
if (impactShot.tone !== 'ambush' || impactShot.beat !== 'impact') throw new Error(`Impact shot missing: ${JSON.stringify(impactShot)}`);
await screenshot('cinematic-ambush-impact.png');
await click('#cinematic-skip');
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'cinematic skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'luoyang'`, 'Luoyang continuation');
const completed = await state();
if (!completed.qteHidden) throw new Error(`QTE overlay remained visible: ${JSON.stringify(completed)}`);

// The chapter result keeps the climax replayable without changing progression.
await evaluate(`location.href = ${JSON.stringify(`${baseUrl}?qa=complete`)}`);
await waitFor(`document.getElementById('cinematic-title')?.textContent?.includes('青石村 · 评级')`, 'chapter ending replay fixture');
await click('#cinematic-skip');
await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`, 'chapter result panel');
await click('#chapter-complete-replay-palm');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '花丫被擒'`, 'palm replay');
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'active'`, 'replayed QTE');
await click('#cinematic-skip');
await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`, 'return from replay');
const replay = await evaluate(`({
  phase: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase,
  resultVisible: document.getElementById('chapter-complete-panel')?.hidden === false,
  qteHidden: document.getElementById('cinematic-qte')?.hidden === true,
})`);
if (replay.phase !== 'complete' || !replay.resultVisible || !replay.qteHidden) throw new Error(`Replay changed progression: ${JSON.stringify(replay)}`);
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { openingShot, threatShot, failed, success, impactShot, completed, replay, runtimeErrors, screenshots: [`${outputDir}/cinematic-qte-success.png`, `${outputDir}/cinematic-ambush-impact.png`] };
await writeFile(`${outputDir}/cinematic-qte.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
