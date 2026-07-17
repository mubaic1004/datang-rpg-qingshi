import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9292);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4230/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}

const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=forest&battleTest=patrol`)}`, { method: 'PUT' });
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
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const navigate = async (query) => {
  await send('Page.navigate', { url: `${baseUrl}?${query}` });
  await waitFor(`location.search === ${JSON.stringify(`?${query}`)} && document.readyState === 'complete' && document.getElementById('battle-screen')?.hidden === false`, `battle ${query}`);
};
const dismissChapterOverlay = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'chapter overlay closed');
    await delay(180);
  }
};
const intentState = () => evaluate(`(() => {
  const banner = document.getElementById('enemy-intent-banner');
  return {
    hidden: banner?.hidden ?? true,
    multi: banner?.classList.contains('multi-intent') ?? false,
    primary: banner?.dataset.intent ?? '',
    phase: document.getElementById('enemy-intent-phase')?.textContent ?? '',
    title: document.getElementById('enemy-intent-title')?.textContent ?? '',
    hint: document.getElementById('enemy-intent-hint')?.textContent ?? '',
    firstStatus: document.getElementById('heigou-status')?.textContent ?? '',
    secondStatus: document.getElementById('masan-status')?.textContent ?? '',
    firstIntent: document.getElementById('actor-heigou')?.dataset.intent ?? '',
    secondIntent: document.getElementById('actor-masan')?.dataset.intent ?? '',
    heroState: document.getElementById('hero-state')?.textContent ?? '',
    heroHp: document.getElementById('hero-hp-text')?.textContent ?? '',
  };
})()`);
const screenshot = async (name) => {
  await delay(350);
  const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(capture.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('battle-screen')?.dataset.scenario === 'patrol' && document.getElementById('enemy-intent-banner')?.hidden === false`, 'patrol intent board');
await dismissChapterOverlay();
const patrol = await intentState();
if (!patrol.multi || !patrol.title.includes('黑衣斥候') || !patrol.title.includes('响铃暗哨')) throw new Error(`Patrol intent board incomplete: ${JSON.stringify(patrol)}`);
if (!patrol.firstStatus.includes('预告') || !patrol.secondStatus.includes('预告')) throw new Error(`Enemy status previews missing: ${JSON.stringify(patrol)}`);
await screenshot('battle-intents-patrol.png');

await navigate('qa=escort&battleTest=training&combatTest=block');
await dismissChapterOverlay();
await waitFor(`document.getElementById('enemy-intent-title')?.textContent?.includes('横刀割脉')`, 'deterministic bleed preview');
const beforeBlock = await intentState();
await click('#battle-tutorial button');
await waitFor(`document.querySelector('[data-command="defend"]') && document.getElementById('battle-commands')?.hidden === false`, 'defend command');
await click('[data-command="defend"]');
await waitFor(`document.getElementById('hero-hp-text')?.textContent !== ${JSON.stringify(beforeBlock.heroHp)} && !document.getElementById('hero-state')?.textContent?.includes('流血')`, 'blocked strike completed');
const afterBlock = await intentState();
if (afterBlock.heroState.includes('流血')) throw new Error(`Defense did not prevent bleed: ${JSON.stringify(afterBlock)}`);
await screenshot('battle-intents-defense.png');

await evaluate(`(() => {
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1') ?? '{}');
  profile.baseAttack = Math.max(36, Number(profile.baseAttack) || 0);
  profile.baseSpeed = 39;
  profile.maxQi = Math.max(36, Number(profile.maxQi) || 0); profile.qi = profile.maxQi;
  profile.maxHp = Math.max(168, Number(profile.maxHp) || 0); profile.hp = profile.maxHp;
  profile.skills = profile.skills ?? [];
  const palm = profile.skills.find((skill) => skill.id === 'great-compassion-palm');
  if (palm) palm.unlocked = true;
  else profile.skills.push({ id: 'great-compassion-palm', unlocked: true, level: 1, mastery: 0 });
  localStorage.setItem('datang-rpg-profile-v1', JSON.stringify(profile));
  const chapter = JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') ?? '{}');
  chapter.phase = 'forest'; chapter.skills = ['大悲掌（残）'];
  localStorage.setItem('datang-rpg-chapter-one-v1', JSON.stringify(chapter));
})()`);
await navigate('battleTest=ambush&combatTest=boss&bondTest=none');
await dismissChapterOverlay();
await click('#battle-tutorial button');
await waitFor(`document.getElementById('battle-tutorial')?.hidden === true`, 'boss tutorial closed');
await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'boss opening command');
await click('[data-command="skill"]');
await waitFor(`document.getElementById('skill-picker')?.hidden === false && !document.querySelector('[data-battle-skill="great-compassion-palm"]')?.disabled`, 'palm skill option');
await click('[data-battle-skill="great-compassion-palm"]');
await waitFor(`document.getElementById('target-picker')?.hidden === false`, 'palm target picker');
await click('[data-target="heigou"]');
await waitFor(`document.getElementById('battle-log-text')?.textContent?.includes('大悲掌')`, 'first palm action');
await waitFor(`document.getElementById('enemy-intent-title')?.textContent === '断魂斩' && document.getElementById('battle-commands')?.hidden === false`, 'boss execution telegraph');
const bossExecution = await intentState();
await screenshot('battle-intents-boss.png');
await click('[data-command="skill"]');
await waitFor(`document.getElementById('skill-picker')?.hidden === false && !document.querySelector('[data-battle-skill="great-compassion-palm"]')?.disabled`, 'second palm skill option');
await click('[data-battle-skill="great-compassion-palm"]');
await waitFor(`document.getElementById('target-picker')?.hidden === false`, 'second palm target picker');
await click('[data-target="heigou"]');
await waitFor(`document.getElementById('actor-heigou')?.dataset.intent !== 'execution'`, 'boss charge interrupted');
const bossInterrupted = await intentState();
if (bossInterrupted.firstIntent === 'execution') throw new Error(`Execution intent remained after interruption: ${JSON.stringify(bossInterrupted)}`);

const failures = [];
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, patrol, beforeBlock, afterBlock, bossExecution, bossInterrupted, runtimeErrors, failures };
await writeFile(`${outputDir}/battle-intents.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
