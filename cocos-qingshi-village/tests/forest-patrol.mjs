import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9282);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4224/';
const outputDir = process.argv[4] ?? 'temp';
const outcome = process.argv[5] === 'defeat' ? 'defeat' : 'victory';
const trigger = process.argv[6] === 'alert' ? 'alert' : 'hotspot';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=forest&combatTest=${outcome}`)}`, { method: 'PUT' });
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
const waitFor = async (expression, label, timeout = 22000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const skipCinematic = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await delay(160);
  }
};
const interact = async (id) => {
  await waitFor(`document.querySelector('[data-hotspot="${id}"]') !== null`, `hotspot ${id}`);
  await click(`[data-hotspot="${id}"]`);
  await delay(180);
  await skipCinematic();
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'forest' && document.getElementById('story-map')?.hidden === false`, 'forest map');
await evaluate(`(() => {
  const key = 'datang-rpg-profile-v1';
  const profile = JSON.parse(localStorage.getItem(key) || '{}');
  profile.hp = profile.maxHp || 168;
  profile.inventory ??= {};
  delete profile.inventory['black-signal-whistle'];
  delete profile.inventory['tempering-iron-sand'];
  delete profile.inventory['black-feather-token'];
  profile.milestones = (profile.milestones || []).filter((id) => !['forest-patrol-defeated', 'battle-spoils-patrol-investigate'].includes(id));
  localStorage.setItem(key, JSON.stringify(profile));
  return true;
})()`);

await interact('tracks');
await interact('catcher');
await waitFor(`document.getElementById('story-choice-panel')?.hidden === false`, 'catcher choice');
await click('[data-story-choice="catcher-bandage"]');
await delay(180);
await skipCinematic();
if (trigger === 'alert') {
  await evaluate(`document.dispatchEvent(new CustomEvent('datang:forest-alert', { detail: { alert: 100 } })); true`);
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent === '铜铃骤响'`, 'alert cinematic');
  await skipCinematic();
} else {
  await click('[data-hotspot="scout-camp"]');
}
await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-screen')?.dataset.scenario === 'patrol'`, 'patrol battle');
await click('#battle-tutorial button');
await delay(700);

const battleState = await evaluate(`({
  title: document.getElementById('battle-title')?.textContent ?? '',
  location: document.getElementById('battle-location')?.textContent ?? '',
  firstEnemy: document.getElementById('heigou-name')?.textContent ?? '',
  secondEnemy: document.getElementById('masan-name')?.textContent ?? '',
  background: getComputedStyle(document.getElementById('battle-screen')).backgroundImage,
})`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/forest-patrol-${outcome}.png`, Buffer.from(capture.data, 'base64'));

if (outcome === 'victory') {
  for (let action = 0; action < 4; action += 1) {
    await waitFor(`document.getElementById('battle-result')?.hidden === false || document.getElementById('battle-commands')?.hidden === false`, 'patrol command or result');
    if (await evaluate(`document.getElementById('battle-result')?.hidden === false`)) break;
    await click('[data-command="attack"]');
    await waitFor(`document.getElementById('target-picker')?.hidden === false`, 'patrol target picker');
    const targetId = await evaluate(`document.getElementById('actor-heigou')?.classList.contains('dead') ? 'masan' : 'heigou'`);
    await click(`[data-target="${targetId}"]`);
    await delay(180);
  }
}
await waitFor(`document.getElementById('battle-result')?.hidden === false`, `${outcome} result`, 30000);
const resultTitle = await evaluate(`document.getElementById('result-title')?.textContent ?? ''`);
if (outcome === 'victory') {
  await waitFor(`document.getElementById('result-spoils')?.hidden === false`, 'patrol spoil choice');
  await click('[data-spoil-choice="investigate"]');
  await waitFor(`document.getElementById('result-spoils')?.hidden === true && !document.getElementById('result-primary')?.disabled`, 'patrol spoils resolved');
}
await click('#result-primary');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'forest' && document.getElementById('story-map')?.hidden === false`, 'forest return');

const chapter = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'))`);
const profile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1'))`);
const completed = chapter.mapActions?.includes('forest:scout-camp') ?? false;
const failures = [];
if (battleState.title !== '暗哨截路' || battleState.location !== '洛阳道 · 密林') failures.push(`wrong battle identity: ${JSON.stringify(battleState)}`);
if (battleState.firstEnemy !== '黑衣斥候' || battleState.secondEnemy !== '响铃暗哨') failures.push('wrong patrol enemy names');
if (!battleState.background.includes('forest-ambush-night-v1.png')) failures.push('wrong patrol background');
if (outcome === 'victory' && resultTitle !== '捷') failures.push(`expected victory, got ${resultTitle}`);
if (outcome === 'defeat' && resultTitle !== '败') failures.push(`expected defeat, got ${resultTitle}`);
if (outcome === 'victory' && (!completed || (profile.inventory?.['black-signal-whistle'] ?? 0) < 1 || !profile.milestones?.includes('forest-patrol-defeated') || !profile.milestones?.includes('battle-spoils-patrol-investigate') || (profile.inventory?.['tempering-iron-sand'] ?? 0) < 1)) failures.push('victory rewards, spoil choice, or completion missing');
if (outcome === 'defeat' && (completed || (profile.inventory?.['black-signal-whistle'] ?? 0) > 0)) failures.push('defeat incorrectly completed patrol');
if (outcome === 'defeat' && profile.hp < Math.round(profile.maxHp * .3)) failures.push('defeat recovery HP too low');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = { passed: failures.length === 0, outcome, trigger, battleState, resultTitle, completed, hp: profile.hp, maxHp: profile.maxHp, runtimeErrors, failures };
await writeFile(`${outputDir}/forest-patrol-${outcome}.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
