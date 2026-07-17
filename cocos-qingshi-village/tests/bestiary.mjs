import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9260);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4206/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?freshFlowTest=1&battleTest=training&combatTest=victory`)}`, { method: 'PUT' });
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

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 'training battle');
if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) await click('#cinematic-skip');
await click('#battle-tutorial button');
await click('#battle-speed');
await click('#battle-speed');
for (const targetId of ['heigou', 'masan']) {
  await waitFor(`document.getElementById('battle-commands')?.hidden === false`, `${targetId} command`);
  await click('[data-command="attack"]');
  await waitFor(`document.getElementById('target-picker')?.hidden === false`, `${targetId} picker`);
  await click(`[data-target="${targetId}"]`);
}
await waitFor(`document.getElementById('battle-result')?.hidden === false`, 'training victory');
await click('#result-primary');
await waitFor(`document.getElementById('battle-screen')?.hidden === true`, 'leave battle');
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'bestiary' } })); true`);
await waitFor(`document.getElementById('rpg-menu')?.hidden === false && document.querySelectorAll('.bestiary-grid [data-enemy-id]').length === 6`, 'enemy archive menu');

const archive = await evaluate(`(() => {
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}');
  return {
    bestiary: profile.bestiary,
    defeatedCards: document.querySelectorAll('.bestiary-grid article.defeated').length,
    seenCards: document.querySelectorAll('.bestiary-grid article.seen').length,
    unknownCards: document.querySelectorAll('.bestiary-grid article.unknown').length,
    heading: document.querySelector('.bestiary-page>header strong')?.textContent ?? '',
  };
})()`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/bestiary-road-victory.png`, Buffer.from(capture.data, 'base64'));
if (archive.bestiary?.['road-heigou']?.seen !== 1 || archive.bestiary?.['road-heigou']?.defeated !== 1) throw new Error(`Black Dog record incorrect: ${JSON.stringify(archive)}`);
if (archive.bestiary?.['road-masan']?.seen !== 1 || archive.bestiary?.['road-masan']?.defeated !== 1) throw new Error(`Ma San record incorrect: ${JSON.stringify(archive)}`);
if (archive.defeatedCards !== 2 || archive.unknownCards !== 4) throw new Error(`Archive reveal state incorrect: ${JSON.stringify(archive)}`);

await click('[data-rpg-tab="save"]');
await click('[data-save-slot="0"]');
const persisted = await evaluate(`(() => {
  const slot = JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]')[0];
  return slot ? JSON.parse(slot.profile).bestiary : null;
})()`);
if (persisted?.['road-heigou']?.defeated !== 1 || persisted?.['road-masan']?.defeated !== 1) throw new Error(`Bestiary missing from manual save: ${JSON.stringify(persisted)}`);
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { archive, persisted, runtimeErrors, screenshot: `${outputDir}/bestiary-road-victory.png` };
await writeFile(`${outputDir}/bestiary.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
