import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9348);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=rescue`)}`, { method: 'PUT' });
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
const waitFor = async (expression, label, timeout = 30000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await evaluate(expression)) return; } catch {}
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const advanceTo = async (title, maximum = 10) => {
  for (let index = 0; index < maximum; index += 1) {
    if (await evaluate(`document.getElementById('cinematic-title')?.textContent === ${JSON.stringify(title)}`)) return;
    await click('#cinematic-next');
    await delay(100);
  }
  throw new Error(`Could not advance cinematic to ${title}`);
};
const capture = async (name) => {
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'rescue' && document.getElementById('cinematic-title')?.textContent === '马蹄声近'`, 'rescue opening');
await advanceTo('同行不是搭车');
await capture('rescue-escort-terms.png');

// Remove the QA reset parameter and prove an interrupted rescue restarts from
// the saved rescue checkpoint instead of skipping directly to camp.
await evaluate(`(() => { const url = new URL(location.href); url.searchParams.delete('qa'); url.searchParams.set('combatTest', 'rescue'); history.replaceState({}, '', url); window.setTimeout(() => location.reload(), 20); return true; })()`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'rescue' && document.getElementById('cinematic-title')?.textContent === '马蹄声近'`, 'restored rescue checkpoint');
await advanceTo('囚车里的人睁开了眼');
await capture('rescue-prisoner-glance.png');
await click('#cinematic-skip');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'camp' && document.getElementById('story-map')?.hidden === false`, 'camp after rescue');

const firstCamp = await evaluate(`(() => {
  const save = JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}');
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}');
  return {
    save,
    profile,
    chores: ['water', 'horse', 'fire', 'cart'].filter((id) => document.querySelector('[data-hotspot="' + id + '"]')).length,
    cookingMinigameVisible: document.getElementById('camp-panel')?.hidden === false,
  };
})()`);

// Replay the saved bridge once to prove its bond and experience rewards are idempotent.
await evaluate(`(() => { const key = 'datang-rpg-chapter-one-v1'; const save = JSON.parse(localStorage.getItem(key)); save.phase = 'rescue'; save.checkpoint = '太行山道·官差救援'; localStorage.setItem(key, JSON.stringify(save)); location.reload(); return true; })()`);
await waitFor(`document.getElementById('cinematic-title')?.textContent === '马蹄声近'`, 'rescue replay');
await click('#cinematic-skip');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'camp' && document.getElementById('story-map')?.hidden === false`, 'camp after rescue replay');
const replayProfile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);

const failures = [];
if (!firstCamp.save.mapActions?.includes('story:rescue-escort-terms')) failures.push('rescue bridge action missing');
if (!firstCamp.profile.milestones?.includes('zhao-escort-terms')) failures.push('rescue codex milestone missing');
if ((firstCamp.profile.bonds?.['zhao-zhen'] ?? 0) !== 1) failures.push(`unexpected first rescue bond: ${firstCamp.profile.bonds?.['zhao-zhen']}`);
if ((replayProfile.bonds?.['zhao-zhen'] ?? 0) !== 1) failures.push(`rescue reward duplicated on replay: ${replayProfile.bonds?.['zhao-zhen']}`);
if (firstCamp.chores !== 4) failures.push(`camp did not expose all four chores: ${firstCamp.chores}`);
if (firstCamp.cookingMinigameVisible) failures.push('cooking incorrectly opened a minigame');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = {
  passed: failures.length === 0,
  phase: firstCamp.save.phase,
  checkpoint: firstCamp.save.checkpoint,
  action: firstCamp.save.mapActions?.includes('story:rescue-escort-terms'),
  milestone: firstCamp.profile.milestones?.includes('zhao-escort-terms'),
  zhaoBond: firstCamp.profile.bonds?.['zhao-zhen'] ?? 0,
  replayBond: replayProfile.bonds?.['zhao-zhen'] ?? 0,
  campChoresVisible: firstCamp.chores,
  cookingMinigameVisible: firstCamp.cookingMinigameVisible,
  runtimeErrors,
  failures,
};
await writeFile(`${outputDir}/rescue-camp-bridge.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
