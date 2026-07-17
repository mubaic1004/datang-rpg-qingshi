import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9307);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4239/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 50; attempt += 1) {
  try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {}
  await delay(200);
}
const response = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
if (!response.ok) throw new Error(`Could not create target: ${response.status}`);
const target = await response.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });

let id = 0;
const pending = new Map();
const runtimeErrors = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const callback = pending.get(message.id); if (!callback) return;
    pending.delete(message.id); message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const callId = ++id; pending.set(callId, { resolve, reject }); socket.send(JSON.stringify({ id: callId, method, params })); });
const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
const waitFor = async (expression, label, timeout = 22000) => { const started = Date.now(); while (Date.now() - started < timeout) { if (await evaluate(expression)) return; await delay(100); } throw new Error(`Timed out waiting for ${label}`); };
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const screenshot = async (name) => { const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64')); };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  if (location.origin === ${JSON.stringify(new URL(baseUrl).origin)}) {
    const testCase = new URLSearchParams(location.search).get('relicCase');
    if (testCase) {
      localStorage.clear();
      const equipped = testCase === 'black' ? 'black-whistle' : testCase === 'pebble' ? 'river-pebble' : 'flint-spark';
      localStorage.setItem('datang-rpg-battle-speed-v1', '1');
      localStorage.setItem('datang-rpg-chapter-one-v1', JSON.stringify({ version:1, phase:'forest', talked:[], pickups:['opening-flint'], chores:['water','horse','fire','cart'], choreScores:{}, mapActions:[], choices:{}, skills:['大悲掌（残）'], checkpoint:'洛阳道·密林检查点' }));
      localStorage.setItem('datang-rpg-profile-v1', JSON.stringify({
        version:1, level:3, experience:0, nextExperience:150, hp:testCase === 'pebble' ? 72 : 240, maxHp:240, qi:80, maxQi:80,
        baseAttack:28, baseDefense:18, baseSpeed:42, money:40,
        inventory:{ 'flint-stone':1, 'black-signal-whistle':1, 'river-pebble':1, 'healing-herb':2 },
        equipment:{ weapon:null, body:null, legs:null, accessory:null }, refinement:{}, crafting:{}, bestiary:{},
        skills:[{id:'farmers-fist',unlocked:true,level:1,mastery:0},{id:'great-compassion-palm',unlocked:true,level:1,mastery:0}],
        relics:{ 'flint-spark':{level:1,mastery:0}, 'black-whistle':{level:2,mastery:8}, 'river-pebble':{level:1,mastery:0} }, equippedRelic:equipped,
        bonds:{'niu-bo':2,'wang-shen':2,'er-hu':2,'hua-ya':2,'zhao-zhen':2,'zhou-qing':0}, milestones:[], playSeconds:0
      }));
    }
  }
