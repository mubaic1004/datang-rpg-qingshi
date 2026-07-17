import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9250);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? '.';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 30; attempt += 1) {
  try {
    const version = await fetch(`http://127.0.0.1:${port}/json/version`);
    if (version.ok) break;
  } catch {}
  await delay(500);
}

const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`, { method: 'PUT' });
if (!targetResponse.ok) throw new Error(`Could not create CDP target: ${targetResponse.status}`);
const target = await targetResponse.json();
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
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
});

const send = (method, params = {}) => new Promise((resolve, reject) => {
  const callId = ++id;
  pending.set(callId, { resolve, reject });
  socket.send(JSON.stringify({ id: callId, method, params }));
});
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return result.result.value;
};
const key = async (type, value, code, keyCode) => {
  await send('Input.dispatchKeyEvent', {
    type: type === 'keyDown' ? 'rawKeyDown' : 'keyUp',
    key: value,
    code,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  });
};
const screenshot = async (name) => {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(result.data, 'base64'));
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Page.bringToFront');
await delay(14000);
await evaluate(`localStorage.removeItem('datang-rpg-qingshi-pickups-v1'); location.reload(); true`);
await delay(14000);
await send('Page.bringToFront');
await evaluate(`document.getElementById('GameCanvas').focus(); true`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });

const initial = await evaluate(`({
  promptHidden: document.getElementById('interaction-prompt').hidden,
  prompt: document.getElementById('interaction-prompt-text').textContent,
  inventory: document.getElementById('inventory-list').textContent
})`);
await screenshot('interaction-initial.png');

await key('keyDown', 'e', 'KeyE', 69);
await key('keyUp', 'e', 'KeyE', 69);
await delay(350);
const pickup = await evaluate(`({
  toastHidden: document.getElementById('pickup-toast').hidden,
  toast: document.getElementById('pickup-toast').textContent,
  inventory: document.getElementById('inventory-list').textContent,
  stored: localStorage.getItem('datang-rpg-qingshi-pickups-v1')
})`);
await screenshot('pickup-verified.png');

await key('keyDown', 'a', 'KeyA', 65);
for (let frame = 0; frame < 8; frame += 1) {
  await delay(80);
  await screenshot(`walk-v3-${frame}.png`);
  if (frame === 4) await screenshot('left-walk-visible.png');
}
await key('keyUp', 'a', 'KeyA', 65);
await key('keyDown', 'w', 'KeyW', 87);
await delay(250);
await key('keyUp', 'w', 'KeyW', 87);
await delay(400);
const nearNpc = await evaluate(`({
  promptHidden: document.getElementById('interaction-prompt').hidden,
  prompt: document.getElementById('interaction-prompt-text').textContent
})`);
await key('keyDown', 'e', 'KeyE', 69);
await key('keyUp', 'e', 'KeyE', 69);
await delay(300);
const dialogue = await evaluate(`({
  hidden: document.getElementById('dialogue-box').hidden,
  name: document.getElementById('dialogue-name').textContent,
  text: document.getElementById('dialogue-text').textContent,
  continuation: document.getElementById('dialogue-continue').textContent,
  portrait: document.getElementById('dialogue-portrait').getAttribute('src'),
  portraitWidth: document.getElementById('dialogue-portrait').naturalWidth,
  background: getComputedStyle(document.getElementById('dialogue-box')).backgroundImage
})`);
await screenshot('dialogue-verified.png');

await evaluate(`location.reload(); true`);
await delay(12000);
const persistence = await evaluate(`({
  inventory: document.getElementById('inventory-list').textContent,
  stored: localStorage.getItem('datang-rpg-qingshi-pickups-v1'),
  promptHidden: document.getElementById('interaction-prompt').hidden,
  prompt: document.getElementById('interaction-prompt-text').textContent
})`);

console.log(JSON.stringify({ initial, pickup, nearNpc, dialogue, persistence, runtimeErrors }, null, 2));
socket.close();
