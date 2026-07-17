import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9346);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?freshFlowTest=1&fullFlowTest=1`)}`, { method: 'PUT' });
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
    if (await evaluate(expression)) return;
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const key = async (type, keyValue, code, keyCode) => send('Input.dispatchKeyEvent', { type, key: keyValue, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
const press = async (keyValue, code, keyCode) => {
  await key('keyDown', keyValue, code, keyCode);
  await key('keyUp', keyValue, code, keyCode);
  await delay(120);
};
const screenshot = async (name) => {
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64'));
};
const inspectTarget = async (expectedName, expectedPrompt, shotName) => {
  await click('#qa-village-next-target');
  await waitFor(`document.getElementById('interaction-prompt')?.hidden === false && document.getElementById('interaction-prompt-text')?.textContent === ${JSON.stringify(expectedPrompt)}`, `${expectedName} prompt`);
  await press('e', 'KeyE', 69);
  await waitFor(`document.getElementById('dialogue-box')?.hidden === false && document.getElementById('dialogue-name')?.textContent === ${JSON.stringify(expectedName)}`, `${expectedName} dialogue`);
  await screenshot(shotName);
  await press('Enter', 'Enter', 13);
  await press('Enter', 'Enter', 13);
  await waitFor(`document.getElementById('dialogue-box')?.hidden === true`, `${expectedName} dialogue completion`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 'opening cinematic');
await click('#cinematic-skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'village' && document.getElementById('qa-village-next-target') !== null`, 'village exploration');
await send('Page.bringToFront');
await evaluate(`document.getElementById('GameCanvas')?.focus(); true`);

await inspectTarget('干涸村井', '查看干涸村井', 'village-dry-well.png');
await inspectTarget('村长铜钟', '查看村长铜钟', 'village-relief-bell.png');
await inspectTarget('赈济旧榜', '查看赈济旧榜', 'village-relief-board.png');

const state = await evaluate(`({
  save: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'),
  profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'),
  quest: document.getElementById('quest-detail')?.textContent,
  battleLocked: document.getElementById('battle-entry-button')?.disabled,
})`);
const requiredActions = ['village:dry-well', 'village:relief-bell', 'village:relief-board', 'side:qingshi-last-look'];
const requiredMilestones = ['village-dry-well', 'village-farewell-bell', 'village-relief-register', 'qingshi-last-look'];
const failures = [];
if (!requiredActions.every((id) => state.save.mapActions?.includes(id))) failures.push('village memory actions incomplete');
if (!requiredMilestones.every((id) => state.profile.milestones?.includes(id))) failures.push('village memory milestones incomplete');
if ((state.profile.inventory?.['village-relief-register'] ?? 0) !== 1) failures.push('relief register was not granted exactly once');
if (!state.quest?.includes('村中见闻 3/3')) failures.push(`village quest HUD did not show 3/3: ${state.quest}`);
if (!state.battleLocked) failures.push('environment memories incorrectly bypassed family and luggage requirements');

await evaluate(`(() => { const url = new URL(location.href); url.searchParams.delete('freshFlowTest'); history.replaceState({}, '', url); location.reload(); return true; })()`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'village'`, 'village save reload');
const restored = await evaluate(`({ save: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'), profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}') })`);
if (!requiredActions.every((id) => restored.save.mapActions?.includes(id))) failures.push('village memory actions did not survive reload');
if ((restored.profile.inventory?.['village-relief-register'] ?? 0) !== 1) failures.push('relief register did not survive reload');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = { passed: failures.length === 0, actions: requiredActions, milestones: requiredMilestones, item: restored.profile.inventory?.['village-relief-register'] ?? 0, quest: state.quest, battleLocked: state.battleLocked, runtimeErrors, failures };
await writeFile(`${outputDir}/village-environment.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
