const cdpPort = Number(process.argv[2] ?? 9343);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}

const created = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=dream&campPreludeTest=1`)}`, { method: 'PUT' });
if (!created.ok) throw new Error(`Could not create CDP target: ${created.status}`);
const target = await created.json();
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
    message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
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
    await delay(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent === '最后一圈火'`, 'camp night opening');
const opening = await evaluate(`({
  title: document.getElementById('cinematic-title')?.textContent,
  body: document.getElementById('cinematic-copy')?.textContent,
  tone: document.getElementById('chapter-cinematic')?.dataset.tone,
})`);
await evaluate(`document.getElementById('cinematic-next')?.click(); true`);
await waitFor(`document.getElementById('cinematic-title')?.textContent === '藏起来的半块饼'`, 'family beat');
const family = await evaluate(`document.getElementById('cinematic-copy')?.textContent ?? ''`);
await evaluate(`document.getElementById('cinematic-skip')?.click(); true`);
await waitFor(`document.getElementById('cinematic-title')?.textContent === '高热'`, 'dream handoff');
const persisted = await evaluate(`(() => {
  const save = JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1'));
  const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1'));
  return {
    phase: save.phase,
    action: save.mapActions.includes('story:camp-night-prelude'),
    milestone: profile.milestones.includes('camp-night-watch'),
  };
})()`);

await send('Page.navigate', { url: `${baseUrl}?continue=1` });
await waitFor(`document.readyState === 'complete' && document.getElementById('cinematic-title')?.textContent === '高热'`, 'reload directly into dream', 30000);
const replayedPrelude = await evaluate(`document.getElementById('cinematic-title')?.textContent === '最后一圈火'`);
const failures = [];
if (opening.tone !== 'night' || !opening.body.includes('四项杂务')) failures.push('wrong camp night opening');
if (!family.includes('半块饼')) failures.push('family choice consequence missing');
if (persisted.phase !== 'dream' || !persisted.action || !persisted.milestone) failures.push('camp night persistence missing');
if (replayedPrelude) failures.push('completed prelude replayed after reload');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, opening, family, persisted, replayedPrelude, runtimeErrors, failures };
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