` });
const navigate = async (query, battle = false) => {
  await send('Page.navigate', { url: `${baseUrl}?${query}` });
  await waitFor(`location.search === ${JSON.stringify(`?${query}`)} && document.readyState === 'complete'`, `navigation ${query}`);
  if (battle) await waitFor(`document.getElementById('battle-screen')?.hidden === false`, `battle ${query}`);
  else await waitFor(`document.getElementById('title-screen')`, `menu boot ${query}`);
};
const readyBattle = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) { await click('#cinematic-skip'); await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'cinematic close'); }
  await click('#battle-tutorial button');
  await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'battle command');
};

await navigate('relicCase=menu');
if (await evaluate(`document.getElementById('title-screen')?.hidden === false`)) {
  await waitFor(`document.getElementById('title-screen')?.hidden === false && document.getElementById('title-continue')?.disabled === false && document.querySelectorAll('.title-slot').length === 3 && document.getElementById('title-continue-copy')?.textContent?.includes('密林')`, 'title ready');
  await click('#title-continue');
  await waitFor(`document.getElementById('title-screen')?.hidden === true`, 'title close');
}
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu',{detail:{tab:'relics'}})); true`);
await waitFor(`document.querySelectorAll('[data-relic-id]').length === 3`, 'three relic cards');
const menuBefore = await evaluate(`(() => ({ cards:[...document.querySelectorAll('[data-relic-id]')].map((card)=>({id:card.dataset.relicId,text:card.textContent.replace(/\\s+/g,' ').trim(),equipped:card.classList.contains('equipped')})), tabs:document.querySelectorAll('[data-rpg-tab]').length }))()`);
await screenshot('journey-relics-menu.png');
await click('[data-equip-relic="black-whistle"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).equippedRelic === 'black-whistle'`, 'black whistle equipped');

await navigate('relicCase=black&battleTest=patrol&combatTest=block&bondTest=none', true);
await readyBattle();
const blackBefore = await evaluate(`document.querySelector('[data-command="relic"] span')?.textContent.replace(/\\s+/g,' ').trim() ?? ''`);
await waitFor(`getComputedStyle(document.querySelector('.battle-intro')).visibility === 'hidden'`, 'battle intro fade');
await screenshot('journey-relics-command.png');
await click('[data-command="relic"]');
await waitFor(`document.querySelector('.relic-activation strong')?.textContent?.includes('黑竹乱讯')`, 'black whistle activation');
await screenshot('journey-relics-battle.png');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).relics['black-whistle'].mastery >= 22`, 'black whistle mastery');
await waitFor(`document.getElementById('battle-commands')?.hidden === false && document.querySelector('[data-command="relic"]')?.disabled`, 'black whistle once per battle');
const blackAfter = await evaluate(`(() => { const profile=JSON.parse(localStorage.getItem('datang-rpg-profile-v1')); return { mastery:profile.relics['black-whistle'].mastery, command:document.querySelector('[data-command="relic"] span')?.textContent.replace(/\\s+/g,' ').trim() ?? '', log:document.getElementById('battle-log-text')?.textContent ?? '' }; })()`);

await navigate('relicCase=fire&battleTest=patrol&combatTest=break&bondTest=none', true);
await readyBattle();
const fireBefore = await evaluate(`[document.getElementById('heigou-hp')?.style.width,document.getElementById('masan-hp')?.style.width]`);
await click('[data-command="relic"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).relics['flint-spark'].mastery >= 14`, 'fire relic mastery');
const fireAfter = await evaluate(`({ hp:[document.getElementById('heigou-hp')?.style.width,document.getElementById('masan-hp')?.style.width], first:document.getElementById('heigou-status')?.textContent ?? '', second:document.getElementById('masan-status')?.textContent ?? '' })`);

await navigate('relicCase=pebble&battleTest=patrol&combatTest=break&bondTest=none', true);
await readyBattle();
const pebbleBefore = await evaluate(`document.getElementById('hero-hp-text')?.textContent ?? ''`);
await click('[data-command="relic"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).relics['river-pebble'].mastery >= 14`, 'pebble mastery');
const pebbleAfter = await evaluate(`document.getElementById('hero-hp-text')?.textContent ?? ''`);

const failures = [];
if (menuBefore.cards.length !== 3 || !menuBefore.cards.some((card) => card.id === 'flint-spark' && card.equipped)) failures.push('relic menu unlock/equip state incorrect');
if (!blackBefore.includes('黑竹乱讯') || blackAfter.mastery < 22 || !blackAfter.command.includes('已经发动')) failures.push(`black whistle action incorrect: ${JSON.stringify({blackBefore,blackAfter})}`);
if (fireBefore[0] === fireAfter.hp[0] || fireBefore[1] === fireAfter.hp[1] || !fireAfter.first.includes('破势') || !fireAfter.second.includes('破势')) failures.push(`flint effect incorrect: ${JSON.stringify({fireBefore,fireAfter})}`);
if (Number(pebbleAfter.split('/')[0]) <= Number(pebbleBefore.split('/')[0])) failures.push(`river pebble did not heal: ${pebbleBefore} -> ${pebbleAfter}`);
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, failures, menuBefore, blackBefore, blackAfter, fireBefore, fireAfter, pebbleBefore, pebbleAfter, runtimeErrors };
await writeFile(`${outputDir}/journey-relics.json`, JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id }); socket.close();
console.log(JSON.stringify(report, null, 2)); if (failures.length) process.exitCode = 1;
