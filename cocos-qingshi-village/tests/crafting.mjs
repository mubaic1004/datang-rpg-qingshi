import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9261);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4207/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break; } catch {}
  await delay(250);
}
const response = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`${baseUrl}?qa=luoyang-city`)}`, { method: 'PUT' });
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
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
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
const waitFor = async (expression, label, timeout = 20000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const profile = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`location.protocol === 'http:'`, 'game page');
await waitFor(`localStorage.getItem('datang-rpg-profile-v1') !== null`, 'RPG profile');
await waitFor(`document.getElementById('story-map')?.hidden === false`, 'Luoyang exploration');
await evaluate(`(() => {
  const value = JSON.parse(localStorage.getItem('datang-rpg-profile-v1'));
  value.inventory = { ...(value.inventory || {}), 'wild-mugwort': 2, 'hardwood-offcut': 3, 'black-tassel': 1 };
  value.milestones = Array.from(new Set([...(value.milestones || []), 'camp-lost-pouch', 'timber-workshop', 'luoyang-clinic', 'black-tassel-clue']));
  value.crafting = {};
  value.equipment.accessory = null;
  localStorage.setItem('datang-rpg-profile-v1', JSON.stringify(value));
  document.dispatchEvent(new CustomEvent('datang:rpg-updated'));
  document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'crafting' } }));
  return true;
})()`);
await waitFor(`document.querySelectorAll('.crafting-grid article').length === 4`, 'crafting menu');

await click('[data-craft-recipe="field-salve"]');
let afterMedicine = await profile();
if (afterMedicine.inventory['wild-mugwort'] || afterMedicine.inventory['field-salve'] !== 1 || afterMedicine.crafting['field-salve'] !== 1) throw new Error(`Medicine crafting failed: ${JSON.stringify(afterMedicine)}`);
if (!(await evaluate(`document.querySelector('[data-craft-recipe="field-salve"]')?.disabled`))) throw new Error('Insufficient-material state was not disabled.');

await click('[data-craft-recipe="wooden-armguard"]');
await click('[data-craft-recipe="black-thread-bracer"]');
const afterCrafting = await profile();
if (afterCrafting.inventory['hardwood-offcut'] || afterCrafting.inventory['black-tassel']) throw new Error(`Materials were not consumed: ${JSON.stringify(afterCrafting.inventory)}`);
if (afterCrafting.inventory['wooden-armguard'] !== 1 || afterCrafting.inventory['black-thread-bracer'] !== 1) throw new Error(`Equipment crafting failed: ${JSON.stringify(afterCrafting.inventory)}`);

const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(`${outputDir}/crafting.png`, Buffer.from(capture.data, 'base64'));
await click('[data-rpg-tab="equipment"]');
await click('[data-equip-item="black-thread-bracer"]');
const equipped = await profile();
if (equipped.equipment.accessory !== 'black-thread-bracer') throw new Error(`Crafted equipment could not be equipped: ${JSON.stringify(equipped.equipment)}`);

await click('[data-rpg-tab="save"]');
await click('[data-save-slot="0"]');
const persisted = await evaluate(`(() => {
  const slot = JSON.parse(localStorage.getItem('datang-rpg-save-slots-v1') || '[]')[0];
  if (!slot) return null;
  const value = JSON.parse(slot.profile);
  return { crafting: value.crafting, inventory: value.inventory, equipment: value.equipment };
})()`);
if (persisted?.crafting?.['black-thread-bracer'] !== 1 || persisted?.equipment?.accessory !== 'black-thread-bracer') throw new Error(`Crafting missing from manual save: ${JSON.stringify(persisted)}`);
if (runtimeErrors.length) throw new Error(`Runtime errors: ${runtimeErrors.join('; ')}`);

const report = { afterMedicine: { inventory: afterMedicine.inventory, crafting: afterMedicine.crafting }, afterCrafting: { inventory: afterCrafting.inventory, crafting: afterCrafting.crafting }, equipped: equipped.equipment, persisted, runtimeErrors, screenshot: `${outputDir}/crafting.png` };
await writeFile(`${outputDir}/crafting.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id });
socket.close();
