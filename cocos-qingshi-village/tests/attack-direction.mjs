import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9256);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4202/';
const output = process.argv[4] ?? 'temp/attack-direction.png';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
  } catch {}
  await delay(250);
}

const response = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${baseUrl}?freshFlowTest=1&battleTest=story&combatTest=victory`)}`, { method: 'PUT' });
if (!response.ok) throw new Error(`Could not create browser target: ${response.status}`);
const target = await response.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let id = 0;
const pending = new Map();
const errors = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const callback = pending.get(message.id);
    if (!callback) return;
    pending.delete(message.id);
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') {
    errors.push(message.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const callId = ++id;
  pending.set(callId, { resolve, reject });
  socket.send(JSON.stringify({ id: callId, method, params }));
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

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 'battle screen');
if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
  await evaluate(`document.getElementById('cinematic-skip')?.click()`);
  await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'opening cinematic to close');
}
await evaluate(`document.querySelector('#battle-tutorial button')?.click()`);
await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'battle commands');
await evaluate(`document.querySelector('[data-command="attack"]')?.click()`);
await waitFor(`document.getElementById('target-picker')?.hidden === false`, 'target picker');
await evaluate(`document.querySelector('[data-target="heigou"]')?.click()`);
await waitFor(`document.getElementById('actor-daniu')?.classList.contains('attacking-right')`, 'right-facing attack pose');

const state = await evaluate(`(() => {
  const hero = document.getElementById('actor-daniu');
  const enemy = document.getElementById('actor-heigou');
  const sprite = hero?.querySelector('.hero-sprite');
  const heroBox = hero?.getBoundingClientRect();
  const enemyBox = enemy?.getBoundingClientRect();
  return {
    heroLeftOfEnemy: Boolean(heroBox && enemyBox && heroBox.right < enemyBox.left),
    attackingRight: hero?.classList.contains('attacking-right') ?? false,
    backgroundImage: sprite ? getComputedStyle(sprite).backgroundImage : '',
    transform: sprite ? getComputedStyle(sprite).transform : '',
  };
})()`);
const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(output, Buffer.from(capture.data, 'base64'));
await send('Target.closeTarget', { targetId: target.id });
socket.close();

if (!state.heroLeftOfEnemy) throw new Error(`Hero is not left of enemy: ${JSON.stringify(state)}`);
if (!state.attackingRight) throw new Error(`Right-facing attack class missing: ${JSON.stringify(state)}`);
if (!state.backgroundImage.includes('niu-daniu-attack-right-v4.png')) throw new Error(`Wrong attack asset: ${JSON.stringify(state)}`);
if (state.transform !== 'none' && !state.transform.includes('matrix(1,')) throw new Error(`Hero attack is mirrored: ${JSON.stringify(state)}`);
if (errors.length) throw new Error(`Runtime errors: ${errors.join('; ')}`);
console.log(JSON.stringify({ ...state, screenshot: output, runtimeErrors: errors }, null, 2));
