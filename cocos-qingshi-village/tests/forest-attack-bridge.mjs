import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9354);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=escort`)}`, { method: 'PUT' });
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
const advanceTo = async (title, maximum = 12) => {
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
await waitFor(`document.getElementById('story-map')?.dataset.map === 'escort' && document.getElementById('story-map')?.hidden === false`, 'escort map');
await evaluate(`document.dispatchEvent(new CustomEvent('datang:story-map-complete', { detail: { map: 'escort' } })); true`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'forest-attack' && document.getElementById('cinematic-title')?.textContent === '林影吞掉了官道'`, 'forest attack opening');
await advanceTo('不是冲着粮来的');
const attackPurpose = await evaluate(`document.getElementById('cinematic-copy')?.textContent ?? ''`);
await capture('forest-attack-crossbow.png');
await advanceTo('花丫被冲散');
const separation = await evaluate(`document.getElementById('cinematic-copy')?.textContent ?? ''`);
await capture('forest-attack-huaya-separated.png');

// Prove that an interruption inside the attack bridge restores the attack from
// its own checkpoint instead of showing the forest map or replaying escort.
await evaluate(`(() => { const url = new URL(location.href); url.searchParams.delete('qa'); url.searchParams.set('combatTest', 'forest-attack'); history.replaceState({}, '', url); window.setTimeout(() => location.reload(), 20); return true; })()`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'forest-attack' && document.getElementById('cinematic-title')?.textContent === '林影吞掉了官道'`, 'restored forest attack checkpoint');
await click('#cinematic-skip');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'forest' && document.getElementById('story-map')?.hidden === false`, 'forest tracking map');
const state = await evaluate(`(() => ({
  save: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'),
  profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'),
  mapTitle: document.querySelector('#story-map .story-map-header strong')?.textContent ?? '',
  objective: document.querySelector('#story-map .story-map-header p')?.textContent ?? '',
  openingLog: document.getElementById('story-map-log')?.textContent ?? '',
}))()`);

// The post-battle finisher must now begin after the chief has been defeated,
// not replay the original cart ambush after combat.
await send('Page.navigate', { url: `${baseUrl}?qa=finisher&combatTest=forest-finisher` });
await waitFor(`document.getElementById('cinematic-title')?.textContent === '刀势已穷'`, 'chronological post-battle finisher');
const finisherOpening = await evaluate(`document.getElementById('cinematic-copy')?.textContent ?? ''`);

const failures = [];
if (!attackPurpose.includes('囚车钥匙') || !attackPurpose.includes('粮袋')) failures.push('attack purpose was not established');
if (!separation.includes('红布') || !separation.includes('拖进林间')) failures.push('Hua Ya separation was not established');
if (!state.save.mapActions?.includes('story:forest-attack') || !state.profile.milestones?.includes('forest-attack-begins')) failures.push('forest attack persistence missing');
if (state.save.phase !== 'forest' || state.save.checkpoint !== '洛阳道·密林追踪') failures.push(`wrong forest handoff: ${state.save.phase} / ${state.save.checkpoint}`);
if (state.mapTitle !== '密林追踪' || !state.objective.includes('沿血迹')) failures.push(`forest map chronology copy is stale: ${state.mapTitle} / ${state.objective}`);
if (!finisherOpening.includes('逼退') || !finisherOpening.includes('花丫')) failures.push('post-battle finisher still starts before the battle outcome');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = {
  passed: failures.length === 0,
  attackPurpose,
  separation,
  phase: state.save.phase,
  checkpoint: state.save.checkpoint,
  mapTitle: state.mapTitle,
  objective: state.objective,
  action: state.save.mapActions?.includes('story:forest-attack'),
  milestone: state.profile.milestones?.includes('forest-attack-begins'),
  finisherOpening,
  runtimeErrors,
  failures,
};
await writeFile(`${outputDir}/forest-attack-bridge.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
