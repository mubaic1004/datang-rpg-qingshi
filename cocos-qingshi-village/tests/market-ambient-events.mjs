import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9344);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}

const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=luoyang-city`)}`, { method: 'PUT' });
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
const capture = async (name) => {
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64'));
};
const openMarket = async (expectedTitle, screenshotName = '') => {
  await click('[data-hotspot="south-market"]');
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent?.trim() === ${JSON.stringify(expectedTitle)}`, expectedTitle);
  if (screenshotName) await capture(screenshotName);
  await click('#cinematic-skip');
  await delay(180);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 'Luoyang South Market map');

await evaluate(`(() => {
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}');
  profile.money = 12;
  profile.inventory = profile.inventory || {};
  delete profile.inventory['market-cloth-button'];
  delete profile.inventory['warehouse-notice-draft'];
  profile.milestones = (profile.milestones || []).filter((id) => !['luoyang-south-market-first-impression', 'luoyang-market-life'].includes(id));
  localStorage.setItem('datang-rpg-profile-v1', JSON.stringify(profile));
  return true;
})()`);

await openMarket('一条街，两种人', 'market-first-impression.png');
await openMarket('替人搭一把肩');
await openMarket('记住家人的声音');
await openMarket('被改过的漕仓告示', 'market-warehouse-notice.png');

const completed = await evaluate(`({
  chapter: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'),
  profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'),
})`);
const requiredActions = ['market-event:porter', 'market-event:lost-child', 'market-event:warehouse-notice'];
const failures = [];
if (!requiredActions.every((id) => completed.chapter.mapActions?.includes(id))) failures.push('three South Market events were not persisted');
if (!completed.profile.milestones?.includes('luoyang-south-market-first-impression')) failures.push('first-impression milestone missing');
if (!completed.profile.milestones?.includes('luoyang-market-life')) failures.push('three-event milestone missing');
if ((completed.profile.inventory?.['market-cloth-button'] ?? 0) < 1) failures.push('cloth-button keepsake missing');
if ((completed.profile.inventory?.['warehouse-notice-draft'] ?? 0) < 1) failures.push('warehouse notice evidence missing');
if (completed.profile.money !== 22) failures.push(`expected 22 coins after event rewards, got ${completed.profile.money}`);

await openMarket('人潮没有停下');
const repeated = await evaluate(`({
  chapter: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'),
  profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'),
})`);
if (repeated.profile.money !== 22) failures.push('ambient revisit repeated a coin reward');
if (requiredActions.some((id) => repeated.chapter.mapActions.filter((entry) => entry === id).length !== 1)) failures.push('ambient revisit duplicated a persisted event');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = {
  passed: failures.length === 0,
  actions: requiredActions,
  milestones: ['luoyang-south-market-first-impression', 'luoyang-market-life'],
  items: {
    clothButton: repeated.profile.inventory?.['market-cloth-button'] ?? 0,
    warehouseNotice: repeated.profile.inventory?.['warehouse-notice-draft'] ?? 0,
  },
  money: repeated.profile.money,
  runtimeErrors,
  failures,
};
await writeFile(`${outputDir}/market-ambient-events.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
