import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9356);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=epilogue`)}`, { method: 'PUT' });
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
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'epilogue' && document.getElementById('cinematic-title')?.textContent === '更鼓后的洛阳'`, 'epilogue opening');
await advanceTo('人不能只守着屋檐活');
const familyDecision = await evaluate(`document.getElementById('cinematic-copy')?.textContent ?? ''`);
await capture('epilogue-family-decision.png');
await advanceTo('我正好走嵩山木路');
const zhouRoute = await evaluate(`document.getElementById('cinematic-copy')?.textContent ?? ''`);
await capture('epilogue-zhou-songshan-route.png');

// Interrupt after the route is offered and prove the epilogue restores from
// its own beginning instead of jumping to the rating panel.
await evaluate(`(() => { const url = new URL(location.href); url.searchParams.delete('qa'); url.searchParams.set('combatTest', 'epilogue'); history.replaceState({}, '', url); window.setTimeout(() => location.reload(), 20); return true; })()`);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'epilogue' && document.getElementById('cinematic-title')?.textContent === '更鼓后的洛阳'`, 'restored epilogue checkpoint');
await advanceTo('夜风里的邀约');
await capture('epilogue-prisoner-invitation.png');
await click('#cinematic-skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'complete' && document.getElementById('cinematic-title')?.textContent?.includes('青石村 · 评级')`, 'rating after epilogue');
const completed = await evaluate(`(() => ({
  save: JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}'),
  profile: JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'),
  ratingTitle: document.getElementById('cinematic-title')?.textContent ?? '',
}))()`);
await click('#cinematic-skip');
await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`, 'chapter result panel');

// Replaying a saved epilogue must not duplicate Zhou Qing bond or experience.
await evaluate(`(() => { const key = 'datang-rpg-chapter-one-v1'; const save = JSON.parse(localStorage.getItem(key)); save.phase = 'epilogue'; save.checkpoint = '洛阳·周记木行破晓'; localStorage.setItem(key, JSON.stringify(save)); location.reload(); return true; })()`);
await waitFor(`document.getElementById('cinematic-title')?.textContent === '更鼓后的洛阳'`, 'epilogue replay');
await click('#cinematic-skip');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}').phase === 'complete'`, 'complete after epilogue replay');
const replayProfile = await evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);

const failures = [];
if (!familyDecision.includes('不是为了把你拴在院里') || !familyDecision.includes('弄明白自己是谁')) failures.push('family did not meaningfully release Da Niu to seek his past');
if (!zhouRoute.includes('路引') || !zhouRoute.includes('工钱照算') || !zhouRoute.includes('少林山门')) failures.push('Zhou Qing route lacks a practical travel arrangement');
if (!completed.save.mapActions?.includes('story:chapter-one-epilogue') || !completed.profile.milestones?.includes('chapter-one-road-to-songshan')) failures.push('epilogue persistence missing');
if ((completed.profile.bonds?.['zhou-qing'] ?? 0) !== 1) failures.push(`unexpected Zhou Qing epilogue bond: ${completed.profile.bonds?.['zhou-qing']}`);
if ((replayProfile.bonds?.['zhou-qing'] ?? 0) !== 1) failures.push(`epilogue reward duplicated on replay: ${replayProfile.bonds?.['zhou-qing']}`);
if (!completed.ratingTitle.includes('青石村 · 评级')) failures.push('rating did not remain separate from story epilogue');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join('; ')}`);

const report = {
  passed: failures.length === 0,
  familyDecision,
  zhouRoute,
  phase: completed.save.phase,
  checkpoint: completed.save.checkpoint,
  action: completed.save.mapActions?.includes('story:chapter-one-epilogue'),
  milestone: completed.profile.milestones?.includes('chapter-one-road-to-songshan'),
  zhouBond: completed.profile.bonds?.['zhou-qing'] ?? 0,
  replayBond: replayProfile.bonds?.['zhou-qing'] ?? 0,
  ratingTitle: completed.ratingTitle,
  runtimeErrors,
  failures,
};
await writeFile(`${outputDir}/chapter-epilogue.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (failures.length) process.exitCode = 1;
