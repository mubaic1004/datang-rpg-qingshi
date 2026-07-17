import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9310);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4240/';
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
const waitFor = async (expression, label, timeout = 24000) => { const started = Date.now(); while (Date.now() - started < timeout) { if (await evaluate(expression)) return; await delay(120); } throw new Error(`Timed out waiting for ${label}`); };
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const screenshot = async (name) => { const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64')); };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  if (location.origin === ${JSON.stringify(new URL(baseUrl).origin)}) {
    const artCase = new URLSearchParams(location.search).get('innerArtCase');
    if (artCase) {
      localStorage.clear();
      const equipped = artCase === 'catcher' ? 'catcher-rhythm' : artCase === 'formless' ? 'formless-heart' : 'steadfast-breath';
      const steadyMastery = artCase === 'steadfast' ? 55 : 0;
      localStorage.setItem('datang-rpg-battle-speed-v1', '2');
      localStorage.setItem('datang-rpg-chapter-one-v1', JSON.stringify({ version:1, phase:'forest', talked:[], pickups:['opening-flint'], chores:['water','horse','fire','cart'], choreScores:{}, mapActions:[], choices:{}, skills:['大悲掌（残）'], checkpoint:'洛阳道·密林检查点' }));
      localStorage.setItem('datang-rpg-profile-v1', JSON.stringify({
        version:1, level:3, experience:0, nextExperience:150, hp:240, maxHp:240, qi:40, maxQi:80,
        baseAttack:28, baseDefense:18, baseSpeed:42, money:40,
        inventory:{ 'flint-stone':1, 'healing-herb':2 }, equipment:{ weapon:null, body:null, legs:null, accessory:null }, refinement:{}, crafting:{}, bestiary:{},
        skills:[
          {id:'farmers-fist',unlocked:true,level:1,mastery:0},
          {id:'shoulder-pole-sweep',unlocked:true,level:1,mastery:0},
          {id:'catcher-step',unlocked:true,level:1,mastery:0},
          {id:'great-compassion-palm',unlocked:true,level:1,mastery:0}
        ],
        relics:{}, equippedRelic:null,
        innerArts:{ 'steadfast-breath':{level:1,mastery:steadyMastery}, 'catcher-rhythm':{level:1,mastery:0}, 'formless-heart':{level:2,mastery:0} }, equippedInnerArt:equipped,
        bonds:{'niu-bo':2,'wang-shen':2,'er-hu':2,'hua-ya':2,'zhao-zhen':0,'zhou-qing':0}, milestones:[], playSeconds:0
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
const dismissTitle = async () => {
  if (await evaluate(`document.getElementById('title-screen')?.hidden === false`)) {
    await waitFor(`document.getElementById('title-continue')?.disabled === false && document.querySelectorAll('.title-slot').length === 3 && document.getElementById('title-continue-copy')?.textContent?.includes('密林')`, 'title continue');
    await click('#title-continue');
    await waitFor(`document.getElementById('title-screen')?.hidden === true`, 'title close');
  }
};
const readyBattle = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) { await click('#cinematic-skip'); await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'cinematic close'); }
  await click('#battle-tutorial button');
};

await navigate('innerArtCase=menu');
await dismissTitle();
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu',{detail:{tab:'inner-arts'}})); true`);
await waitFor(`document.querySelectorAll('[data-inner-art-id]').length === 3`, 'three inner arts');
const menuBefore = await evaluate(`(() => ({ tabs:document.querySelectorAll('[data-rpg-tab]').length, cards:[...document.querySelectorAll('[data-inner-art-id]')].map((card)=>({id:card.dataset.innerArtId,equipped:card.classList.contains('equipped'),text:card.textContent.replace(/\\s+/g,' ').trim()})) }))()`);
await screenshot('inner-arts-menu.png');
await click('[data-equip-inner-art="formless-heart"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).equippedInnerArt === 'formless-heart'`, 'formless equip');

await navigate('innerArtCase=catcher&battleTest=patrol&bondTest=none', true);
const catcherOpening = await evaluate(`({ gauge:document.getElementById('hero-atb-bar')?.style.width ?? '', badge:document.getElementById('battle-inner-art')?.textContent.replace(/\\s+/g,' ').trim() ?? '' })`);
await waitFor(`getComputedStyle(document.querySelector('.battle-intro')).visibility === 'hidden'`, 'battle intro fade');
await readyBattle();
await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'catcher command');
await click('[data-command="attack"]'); await click('[data-target="heigou"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).innerArts['catcher-rhythm'].mastery >= 7`, 'catcher mastery');
const catcherAfter = await evaluate(`(() => { const p=JSON.parse(localStorage.getItem('datang-rpg-profile-v1')); return {mastery:p.innerArts['catcher-rhythm'].mastery,badge:document.getElementById('battle-inner-art')?.textContent.replace(/\\s+/g,' ').trim() ?? ''}; })()`);
await screenshot('inner-arts-battle.png');

await navigate('innerArtCase=formless&battleTest=patrol&combatTest=break&bondTest=none', true);
await readyBattle();
await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'formless command');
const qiBefore = await evaluate(`document.getElementById('hero-qi-text')?.textContent ?? ''`);
await click('[data-command="skill"]');
await waitFor(`document.getElementById('skill-picker')?.hidden === false`, 'skill picker');
const formlessCosts = await evaluate(`[...document.querySelectorAll('[data-battle-skill]')].map((button)=>({id:button.dataset.battleSkill,cost:button.querySelector('em')?.textContent.trim()}))`);
await click('[data-battle-skill="great-compassion-palm"]'); await click('[data-target="heigou"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).innerArts['formless-heart'].mastery >= 8`, 'formless mastery');
const formlessAfter = await evaluate(`(() => { const p=JSON.parse(localStorage.getItem('datang-rpg-profile-v1')); return {qi:document.getElementById('hero-qi-text')?.textContent ?? '',mastery:p.innerArts['formless-heart'].mastery}; })()`);

await navigate('innerArtCase=steadfast&battleTest=patrol&combatTest=slow&bondTest=none', true);
await readyBattle();
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).innerArts['steadfast-breath'].level >= 2`, 'steadfast trigger and level');
const steadfastAfter = await evaluate(`(() => { const p=JSON.parse(localStorage.getItem('datang-rpg-profile-v1')); return {hp:document.getElementById('hero-hp-text')?.textContent ?? '',level:p.innerArts['steadfast-breath'].level,mastery:p.innerArts['steadfast-breath'].mastery,badge:document.getElementById('battle-inner-art')?.textContent.replace(/\\s+/g,' ').trim() ?? ''}; })()`);

const failures = [];
if (menuBefore.cards.length !== 3 || !menuBefore.cards.some((card) => card.id === 'steadfast-breath' && card.equipped)) failures.push('inner art menu unlock/equip state incorrect');
if (catcherOpening.gauge !== '82%' || !catcherOpening.badge.includes('缉风诀') || catcherAfter.mastery < 7) failures.push(`catcher rhythm incorrect: ${JSON.stringify({catcherOpening,catcherAfter})}`);
const palmCost = formlessCosts.find((entry) => entry.id === 'great-compassion-palm')?.cost ?? '';
if (!palmCost.startsWith('12') || Number(formlessAfter.qi.split('/')[0]) !== Number(qiBefore.split('/')[0]) - 12 || formlessAfter.mastery < 8) failures.push(`formless heart incorrect: ${JSON.stringify({qiBefore,formlessCosts,formlessAfter})}`);
if (steadfastAfter.level !== 2 || steadfastAfter.mastery !== 5 || Number(steadfastAfter.hp.split('/')[0]) >= 240) failures.push(`steadfast breath incorrect: ${JSON.stringify(steadfastAfter)}`);
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = { passed: failures.length === 0, failures, menuBefore, catcherOpening, catcherAfter, qiBefore, formlessCosts, formlessAfter, steadfastAfter, runtimeErrors };
await writeFile(`${outputDir}/inner-arts.json`, JSON.stringify(report, null, 2));
await send('Target.closeTarget', { targetId: target.id }); socket.close();
console.log(JSON.stringify(report, null, 2)); if (failures.length) process.exitCode = 1;
