import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9254);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? '.';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break;
  } catch {}
  await delay(500);
}

const targetUrl = `${baseUrl}?qa=complete&clueTest=full`;
const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
if (!targetResponse.ok) throw new Error(`Could not create CDP target: ${targetResponse.status}`);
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
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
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
const waitFor = async (expression, timeout = 24000, label = expression) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(180);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = async (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const profile = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);
const slots = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]')`);
const screenshot = async (name) => {
  await delay(500);
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(result.data, 'base64'));
};
const openMenu = async (tab) => {
  await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: '${tab}' } })); true`);
  await waitFor(`document.getElementById('rpg-menu')?.hidden === false && document.querySelector('[data-rpg-tab="${tab}"]')?.classList.contains('active')`, 5000, `RPG tab ${tab}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.readyState === 'complete' && document.getElementById('chapter-cinematic')?.hidden === false`, 30000, 'chapter completion cinematic');
await click('#cinematic-skip');
await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`, 5000, 'chapter completion panel');
await evaluate(`(() => {
  const key = 'datang-rpg-profile-v1';
  const data = JSON.parse(localStorage.getItem(key) || '{}');
  data.inventory ??= {};
  delete data.inventory['wooden-staff'];
  data.equipment ??= {};
  data.equipment.weapon = null;
  data.refinement ??= {};
  delete data.refinement['wooden-staff'];
  data.milestones = (data.milestones || []).filter((id) => !['relief-route-deduced', 'relief-chain-deduced', 'prisoner-ambush-deduced', 'prisoner-inside-help-deduced'].includes(id));
  data.money = Math.max(80, data.money || 0);
  localStorage.setItem(key, JSON.stringify(data));
  localStorage.removeItem('datang-rpg-save-slots-v1');
  document.dispatchEvent(new CustomEvent('datang:rpg-updated'));
  return true;
})()`);

// Open a shop through the same second-interaction event used by the Luoyang
// map, buy a weapon, and verify money/inventory updates.
await evaluate(`document.dispatchEvent(new CustomEvent('datang:story-map-interaction', { detail: { map: 'luoyang-city', action: 'timber-shop', firstCompletion: false } })); true`);
await waitFor(`document.getElementById('shop-panel')?.hidden === false`, 5000, 'timber shop');
const moneyBeforeBuy = (await profile()).money;
await click('[data-shop-buy="wooden-staff"]');
const bought = await profile();
if ((bought.inventory?.['wooden-staff'] ?? 0) !== 1 || bought.money !== moneyBeforeBuy - 28) throw new Error(`Shop purchase failed: ${JSON.stringify(bought)}`);
await click('#shop-close');

// Equipment now supports a complete equip -> unequip -> equip loop.
await openMenu('equipment');
await click('[data-equip-item="wooden-staff"]');
let equipped = await profile();
if (equipped.equipment?.weapon !== 'wooden-staff') throw new Error('Weapon did not equip');
const baseAttack = equipped.baseAttack;
const equippedAttack = baseAttack + 4;
if (!await evaluate(`document.getElementById('rpg-menu-content')?.textContent?.includes('攻 ${equippedAttack}')`)) throw new Error(`Derived attack did not update after equipping; expected ${equippedAttack}`);
await screenshot('rpg-systems-equipment.png');
await click('[data-unequip-slot="weapon"]');
equipped = await profile();
if (equipped.equipment?.weapon !== null) throw new Error('Weapon did not unequip');
if (!await evaluate(`document.getElementById('rpg-menu-content')?.textContent?.includes('攻 ${baseAttack}')`)) throw new Error(`Derived attack did not return to base ${baseAttack} after unequipping`);
await click('[data-equip-item="wooden-staff"]');

// Resolve both two-stage investigations using the visible deduction buttons.
await click('[data-rpg-tab="clues"]');
for (const deduction of ['relief-route', 'relief-chain', 'prisoner-ambush', 'prisoner-inside-help']) {
  await waitFor(`document.querySelector('[data-deduction="${deduction}"]') && !document.querySelector('[data-deduction="${deduction}"]').disabled`, 5000, `deduction ${deduction}`);
  await click(`[data-deduction="${deduction}"]`);
  await delay(120);
}
const deduced = await profile();
const deductionMilestones = ['relief-route-deduced', 'relief-chain-deduced', 'prisoner-ambush-deduced', 'prisoner-inside-help-deduced'];
if (!deductionMilestones.every((id) => deduced.milestones?.includes(id))) throw new Error('Not all deductions were persisted');
await screenshot('rpg-systems-clues.png');

// Save the equipped weapon and deductions, mutate the live profile by selling
// the weapon, then restore the slot through the actual menu and page reload.
await click('[data-rpg-tab="save"]');
await click('[data-save-slot="0"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]')[0] != null`, 3000, 'manual save slot');
const savedProfile = await profile();
await click('#rpg-menu-close');

await evaluate(`document.dispatchEvent(new CustomEvent('datang:story-map-interaction', { detail: { map: 'luoyang-city', action: 'timber-shop', firstCompletion: false } })); true`);
await waitFor(`document.getElementById('shop-panel')?.hidden === false`, 5000, 'shop for selling');
await click('[data-shop-tab="sell"]');
await click('[data-shop-sell="wooden-staff"]');
const sold = await profile();
if ((sold.inventory?.['wooden-staff'] ?? 0) !== 0 || sold.equipment?.weapon !== null || sold.money <= savedProfile.money) throw new Error('Selling equipped final copy did not unequip and pay correctly');
await click('#shop-close');

await openMenu('save');
await evaluate(`(() => { window.confirm = () => true; const url = new URL(location.href); url.searchParams.delete('qa'); url.searchParams.delete('clueTest'); history.replaceState({}, '', url); return true; })()`);
await click('[data-load-slot="0"]');
await waitFor(`document.readyState === 'complete' && document.getElementById('chapter-cinematic')?.hidden === false`, 30000, 'manual slot reload');
await click('#cinematic-skip');
await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`, 5000, 'restored chapter panel');
const restored = await profile();
if (restored.money !== savedProfile.money || restored.equipment?.weapon !== 'wooden-staff' || (restored.inventory?.['wooden-staff'] ?? 0) !== 1) throw new Error('Manual slot did not restore money, inventory, and equipment');
if (!deductionMilestones.every((id) => restored.milestones?.includes(id))) throw new Error('Manual slot did not restore deductions');

// Deleting the restored slot closes the manual-save lifecycle.
await openMenu('save');
await evaluate(`window.confirm = () => true; true`);
await click('[data-delete-slot="0"]');
await delay(120);
const slotsAfterDelete = await slots();
if (slotsAfterDelete[0] != null) throw new Error('Manual save slot was not deleted');
await screenshot('rpg-systems-save-restored.png');

const failures = [];
if (runtimeErrors.length) failures.push(...runtimeErrors);
const report = {
  passed: failures.length === 0,
  failures,
  purchase: { moneyBefore: moneyBeforeBuy, moneyAfter: bought.money },
  equipment: { equippedAttack, unequippedAttack: baseAttack, restoredWeapon: restored.equipment?.weapon },
  deductions: deductionMilestones.filter((id) => restored.milestones?.includes(id)),
  save: { restoredMoney: restored.money, slotDeleted: slotsAfterDelete[0] == null },
  runtimeErrors,
};
await writeFile(`${outputDir}/rpg-systems.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
