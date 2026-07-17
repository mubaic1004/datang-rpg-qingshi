import { writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 9312);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4242/';
const outputDir = process.argv[4] ?? 'temp';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
for (let attempt = 0; attempt < 50; attempt += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {} await delay(200); }

const response = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
if (!response.ok) throw new Error(`Could not create target: ${response.status}`);
const target = await response.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
let id = 0; const pending = new Map(); const runtimeErrors = [];
socket.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (message.id) { const cb = pending.get(message.id); if (!cb) return; pending.delete(message.id); message.error ? cb.reject(new Error(message.error.message)) : cb.resolve(message.result); } else if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const callId = ++id; pending.set(callId, { resolve, reject }); socket.send(JSON.stringify({ id: callId, method, params })); });
const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
const waitFor = async (expression, label, timeout = 24000) => { const started = Date.now(); while (Date.now() - started < timeout) { if (await evaluate(expression)) return; await delay(100); } throw new Error(`Timed out waiting for ${label}`); };
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const screenshot = async (name) => { const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(`${outputDir}/${name}`, Buffer.from(shot.data, 'base64')); };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  if (location.origin === ${JSON.stringify(new URL(baseUrl).origin)}) {
    const traitCase = new URLSearchParams(location.search).get('traitCase');
    if (traitCase) {
      localStorage.clear();
      const cases = {
        menu:{weapon:'wooden-staff',body:'padded-jacket',legs:'traveler-boots',accessory:'wood-charm'},
        swift:{weapon:null,body:null,legs:'traveler-boots',accessory:null},
        bleed:{weapon:null,body:null,legs:null,accessory:'herbal-sachet'},
        slow:{weapon:null,body:null,legs:'cloth-greaves',accessory:null},
        medicine:{weapon:null,body:null,legs:null,accessory:'wood-charm'},
        attack:{weapon:'wooden-staff',body:null,legs:null,accessory:null},
        padded:{weapon:null,body:'padded-jacket',legs:null,accessory:null},
        brace:{weapon:null,body:null,legs:null,accessory:'wooden-armguard'},
        skill:{weapon:null,body:null,legs:null,accessory:'black-thread-bracer'}
      };
      const equipment = cases[traitCase] ?? cases.menu;
      const equipmentIds = ['wooden-staff','padded-jacket','cloth-greaves','traveler-boots','wood-charm','herbal-sachet','wooden-armguard','black-thread-bracer'];
      const inventory = Object.fromEntries(equipmentIds.map((item)=>[item,1])); inventory['healing-herb']=2;
      localStorage.setItem('datang-rpg-battle-speed-v1','1');
      localStorage.setItem('datang-rpg-chapter-one-v1',JSON.stringify({version:1,phase:'forest',talked:[],pickups:[],chores:['water','horse','fire','cart'],choreScores:{},mapActions:[],choices:{},skills:['大悲掌（残）'],checkpoint:'洛阳道·密林检查点'}));
      localStorage.setItem('datang-rpg-profile-v1',JSON.stringify({
        version:1,level:3,experience:0,nextExperience:150,hp:traitCase==='medicine'?100:240,maxHp:240,qi:80,maxQi:80,baseAttack:28,baseDefense:18,baseSpeed:42,money:80,
        inventory,equipment,refinement:{},crafting:{},bestiary:{},
        skills:[{id:'farmers-fist',unlocked:true,level:1,mastery:0},{id:'shoulder-pole-sweep',unlocked:true,level:1,mastery:0},{id:'catcher-step',unlocked:true,level:1,mastery:0},{id:'great-compassion-palm',unlocked:true,level:1,mastery:0}],
        relics:{},equippedRelic:null,innerArts:{'steadfast-breath':{level:1,mastery:0}},equippedInnerArt:'steadfast-breath',
        bonds:{'niu-bo':2,'wang-shen':2,'er-hu':2,'hua-ya':2,'zhao-zhen':0,'zhou-qing':0},milestones:[],playSeconds:0
      }));
    }
  }
` });
const navigate = async (query, battle = false) => { await send('Page.navigate', { url: `${baseUrl}?${query}` }); await waitFor(`location.search === ${JSON.stringify(`?${query}`)} && document.readyState === 'complete'`, `navigation ${query}`); if (battle) await waitFor(`document.getElementById('battle-screen')?.hidden === false`, `battle ${query}`); else await waitFor(`document.getElementById('title-screen')`, `boot ${query}`); };
const dismissTitle = async () => { if (await evaluate(`document.getElementById('title-screen')?.hidden === false`)) { await waitFor(`document.getElementById('title-continue')?.disabled === false && document.querySelectorAll('.title-slot').length === 3`, 'title ready'); await click('#title-continue'); await waitFor(`document.getElementById('title-screen')?.hidden === true`, 'title close'); } };
const readyBattle = async () => { if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) { await click('#cinematic-skip'); await waitFor(`document.getElementById('chapter-cinematic')?.hidden === true`, 'cinematic close'); } await click('#battle-tutorial button'); };

await navigate('traitCase=menu'); await dismissTitle();
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu',{detail:{tab:'equipment'}}));true`);
await waitFor(`document.getElementById('rpg-menu')?.hidden === false && document.querySelectorAll('[data-equip-item]').length >= 4`, 'equipment menu');
const menuText = await evaluate(`document.getElementById('rpg-menu-content')?.textContent.replace(/\\s+/g,' ').trim() ?? ''`);
await screenshot('equipment-traits-menu.png');

await navigate('traitCase=swift&battleTest=patrol&bondTest=none', true);
const swift = await evaluate(`({gauge:document.getElementById('hero-atb-bar')?.style.width ?? '',traits:document.getElementById('battle-inner-art')?.textContent ?? ''})`);

