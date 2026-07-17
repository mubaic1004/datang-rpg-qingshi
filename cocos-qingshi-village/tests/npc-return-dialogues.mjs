import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9288);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4226/';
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
const waitFor = async (expression, label, timeout = 22000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(120);
  }
  const state = await evaluate(`({
    map: document.getElementById('story-map')?.dataset.map,
    mapVisible: document.getElementById('story-map')?.hidden === false,
    cinematicVisible: document.getElementById('chapter-cinematic')?.hidden === false,
    cinematicTitle: document.getElementById('cinematic-title')?.textContent,
    mapActions: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').mapActions,
  })`);
  throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(state)}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const skip = async () => {
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 'cinematic');
  await click('#cinematic-skip');
  await delay(180);
};
const interactFirst = async (id) => {
  await waitFor(`document.querySelector('[data-hotspot="${id}"]') !== null`, `hotspot ${id}`);
  await click(`[data-hotspot="${id}"]`);
  await delay(220);
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await delay(180);
  }
};
const returnVisit = async (id, expectedTitle, screenshot = '', followUpTitles = []) => {
  await waitFor(`document.querySelector('[data-hotspot="${id}"]') !== null && document.getElementById('chapter-cinematic')?.hidden === true`, `${id} return hotspot ready`);
  await click(`[data-hotspot="${id}"]`);
  await delay(250);
  if (!(await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`))) {
    await evaluate(`document.dispatchEvent(new CustomEvent('datang:story-map-interaction', { detail: { map: document.getElementById('story-map')?.dataset.map, action: ${JSON.stringify(id)}, firstCompletion: false } })); true`);
  }
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent === ${JSON.stringify(expectedTitle)}`, `${id} return dialogue`);
  if (screenshot) {
    await delay(600);
    const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(`${outputDir}/${screenshot}`, Buffer.from(capture.data, 'base64'));
  }
  for (const title of followUpTitles) {
    await click('#cinematic-next');
    await waitFor(`document.getElementById('cinematic-title')?.textContent === ${JSON.stringify(title)}`, `${id} follow-up dialogue ${title}`);
  }
  await click('#cinematic-skip');
  await delay(220);
};
const navigate = async (qa) => {
  await send('Page.navigate', { url: `${baseUrl}?qa=${qa}` });
  await waitFor(`document.getElementById('story-map')?.hidden === false && document.getElementById('story-map')?.dataset.map === ${JSON.stringify(qa === 'luoyang-city' ? 'luoyang-city' : qa)}`, `${qa} map`);
};
const chapterHas = (action) => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).mapActions?.includes(${JSON.stringify(action)})`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Storage.clearDataForOrigin', { origin: new URL(baseUrl).origin, storageTypes: 'local_storage' });
await send('Page.navigate', { url: `${baseUrl}?qa=escort` });
await waitFor(`document.getElementById('story-map')?.dataset.map === 'escort'`, 'escort map');

await interactFirst('prisoner');
await returnVisit('prisoner', '这双手以前握过什么', 'npc-return-prisoner.png');
if (!(await chapterHas('conversation:prisoner-hands'))) throw new Error('Prisoner return conversation was not saved');

await navigate('luoyang-city');
for (const id of ['south-market', 'wan-niang', 'timber-shop', 'zhou-qing']) await interactFirst(id);
await returnVisit('wan-niang', '工账不是人情账', 'npc-return-wan-niang.png', ['这不是白住的地方']);
if (!(await chapterHas('conversation:wan-settlement'))) throw new Error('Wan Niang settlement conversation was not saved');
await returnVisit('timber-shop', '被刮过的端面', 'npc-return-timber-origin.png', ['木头也有籍贯']);
if (!(await chapterHas('conversation:timber-origin'))) throw new Error('Timber origin conversation was not saved');
await click('[data-hotspot="timber-shop"]');
await waitFor(`document.getElementById('shop-panel')?.hidden === false && document.getElementById('shop-name')?.textContent === '周记木行'`, 'timber shop after origin conversation');
await click('#shop-close');
await delay(180);
await returnVisit('zhou-qing', '木纹与掌纹', 'npc-return-zhou-qing.png');
if (!(await chapterHas('conversation:zhou-palm'))) throw new Error('Zhou Qing return conversation was not saved');
await interactFirst('family-courtyard');
await returnVisit('family-courtyard', '谁也没有少吃一口', 'npc-return-family.png');
if (!(await chapterHas('conversation:family-first-night'))) throw new Error('Family return conversation was not saved');

await navigate('wharf');
await interactFirst('zhaozhen');
await returnVisit('zhaozhen', '先问不会说谎的东西', 'npc-return-zhao-wharf.png');
if (!(await chapterHas('conversation:zhao-casecraft'))) throw new Error('Wharf Zhao conversation was not saved');

await navigate('prison');
await interactFirst('zhaozhen');
await returnVisit('zhaozhen', '别先相信最像答案的答案', 'npc-return-zhao-prison.png');
if (!(await chapterHas('conversation:zhao-empty-cart'))) throw new Error('Prison Zhao conversation was not saved');

const profile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1'))`);
const milestones = ['prisoner-hand-memory', 'wan-niang-family-roof', 'timber-origin-mark', 'zhou-palm-observation', 'family-first-night-talk', 'zhao-casecraft-talk', 'zhao-empty-cart-talk'];
const failures = [];
for (const milestone of milestones) if (!profile.milestones?.includes(milestone)) failures.push(`missing ${milestone}`);
if ((profile.inventory?.['timber-origin-rubbing'] ?? 0) < 1) failures.push('Timber origin rubbing missing');
for (const familyId of ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya']) if ((profile.bonds?.[familyId] ?? 0) < 4) failures.push(`${familyId} settlement bond reward missing`);
if ((profile.bonds?.['zhou-qing'] ?? 0) < 3) failures.push('Zhou Qing bond reward missing');
if ((profile.bonds?.['zhao-zhen'] ?? 0) < 3) failures.push('Zhao Zhen bond rewards missing');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = { passed: failures.length === 0, milestones, bonds: profile.bonds, runtimeErrors, failures };
await writeFile(`${outputDir}/npc-return-dialogues.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
