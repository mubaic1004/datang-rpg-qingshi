import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9297);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4235/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 50; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=village&battleTest=story&combatTest=bleed&bondTest=family`)}`, { method: 'PUT' });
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
const waitFor = async (expression, label, timeout = 26000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const capture = async (name) => {
  await delay(250);
  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(image.data, 'base64'));
};
const battleState = () => evaluate(`(() => ({
  scenario: document.getElementById('battle-screen')?.dataset.scenario ?? '',
  heroHp: document.getElementById('hero-hp-text')?.textContent ?? '',
  heroQi: document.getElementById('hero-qi-text')?.textContent ?? '',
  heroState: document.getElementById('hero-state')?.textContent ?? '',
  firstHp: document.getElementById('heigou-hp')?.style.width ?? '',
  secondHp: document.getElementById('masan-hp')?.style.width ?? '',
  firstStatus: document.getElementById('heigou-status')?.textContent ?? '',
  secondStatus: document.getElementById('masan-status')?.textContent ?? '',
  assistText: document.querySelector('[data-command="assist"] span')?.textContent?.replace(/\\s+/g, ' ').trim() ?? '',
  assistDisabled: document.querySelector('[data-command="assist"]')?.disabled ?? true,
  banner: document.getElementById('bond-assist-title')?.textContent ?? '',
  bannerCopy: document.getElementById('bond-assist-copy')?.textContent ?? '',
}))()`);
const prepareBattle = async () => {
  await waitFor(`document.getElementById('battle-screen')?.hidden === false && document.getElementById('battle-tutorial')?.hidden === false`, 'battle tutorial');
  await click('#battle-tutorial button');
  await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'player command');
  await delay(1450);
};
const navigate = async (query) => {
  await evaluate(`location.href = ${JSON.stringify(`${baseUrl}?${query}`)}; true`);
  await prepareBattle();
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.readyState === 'complete' && document.getElementById('battle-screen')`, 'initial game');
const originalProfileJson = await evaluate(`localStorage.getItem('datang-rpg-profile-v1')`);
const originalSpeed = await evaluate(`localStorage.getItem('datang-rpg-battle-speed-v1')`);
await evaluate(`localStorage.setItem('datang-rpg-battle-speed-v1', '2'); document.dispatchEvent(new CustomEvent('datang:battle-speed-setting', { detail: { speed: 2 } })); true`);
await prepareBattle();

// Family support: wait until the deterministic bleed strike lands, then heal
// and clear the status through the visible assist command.
const familyBefore = await battleState();
if (!familyBefore.heroState.includes('流血')) throw new Error(`Family setup did not produce bleed: ${JSON.stringify(familyBefore)}`);
await click('[data-command="assist"]');
await waitFor(`document.getElementById('assist-picker')?.hidden === false && !document.querySelector('[data-battle-assist="family"]')?.disabled`, 'family assist picker');
await click('[data-battle-assist="family"]');
await waitFor(`document.getElementById('bond-assist-title')?.textContent?.includes('一声牵挂')`, 'family assist result');
const familyAfter = await battleState();
if (familyAfter.heroState.includes('流血') || familyAfter.heroState.includes('迟滞')) throw new Error(`Family assist did not cleanse status: ${JSON.stringify(familyAfter)}`);
if (Number(familyAfter.heroHp.split('/')[0]) <= Number(familyBefore.heroHp.split('/')[0])) throw new Error(`Family assist did not heal: ${JSON.stringify({ familyBefore, familyAfter })}`);
await capture('active-assist-family.png');

// Zhao support: patrol battle exposes his all-target strike and action delay.
await navigate('qa=forest&battleTest=patrol&combatTest=block&bondTest=catcher');
const zhaoBefore = await battleState();
await click('[data-command="assist"]');
await waitFor(`document.getElementById('assist-picker')?.hidden === false && !document.querySelector('[data-battle-assist="zhao"]')?.disabled`, 'Zhao assist picker');
await click('[data-battle-assist="zhao"]');
await waitFor(`document.getElementById('bond-assist-title')?.textContent?.includes('横刀破阵')`, 'Zhao assist result');
const zhaoAfter = await battleState();
if (parseFloat(zhaoAfter.firstHp) >= parseFloat(zhaoBefore.firstHp) || parseFloat(zhaoAfter.secondHp) >= parseFloat(zhaoBefore.secondHp)) throw new Error(`Zhao assist did not damage both enemies: ${JSON.stringify({ zhaoBefore, zhaoAfter })}`);
if (!zhaoAfter.firstStatus.includes('破势') || !zhaoAfter.secondStatus.includes('破势')) throw new Error(`Zhao assist did not break both enemies: ${JSON.stringify(zhaoAfter)}`);
await capture('active-assist-zhao.png');

// Zhou support: lower persisted qi, then verify recovery, enemy break, shared
// cooldown, and one-use-per-battle after a normal action clears the cooldown.
await evaluate(`(() => { const profile = JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}'); profile.qi = 1; profile.bonds = { ...(profile.bonds || {}), 'zhou-qing': 4 }; localStorage.setItem('datang-rpg-profile-v1', JSON.stringify(profile)); return true; })()`);
await navigate('battleTest=training&combatTest=block&bondTest=guide');
const zhouBefore = await battleState();
await click('[data-command="assist"]');
await waitFor(`document.getElementById('assist-picker')?.hidden === false && !document.querySelector('[data-battle-assist="zhou"]')?.disabled`, 'Zhou assist picker');
await capture('active-assist-picker.png');
await click('[data-battle-assist="zhou"]');
await waitFor(`document.getElementById('bond-assist-title')?.textContent?.includes('点破虚实')`, 'Zhou assist result');
const zhouAfter = await battleState();
if (Number(zhouAfter.heroQi.split('/')[0]) <= Number(zhouBefore.heroQi.split('/')[0])) throw new Error(`Zhou assist did not restore qi: ${JSON.stringify({ zhouBefore, zhouAfter })}`);
if (!zhouAfter.firstStatus.includes('破势') || !zhouAfter.secondStatus.includes('破势')) throw new Error(`Zhou assist did not expose both enemies: ${JSON.stringify(zhouAfter)}`);
await capture('active-assist-zhou.png');
await waitFor(`document.getElementById('battle-commands')?.hidden === false && document.querySelector('[data-command="assist"]')?.disabled && document.querySelector('[data-command="assist"] span')?.textContent?.includes('冷却')`, 'assist cooldown');
const cooldownState = await battleState();
await click('[data-command="defend"]');
await waitFor(`document.getElementById('battle-commands')?.hidden === false && !document.querySelector('[data-command="assist"]')?.disabled`, 'cooldown cleared');
await click('[data-command="assist"]');
await waitFor(`document.getElementById('assist-picker')?.hidden === false`, 'assist picker after cooldown');
const zhouUsed = await evaluate(`({ disabled: document.querySelector('[data-battle-assist="zhou"]')?.disabled ?? false, text: document.querySelector('[data-battle-assist="zhou"] em')?.textContent ?? '' })`);
if (!zhouUsed.disabled || !zhouUsed.text.includes('本场已经发动')) throw new Error(`Zhou assist was not limited to once per battle: ${JSON.stringify(zhouUsed)}`);

const failures = [];
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, family: { before: familyBefore, after: familyAfter }, zhao: { before: zhaoBefore, after: zhaoAfter }, zhou: { before: zhouBefore, after: zhouAfter, cooldown: cooldownState, used: zhouUsed }, runtimeErrors, failures };
await evaluate(`(() => { const profile = ${JSON.stringify(originalProfileJson)}; const speed = ${JSON.stringify(originalSpeed)}; if (profile === null) localStorage.removeItem('datang-rpg-profile-v1'); else localStorage.setItem('datang-rpg-profile-v1', profile); if (speed === null) localStorage.removeItem('datang-rpg-battle-speed-v1'); else localStorage.setItem('datang-rpg-battle-speed-v1', speed); return true; })()`);
await writeFile(`${outputDir}/active-assists.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
if (!report.passed) process.exitCode = 1;