await navigate('traitCase=bleed&battleTest=patrol&combatTest=bleed&bondTest=none', true); await waitFor(`getComputedStyle(document.querySelector('.battle-intro')).visibility === 'hidden'`, 'battle intro fade'); await readyBattle();
await waitFor(`document.getElementById('battle-log-text')?.textContent?.includes('流血') && document.getElementById('battle-log-text')?.textContent?.includes('抵消')`, 'bleed ward');
const bleed = await evaluate(`({status:document.getElementById('hero-state')?.textContent ?? '',log:document.getElementById('battle-log-text')?.textContent ?? '',trait:document.querySelector('.equipment-trait-flash small')?.textContent ?? ''})`);
await screenshot('equipment-traits-battle.png');

await navigate('traitCase=slow&battleTest=patrol&combatTest=slow&bondTest=none', true); await readyBattle();
await waitFor(`document.getElementById('battle-log-text')?.textContent?.includes('迟滞') && document.getElementById('battle-log-text')?.textContent?.includes('抵消')`, 'slow ward');
const slow = await evaluate(`({status:document.getElementById('hero-state')?.textContent ?? '',log:document.getElementById('battle-log-text')?.textContent ?? ''})`);

await navigate('traitCase=medicine&battleTest=patrol&combatTest=break&bondTest=none', true); await readyBattle();
await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'medicine command');
await click('[data-command="item"]'); await waitFor(`document.getElementById('item-picker')?.hidden === false`, 'item picker'); await click('[data-battle-item="healing-herb"]');
await waitFor(`document.getElementById('hero-hp-text')?.textContent?.startsWith('177')`, 'medicine boost');
const medicine = await evaluate(`({hp:document.getElementById('hero-hp-text')?.textContent ?? '',log:document.getElementById('battle-log-text')?.textContent ?? ''})`);

await navigate('traitCase=attack&battleTest=patrol&combatTest=break&bondTest=none', true); await readyBattle(); await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'attack command');
await click('[data-command="attack"]'); await click('[data-target="heigou"]'); await waitFor(`document.querySelector('.equipment-trait-flash small')?.textContent?.includes('顺手')`, 'steady strike');
const attack = await evaluate(`document.querySelector('.equipment-trait-flash')?.textContent.replace(/\\s+/g,' ').trim() ?? ''`);

await navigate('traitCase=padded&battleTest=patrol&combatTest=slow&bondTest=none', true); await readyBattle();
await waitFor(`document.querySelector('.equipment-trait-flash small')?.textContent?.includes('护心')`, 'padded guard');
const padded = await evaluate(`({hp:document.getElementById('hero-hp-text')?.textContent ?? '',trait:document.querySelector('.equipment-trait-flash')?.textContent.replace(/\\s+/g,' ').trim() ?? ''})`);

await navigate('traitCase=brace&battleTest=patrol&combatTest=block&bondTest=none', true); await readyBattle(); await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'brace command'); await click('[data-command="defend"]');
await waitFor(`document.querySelector('.equipment-trait-flash small')?.textContent?.includes('架臂')`, 'brace defense');
const brace = await evaluate(`document.querySelector('.equipment-trait-flash')?.textContent.replace(/\\s+/g,' ').trim() ?? ''`);

await navigate('traitCase=skill&battleTest=patrol&combatTest=break&bondTest=none', true); await readyBattle(); await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 'skill command'); await click('[data-command="skill"]'); await waitFor(`document.getElementById('skill-picker')?.hidden === false`, 'skill picker'); await click('[data-battle-skill="farmers-fist"]'); await click('[data-target="heigou"]');
await waitFor(`document.querySelector('.equipment-trait-flash small')?.textContent?.includes('缠劲')`, 'threaded force');
const skill = await evaluate(`document.querySelector('.equipment-trait-flash')?.textContent.replace(/\\s+/g,' ').trim() ?? ''`);

const traitNames = ['顺手','护心','扎脚','疾行','识药','辟秽','架臂','缠劲'];
const failures = [];
if (!traitNames.every((name) => menuText.includes(`特性·${name}`))) failures.push('equipment menu does not explain all eight traits');
if (swift.gauge !== '76%') failures.push(`swift step opening gauge incorrect: ${swift.gauge}`);
if (!bleed.log.includes('抵消') || bleed.status.includes('流血') || !bleed.trait.includes('辟秽')) failures.push(`herbal ward incorrect: ${JSON.stringify(bleed)}`);
if (!slow.log.includes('抵消') || slow.status.includes('迟滞')) failures.push(`sure footing incorrect: ${JSON.stringify(slow)}`);
if (!medicine.hp.startsWith('177') || !medicine.log.includes('77')) failures.push(`medicine sense incorrect: ${JSON.stringify(medicine)}`);
if (!attack.includes('顺手')) failures.push(`steady strike did not trigger: ${attack}`);
if (!padded.trait.includes('护心') || Number(padded.hp.split('/')[0]) >= 240) failures.push(`padded guard incorrect: ${JSON.stringify(padded)}`);
if (!brace.includes('架臂')) failures.push(`brace defense did not trigger: ${brace}`);
if (!skill.includes('缠劲')) failures.push(`threaded force did not trigger: ${skill}`);
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);
const report = {passed:failures.length===0,failures,menuText,swift,bleed,slow,medicine,attack,padded,brace,skill,runtimeErrors};
await writeFile(`${outputDir}/equipment-traits.json`,JSON.stringify(report,null,2)); await send('Target.closeTarget',{targetId:target.id}); socket.close(); console.log(JSON.stringify(report,null,2)); if(failures.length) process.exitCode=1;
