import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9302);
const base = process.argv[3] ?? 'http://127.0.0.1:4237/';
const out = process.argv[4] ?? '.';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
for (let i = 0; i < 40; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {} await delay(500); }

const created = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${base}?freshFlowTest=1&battleTest=patrol&combatTest=victory`)}`, { method: 'PUT' });
if (!created.ok) throw new Error('Could not create CDP target');
const target = await created.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });

let callId = 0;
const pending = new Map();
const runtimeErrors = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) { const callback = pending.get(message.id); if (!callback) return; pending.delete(message.id); message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result); return; }
  if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++callId; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
const waitFor = async (expression, label, timeout = 20000) => { const started = Date.now(); while (Date.now() - started < timeout) { if (await evaluate(expression)) return; await delay(160); } throw new Error(`Timed out waiting for ${label}`); };
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const profile = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);
const screenshot = async (name) => { const result = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}`, Buffer.from(result.data, 'base64')); };

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
const winBattle = async () => {
  await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 'battle screen', 30000);
  if (await evaluate(`document.getElementById('battle-tutorial')?.hidden === false`)) await click('#battle-tutorial button');
  for (let turn = 0; turn < 4; turn += 1) {
    await waitFor(`document.getElementById('battle-result')?.hidden === false || document.getElementById('battle-commands')?.hidden === false`, 'command or result');
    if (await evaluate(`document.getElementById('battle-result')?.hidden === false`)) break;
    await click('[data-command="attack"]');
    await waitFor(`document.getElementById('target-picker')?.hidden === false`, 'target picker');
    const enemy = await evaluate(`document.getElementById('actor-heigou')?.classList.contains('dead') ? 'masan' : 'heigou'`);
    await click(`[data-target="${enemy}"]`);
  }
  await waitFor(`document.getElementById('battle-result')?.hidden === false && document.getElementById('result-spoils')?.hidden === false`, 'spoil choice');
};

await winBattle();
if (!await evaluate(`document.getElementById('result-primary')?.disabled`)) throw new Error('Patrol result was not gated by spoil choice');
await screenshot('battle-spoils-patrol.png');
await click('[data-spoil-choice="investigate"]');
const patrol = await profile();
if (!patrol.milestones?.includes('battle-spoils-patrol-investigate') || (patrol.inventory?.['tempering-iron-sand'] ?? 0) < 1 || (patrol.inventory?.['black-feather-token'] ?? 0) < 1) throw new Error('Patrol investigation rewards missing');

await send('Page.navigate', { url: `${base}?qa=wharf&battleTest=bounty&combatTest=victory` });
await waitFor(`document.readyState === 'complete'`, 'bounty reload', 30000);
await winBattle();
const bondBefore = (await profile()).bonds?.['zhao-zhen'] ?? 0;
await screenshot('battle-spoils-bounty.png');
await click('[data-spoil-choice="relief"]');
const bounty = await profile();
if (!bounty.milestones?.includes('battle-spoils-bounty-relief') || (bounty.bonds?.['zhao-zhen'] ?? 0) !== Math.min(10, bondBefore + 2) || (bounty.inventory?.['healing-herb'] ?? 0) < 2) throw new Error('Bounty relief rewards missing');
if (await evaluate(`document.getElementById('result-primary')?.disabled || document.getElementById('result-spoils')?.hidden === false`)) throw new Error('Result did not unlock after spoil choice');

const report = { passed: runtimeErrors.length === 0, patrol: { choice: 'investigate', ironSand: patrol.inventory?.['tempering-iron-sand'], blackFeather: patrol.inventory?.['black-feather-token'] }, bounty: { choice: 'relief', bondBefore, bondAfter: bounty.bonds?.['zhao-zhen'], herbs: bounty.inventory?.['healing-herb'] }, runtimeErrors };
await writeFile(`${out}/battle-spoils.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
