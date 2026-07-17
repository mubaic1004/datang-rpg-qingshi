import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9278);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? '.';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const version = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
    if (version.ok) break;
  } catch {}
  await delay(500);
}

const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=camp`)}`, { method: 'PUT' });
if (!targetResponse.ok) throw new Error(`Could not create CDP target: ${targetResponse.status}`);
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
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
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
const waitFor = async (expression, timeout = 24000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(300);
  }
  throw new Error(`Timed out waiting for ${expression}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.readyState === 'complete' && document.getElementById('story-map')?.dataset.map === 'camp'`);

await evaluate(`(() => {
  const key = 'datang-rpg-chapter-one-v1';
  const save = JSON.parse(localStorage.getItem(key) ?? 'null') ?? {
    version: 1,
    phase: 'camp',
    talked: [],
    pickups: [],
    chores: [],
    choreScores: {},
    mapActions: [],
    choices: {},
    skills: [],
    checkpoint: '太行山道·夜宿营地',
  };
  save.phase = 'camp';
  save.checkpoint = '太行山道·夜宿营地';
  save.mapActions = Array.from(new Set([...(save.mapActions ?? []), 'camp:family-fire']));
  save.choices ??= {};
  delete save.choices['camp-family'];
  localStorage.setItem(key, JSON.stringify(save));
  return true;
})()`);

await send('Page.navigate', { url: baseUrl });
await waitFor(`document.readyState === 'complete' && document.getElementById('story-map')?.dataset.map === 'camp'`);
await waitFor(`document.getElementById('story-choice-panel')?.hidden === false && document.getElementById('story-choice-title')?.textContent === '最后两块饼怎么分？'`);

const restored = await evaluate(`(() => ({
  panelVisible: document.getElementById('story-choice-panel')?.hidden === false,
  cookingMinigameVisible: document.getElementById('camp-panel')?.hidden === false,
  title: document.getElementById('story-choice-title')?.textContent ?? '',
  firstChoice: document.getElementById('story-choice-option-1')?.dataset.storyChoice ?? '',
}))()`);

await evaluate(`document.getElementById('story-choice-option-1')?.click(); true`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).choices['camp-family'] === 'children'`);

const persisted = await evaluate(`(() => {
  const save = JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'));
  return {
    choice: save.choices['camp-family'] ?? '',
    action: save.mapActions.includes('choice:family-children'),
  };
})()`);
const failures = [];
if (!restored.panelVisible) failures.push('family choice panel did not reopen');
if (restored.cookingMinigameVisible) failures.push('family meal incorrectly opened a cooking minigame');
if (restored.title !== '最后两块饼怎么分？') failures.push('wrong restored choice');
if (restored.firstChoice !== 'family-children') failures.push('choice buttons were not configured');
if (persisted.choice !== 'children' || !persisted.action) failures.push('resolved choice did not persist');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = { passed: failures.length === 0, restored, persisted, runtimeErrors, failures };
await writeFile(`${outputDir}/choice-recovery.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
