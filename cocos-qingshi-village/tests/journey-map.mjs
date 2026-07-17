import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9296);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4234/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 50; attempt += 1) {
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
const waitFor = async (expression, label, timeout = 24000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const capture = async (name) => {
  await delay(350);
  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(image.data, 'base64'));
};
const openJourney = async () => {
  await evaluate(`(() => {
    ['chapter-cinematic','camp-panel','battle-screen','shop-panel','chapter-complete-panel','story-map','story-choice-panel'].forEach((id) => { const node = document.getElementById(id); if (node) node.hidden = true; });
    document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'journey' } }));
    return true;
  })()`);
  await waitFor(`document.querySelector('[data-rpg-tab="journey"]')?.classList.contains('active') && document.querySelectorAll('[data-journey-node]').length === 9`, 'journey menu');
};
const inspect = () => evaluate(`(() => ({
  phase: document.querySelector('.journey-page')?.dataset.phase ?? '',
  states: [...document.querySelectorAll('[data-journey-node]')].map((node) => node.dataset.state),
  currentTitles: [...document.querySelectorAll('.journey-node.current > strong')].map((node) => node.textContent),
  nextTitles: [...document.querySelectorAll('.journey-node.next > strong')].map((node) => node.textContent),
  summary: document.querySelector('.journey-summary')?.textContent?.replace(/\\s+/g, ' ').trim() ?? '',
  foundTraces: [...document.querySelectorAll('.journey-traces em.found')].map((node) => node.textContent?.trim()),
  progress: document.querySelector('.journey-route')?.style.getPropertyValue('--journey-progress') ?? '',
}))()`);
const closeMenu = () => evaluate(`document.getElementById('rpg-menu-close')?.click(); true`);
const navigate = async (phase) => {
  await send('Page.navigate', { url: `${baseUrl}?qa=${phase}` });
  await waitFor(`document.readyState === 'complete' && JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === ${JSON.stringify(phase)}`, `${phase} checkpoint`);
  await delay(650);
  await openJourney();
  return inspect();
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.readyState === 'complete' && document.querySelector('[data-rpg-tab="journey"]')`, 'initial game');

const expectations = [
  ['village', 0, '青石村'],
  ['dream', 2, '押送营地'],
  ['forest', 3, '密林夜袭'],
  ['luoyang-city', 5, '周记木行'],
  ['wharf', 6, '赈粮暗仓'],
  ['prison', 7, '空囚车'],
];
const phases = {};
for (const [phase, currentIndex, title] of expectations) {
  if (Object.keys(phases).length) await closeMenu();
  const state = await navigate(phase);
  phases[phase] = state;
  if (state.states.length !== 9 || state.states[currentIndex] !== 'current') throw new Error(`${phase} current node mismatch: ${JSON.stringify(state)}`);
  if (state.currentTitles.length !== 1 || state.currentTitles[0] !== title) throw new Error(`${phase} current title mismatch: ${JSON.stringify(state)}`);
  if (!state.states.slice(0, currentIndex).every((entry) => entry === 'visited')) throw new Error(`${phase} visited route mismatch: ${JSON.stringify(state.states)}`);
  if (!state.states.slice(currentIndex + 1).every((entry) => entry === 'locked')) throw new Error(`${phase} locked route mismatch: ${JSON.stringify(state.states)}`);
  if (!state.summary.includes(title)) throw new Error(`${phase} summary missing current location: ${state.summary}`);
  if (phase === 'prison' && !state.summary.includes('嵩山少林')) throw new Error(`Prison destination should point to Shaolin: ${state.summary}`);
  if (phase === 'luoyang-city') {
    await evaluate(`document.querySelector('.journey-scroll').scrollLeft = 940; true`);
    await capture('journey-map-luoyang.png');
  }
}

await closeMenu();
const complete = await navigate('complete');
phases.complete = complete;
if (!complete.states.slice(0, 8).every((entry) => entry === 'visited') || complete.states[8] !== 'next') throw new Error(`Complete route mismatch: ${JSON.stringify(complete)}`);
if (complete.currentTitles.length !== 0 || complete.nextTitles[0] !== '嵩山少林') throw new Error(`Complete destination mismatch: ${JSON.stringify(complete)}`);
if (!complete.summary.includes('洛阳 · 启程前夜') || !complete.summary.includes('嵩山少林')) throw new Error(`Complete summary mismatch: ${complete.summary}`);
if (!complete.foundTraces.includes('✓ 囚车留字')) throw new Error(`Prison evidence trace missing: ${JSON.stringify(complete.foundTraces)}`);
await evaluate(`window.scrollTo(0, 0); document.documentElement.scrollLeft = 0; document.body.scrollLeft = 0; document.querySelector('.journey-scroll').scrollLeft = 1320; true`);
await capture('journey-map-complete.png');

const failures = [];
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, phases, runtimeErrors, failures };
await writeFile(`${outputDir}/journey-map.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
