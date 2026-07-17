import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9353);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=dream`)}`, { method: 'PUT' });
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
const advanceTo = async (title, maximum = 15) => {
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
await waitFor(`document.getElementById('cinematic-title')?.textContent === '高热'`, 'snow dream opening');
await advanceTo('沉肩，收肘，守住中门');
const automaticForm = await evaluate(`({
  title: document.getElementById('cinematic-title')?.textContent ?? '',
  action: document.getElementById('cinematic-next')?.textContent ?? '',
  qteHidden: document.getElementById('cinematic-qte')?.hidden === true,
  qteClass: document.getElementById('chapter-cinematic')?.classList.contains('qte') ?? false,
})`);
await capture('dream-automatic-form.png');
await advanceTo('无相推山');
const firstForm = await evaluate(`({
  action: document.getElementById('cinematic-next')?.textContent ?? '',
  body: document.getElementById('cinematic-copy')?.textContent ?? '',
  beat: document.getElementById('chapter-cinematic')?.dataset.beat ?? '',
})`);
await click('#cinematic-skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'morning' && document.getElementById('cinematic-title')?.textContent === '雪停在睁眼以前'`, 'morning handoff');
await advanceTo('你在梦里出过一掌');
await capture('morning-dream-reaction.png');

// A morning interruption must restore the morning sequence itself, not replay
// the dream and not jump directly to the escort map.
await evaluate(`(() => { const url = new URL(location.href); url.searchParams.delete('qa'); url.searchParams.set('combatTest', 'morning'); history.replaceState({}, '', url); window.setTimeout(() => location.reload(), 20); return true; })()`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'morning' && document.getElementById('cinematic-title')?.textContent === '雪停在睁眼以前'`, 'restored morning checkpoint');
await click('#cinematic-skip');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'escort' && document.getElementById('story-map')?.hidden === false`, 'escort map after morning');
const state = await evaluate(`(() => ({
  save: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'),
  profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'),
  skillText: document.getElementById('skill-list')?.textContent ?? '',
}))()`);

const failures = [];
if (!automaticForm.action.includes('不可操作') || !automaticForm.qteHidden || automaticForm.qteClass) failures.push(`dream form was not a non-interactive demonstration: ${JSON.stringify(automaticForm)}`);
if (!firstForm.action.includes('第一式') || !firstForm.body.includes('雪幕') || firstForm.beat !== 'impact') failures.push(`first form presentation incomplete: ${JSON.stringify(firstForm)}`);
if (!state.save.mapActions?.includes('story:dream-first-form') || !state.profile.milestones?.includes('dream-first-form')) failures.push('dream story persistence missing');
if (!state.save.mapActions?.includes('story:morning-departure') || !state.profile.milestones?.includes('escort-morning-departure')) failures.push('morning story persistence missing');
if (!state.skillText.includes('大悲掌')) failures.push('great compassion palm not visible after dream');
if (state.save.phase !== 'escort' || state.save.checkpoint !== '洛阳道·押送同行') failures.push(`wrong escort handoff: ${state.save.phase} / ${state.save.checkpoint}`);
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = {
  passed: failures.length === 0,
  automaticForm,
  firstForm,
  phase: state.save.phase,
  checkpoint: state.save.checkpoint,
  dreamAction: state.save.mapActions?.includes('story:dream-first-form'),
  morningAction: state.save.mapActions?.includes('story:morning-departure'),
  skillText: state.skillText,
  runtimeErrors,
  failures,
};
await writeFile(`${outputDir}/dream-morning-bridge.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
