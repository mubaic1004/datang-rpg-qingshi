import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9273);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4216/';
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
    await delay(90);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const audioState = () => evaluate(`(() => { const button = document.getElementById('audio-toggle'); return {
  level: button?.dataset.level ?? '', mood: button?.dataset.mood ?? '', battle: button?.dataset.battle ?? '',
  lastCue: button?.dataset.lastCue ?? '', cueCount: Number(button?.dataset.cueCount ?? 0), label: button?.textContent ?? '',
}; })()`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('cinematic-title')?.textContent === '刀势已穷'`, 'ambush audio fixture');
await evaluate(`localStorage.removeItem('datang-rpg-audio-level'); localStorage.removeItem('datang-rpg-audio-muted'); true`);
await click('#cinematic-next');
const ambushMood = await audioState();
if (ambushMood.mood !== 'danger') throw new Error(`Ambush tone did not select danger mood: ${JSON.stringify(ambushMood)}`);

await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-qte')?.dataset.state === 'active'`, 'active QTE');
await click('#cinematic-next');
await waitFor(`document.getElementById('audio-toggle')?.dataset.lastCue === 'qte-fail'`, 'QTE failure cue');
const failedCue = await audioState();
await click('#cinematic-next');
await delay(1120);
await click('#cinematic-next');
await waitFor(`document.getElementById('audio-toggle')?.dataset.lastCue === 'qte-success'`, 'QTE success cue');
const successCue = await audioState();
if (successCue.cueCount <= failedCue.cueCount) throw new Error(`Cue counter did not advance: ${JSON.stringify({ failedCue, successCue })}`);

await click('#audio-toggle');
await click('#audio-toggle');
const muted = await audioState();
const persistedLevel = await evaluate(`localStorage.getItem('datang-rpg-audio-level')`);
if (muted.level !== 'off' || persistedLevel !== 'off') throw new Error(`Mute did not persist: ${JSON.stringify({ muted, persistedLevel })}`);
await evaluate(`document.dispatchEvent(new CustomEvent('datang:interaction', { detail: { kind: 'pickup' } })); true`);
await waitFor(`document.getElementById('audio-toggle')?.dataset.lastCue === 'pickup'`, 'muted pickup cue routing');
const mutedPickup = await audioState();
await click('#audio-toggle');
const restored = await audioState();
if (restored.level !== 'full') throw new Error(`Audio level did not wrap to full: ${JSON.stringify(restored)}`);

await evaluate(`document.dispatchEvent(new CustomEvent('datang:cinematic-tone', { detail: { tone: 'prison' } })); true`);
await waitFor(`document.getElementById('audio-toggle')?.dataset.mood === 'night'`, 'prison night mood');
const prisonMood = await audioState();
await evaluate(`document.dispatchEvent(new CustomEvent('datang:forest-alert')); true`);
await waitFor(`document.getElementById('audio-toggle')?.dataset.lastCue === 'alert'`, 'forest alert cue');
const alertCue = await audioState();

await send('Page.navigate', { url: `${baseUrl}?battleTest=ambush` });
await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('audio-toggle')?.dataset.battle === 'true'`, 'battle audio layer');
const battleLayer = await audioState();
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { ambushMood, failedCue, successCue, mutedPickup, restored, prisonMood, alertCue, battleLayer, runtimeErrors };
await writeFile(`${outputDir}/audio-feedback.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
