import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9347);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=village`)}`, { method: 'PUT' });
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
const capture = async (name) => {
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('battle-entry-button')?.disabled === false && JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'village'`, 'ready village exit');
await click('#battle-entry-button');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'departure' && document.getElementById('cinematic-title')?.textContent === '村门在身后合上' && document.getElementById('battle-screen')?.hidden === true`, 'departure opening');
await capture('departure-village-gate.png');
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '每个人都背着一点家'`, 'departure road beat');

// Remove the QA reset parameter but preserve a harmless title-screen bypass,
// then prove that an interrupted departure restarts from its saved checkpoint.
await evaluate(`(() => { const url = new URL(location.href); url.searchParams.delete('qa'); url.searchParams.set('combatTest', 'departure'); history.replaceState({}, '', url); window.setTimeout(() => location.reload(), 20); return true; })()`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'departure' && document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent === '村门在身后合上'`, 'restored departure checkpoint');
await click('#cinematic-next');
await click('#cinematic-next');
await click('#cinematic-next');
await waitFor(`document.getElementById('cinematic-title')?.textContent === '把粮留下'`, 'bandits appear');
await capture('departure-bandits-appear.png');
await click('#cinematic-skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'battle' && document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-screen')?.dataset.scenario === 'story'`, 'story battle after departure');

const state = await evaluate(`({ save: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'), profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'), battleTitle: document.getElementById('battle-title')?.textContent })`);
const failures = [];
if (!state.save.mapActions?.includes('story:departure')) failures.push('departure story action missing');
if (!state.profile.milestones?.includes('qingshi-departure-road')) failures.push('departure milestone missing');
if (state.save.checkpoint !== '太行山道·流民劫粮') failures.push(`wrong battle checkpoint: ${state.save.checkpoint}`);
if (state.battleTitle !== '流民劫粮') failures.push(`wrong battle title: ${state.battleTitle}`);
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = { passed: failures.length === 0, phase: state.save.phase, checkpoint: state.save.checkpoint, action: 'story:departure', milestone: 'qingshi-departure-road', battleTitle: state.battleTitle, runtimeErrors, failures };
await writeFile(`${outputDir}/departure-cinematic.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
