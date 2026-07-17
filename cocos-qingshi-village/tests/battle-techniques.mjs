import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9305);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4238/';
const output = process.argv[4] ?? 'temp/battle-techniques.json';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 50; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {}
  await delay(200);
}

const response = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
if (!response.ok) throw new Error(`Could not create browser target: ${response.status}`);
const target = await response.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let id = 0;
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
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const callId = ++id;
  pending.set(callId, { resolve, reject });
  socket.send(JSON.stringify({ id: callId, method, params }));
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
const click = async (selector) => {
  const clicked = await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)})?.click?.() ?? true)`);
  if (!clicked) throw new Error(`Could not click ${selector}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  if (location.origin === ${JSON.stringify(new URL(baseUrl).origin)}) {
    localStorage.clear();
    localStorage.setItem('datang-rpg-battle-speed-v1', '2');
    localStorage.setItem('datang-rpg-chapter-one-v1', JSON.stringify({
      version: 1, phase: 'forest', talked: [], pickups: [],
      chores: ['water','horse','fire','cart'], choreScores: { water: 90, horse: 90, fire: 90, cart: 90 },
      mapActions: ['camp:water','camp:horse','camp:fire','camp:cart'], choices: {},
      skills: ['横担扫','大悲掌（残）'], checkpoint: '洛阳道·密林检查点'
    }));
    localStorage.setItem('datang-rpg-profile-v1', JSON.stringify({
      version: 1, level: 3, hp: 240, maxHp: 240, qi: 100, maxQi: 100,
      baseAttack: 20, baseDefense: 20, baseSpeed: 180, money: 0,
      inventory: { 'healing-herb': 2 }, equipment: { weapon: null, body: null, legs: null, accessory: null },
      refinement: {}, crafting: {}, bestiary: {}, bonds: { 'niu-bo': 2, 'wang-shen': 2, 'er-hu': 2, 'hua-ya': 2, 'zhao-zhen': 2, 'zhou-qing': 0 },
      milestones: ['zhao-catcher-step-learned'], playSeconds: 0,
      skills: [{ id: 'catcher-step', unlocked: true, level: 1, mastery: 0 }]
    }));
  }
` });
await send('Page.navigate', { url: `${baseUrl}?battleTest=patrol&combatTest=break&bondTest=none` });
await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 'battle screen');
if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
  await click('#cinematic-skip');
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'cinematic close');
}
await click('#battle-tutorial button');
await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'opening command');
await click('[data-command="skill"]');
await waitFor(`document.getElementById('skill-picker')?.hidden === false`, 'skill picker');

const picker = await evaluate(`(() => ({
  options: [...document.querySelectorAll('[data-battle-skill]')].map((button) => ({ id: button.dataset.battleSkill, text: button.textContent.replace(/\\s+/g, ' ').trim(), disabled: button.disabled })),
  commandText: document.querySelector('[data-command="skill"] span')?.textContent.replace(/\\s+/g, ' ').trim() ?? ''
}))()`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(output.replace(/\.json$/i, '.png'), Buffer.from(capture.data, 'base64'));

const useTargetSkill = async (skill, targetId, feedback) => {
  await click(`[data-battle-skill="${skill}"]`);
  await waitFor(`document.getElementById('target-picker')?.hidden === false`, `${skill} target picker`);
  await click(`[data-target="${targetId}"]`);
  await waitFor(`document.getElementById('battle-log-text')?.textContent?.includes(${JSON.stringify(feedback)})`, `${skill} feedback`);
  const log = await evaluate(`document.getElementById('battle-log-text')?.textContent ?? ''`);
  await waitFor(`document.getElementById('battle-commands')?.hidden === false || document.getElementById('battle-result')?.hidden === false`, `${skill} result`, 25000);
  return log;
};
const farmerLog = await useTargetSkill('farmers-fist', 'heigou', '庄稼把式');
await click('[data-command="skill"]');
const catcherLog = await useTargetSkill('catcher-step', 'heigou', '捕风步');
await click('[data-command="skill"]');
await click('[data-battle-skill="shoulder-pole-sweep"]');
await waitFor(`document.getElementById('battle-log-text')?.textContent?.includes('横担')`, 'sweep feedback');
const sweepLog = await evaluate(`document.getElementById('battle-log-text')?.textContent ?? ''`);
await waitFor(`document.getElementById('battle-commands')?.hidden === false || document.getElementById('battle-result')?.hidden === false`, 'sweep result', 25000);
const finalState = await evaluate(`(() => {
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1') ?? '{}');
  return {
    heroQi: document.getElementById('hero-qi-text')?.textContent ?? '',
    enemyHp: document.getElementById('heigou-hp')?.style.width ?? '',
    secondEnemyHp: document.getElementById('masan-hp')?.style.width ?? '',
    masteries: Object.fromEntries((profile.skills ?? []).map((skill) => [skill.id, skill.mastery])),
    hudSkills: document.getElementById('skill-list')?.textContent ?? ''
  };
})()`);

const optionIds = picker.options.map((entry) => entry.id);
const failures = [];
for (const required of ['farmers-fist', 'shoulder-pole-sweep', 'catcher-step', 'great-compassion-palm']) if (!optionIds.includes(required)) failures.push(`missing ${required}`);
if (!farmerLog.includes('庄稼把式')) failures.push(`farmers fist feedback missing: ${farmerLog}`);
if (!catcherLog.includes('捕风步')) failures.push(`catcher step feedback missing: ${catcherLog}`);
if (!sweepLog.includes('横担')) failures.push(`sweep feedback missing: ${sweepLog}`);
if ((finalState.masteries['farmers-fist'] ?? 0) < 7) failures.push('farmers fist mastery not persisted');
if ((finalState.masteries['catcher-step'] ?? 0) < 9) failures.push('catcher step mastery not persisted');
if ((finalState.masteries['shoulder-pole-sweep'] ?? 0) < 10) failures.push('sweep mastery not persisted');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = { passed: failures.length === 0, failures, picker, farmerLog, catcherLog, sweepLog, finalState, runtimeErrors };
await writeFile(output, JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
console.log(JSON.stringify(report, null, 2));
if (failures.length) process.exitCode = 1;
