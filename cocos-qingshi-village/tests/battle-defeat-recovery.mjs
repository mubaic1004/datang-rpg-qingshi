import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9272);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4218/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const firstUrl = `${baseUrl}?qa=ambush&combatTest=defeat&bondTest=none`;
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(firstUrl)}`, { method: 'PUT' });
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
const battleCard = () => evaluate(`({
  title: document.getElementById('result-title')?.textContent?.trim(),
  copy: document.getElementById('result-copy')?.textContent?.trim(),
  primary: document.getElementById('result-primary')?.textContent?.trim(),
  rewards: document.getElementById('result-rewards')?.textContent?.replace(/\\s+/g, ' ').trim(),
})`);
const currentSave = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}')`);
const currentProfile = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-screen')?.dataset.scenario === 'ambush'`, 'ambush battle');
await click('#battle-tutorial button');
await waitFor(`document.getElementById('battle-result')?.hidden === false`, 'ambush defeat');
const ambushCard = await battleCard();
if (ambushCard.title !== '败' || ambushCard.primary !== '返回密林' || !ambushCard.rewards.includes('可立即重试')) throw new Error(`Ambush defeat card mismatch: ${JSON.stringify(ambushCard)}`);
await click('#result-primary');
await waitFor(`document.getElementById('story-map')?.hidden === false && document.getElementById('story-map')?.dataset.map === 'forest'`, 'forest checkpoint');
const ambushSave = await currentSave();
const ambushProfile = await currentProfile();
if (ambushSave.phase !== 'forest' || ambushSave.mapActions?.includes('forest:assassin')) throw new Error(`Ambush checkpoint was not restored: ${JSON.stringify(ambushSave)}`);
if (ambushProfile.hp < 1 || ambushProfile.hp > Math.ceil(ambushProfile.maxHp * .36)) throw new Error(`Ambush recovery HP invalid: ${ambushProfile.hp}/${ambushProfile.maxHp}`);
await click('[data-hotspot="assassin"]');
await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-screen')?.dataset.scenario === 'ambush'`, 'ambush retry');

const bountyUrl = `${baseUrl}?qa=wharf&battleTest=bounty&combatTest=defeat&bondTest=none`;
await evaluate(`location.href = ${JSON.stringify(bountyUrl)}; true`);
await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-screen')?.dataset.scenario === 'bounty'`, 'bounty battle', 30000);
await click('#battle-tutorial button');
await waitFor(`document.getElementById('battle-result')?.hidden === false`, 'bounty defeat');
const bountyCard = await battleCard();
if (bountyCard.title !== '败' || bountyCard.primary !== '返回码头' || !bountyCard.rewards.includes('返回盐栈检查点')) throw new Error(`Bounty defeat card mismatch: ${JSON.stringify(bountyCard)}`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/battle-defeat-bounty.png`, Buffer.from(capture.data, 'base64'));
await click('#result-primary');
await waitFor(`document.getElementById('story-map')?.hidden === false && document.getElementById('story-map')?.dataset.map === 'wharf'`, 'wharf checkpoint');
const bountySave = await currentSave();
const bountyProfile = await currentProfile();
if (bountySave.phase !== 'wharf' || bountySave.mapActions?.includes('wharf:warehouse')) throw new Error(`Bounty checkpoint was not restored: ${JSON.stringify(bountySave)}`);
if (bountyProfile.hp < 1 || bountyProfile.hp > Math.ceil(bountyProfile.maxHp * .36)) throw new Error(`Bounty recovery HP invalid: ${bountyProfile.hp}/${bountyProfile.maxHp}`);
for (const id of ['zhaozhen', 'boatman', 'broken-seal', 'cart-tracks']) {
  await click(`[data-hotspot="${id}"]`);
  await delay(150);
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await delay(120);
  }
}
await click('[data-hotspot="warehouse"]');
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 'warehouse retry cinematic');
await click('#cinematic-skip');
await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-screen')?.dataset.scenario === 'bounty'`, 'bounty retry');

if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);
const report = {
  ambush: { card: ambushCard, phase: ambushSave.phase, hp: ambushProfile.hp, retryOpened: true },
  bounty: { card: bountyCard, phase: bountySave.phase, hp: bountyProfile.hp, retryOpened: true },
  runtimeErrors,
};
await writeFile(`${outputDir}/battle-defeat-recovery.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
