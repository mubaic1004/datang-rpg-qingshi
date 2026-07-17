import { writeFile } from 'node:fs/promises';

const cdpPort = Number(process.argv[2] ?? 9252);
const baseUrl = process.argv[3] ?? 'http://127.0.0.1:4173/';
const outputDir = process.argv[4] ?? '.';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    if ((await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok) break;
  } catch {}
  await delay(500);
}

const flowUrl = `${baseUrl}?freshFlowTest=1&campTest=perfect&stealthTest=perfect`;
const targetResponse = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(flowUrl)}`, { method: 'PUT' });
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
const waitFor = async (expression, timeout = 30000, label = expression) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await delay(180);
  }
  const state = await snapshot();
  throw new Error(`Timed out waiting for ${label}\nState: ${JSON.stringify(state)}`);
};
const click = async (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click(); true`);
const screenshot = async (name) => {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(`${outputDir}/${name}`, Buffer.from(result.data, 'base64'));
};
const chapterSave = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}')`);
const profile = () => evaluate(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1') || '{}')`);
const snapshot = () => evaluate(`(() => {
  const save = JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1') || '{}');
  return {
    phase: save.phase ?? '',
    checkpoint: save.checkpoint ?? '',
    quest: document.getElementById('quest-title')?.textContent?.trim() ?? '',
    map: document.getElementById('story-map')?.dataset.map ?? '',
    mapVisible: document.getElementById('story-map')?.hidden === false,
    cinematic: document.getElementById('chapter-cinematic')?.hidden === false,
    choice: document.getElementById('story-choice-panel')?.hidden === false,
    battle: document.getElementById('battle-screen')?.hidden === false,
    battleResult: document.getElementById('battle-result')?.hidden === false,
    complete: document.getElementById('chapter-complete-panel')?.hidden === false,
  };
})()`);

const timeline = [];
const record = async (label) => {
  const state = await snapshot();
  timeline.push({ label, ...state });
  console.log(`[flow] ${label}: ${state.phase || 'boot'} / ${state.quest || 'loading'}`);
};
const skipCinematic = async () => {
  if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
    await click('#cinematic-skip');
    await delay(120);
  }
};
const settleStoryOverlays = async (preferredChoice = '') => {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (await evaluate(`document.getElementById('chapter-cinematic')?.hidden === false`)) {
      await click('#cinematic-skip');
      await delay(160);
      continue;
    }
    if (await evaluate(`document.getElementById('story-choice-panel')?.hidden === false`)) {
      const chosen = await evaluate(`(() => {
        const preferred = ${JSON.stringify(preferredChoice)};
        const buttons = [...document.querySelectorAll('[data-story-choice]')].filter((button) => !button.disabled);
        const target = buttons.find((button) => button.dataset.storyChoice === preferred) ?? buttons[buttons.length - 1];
        target?.click();
        return target?.dataset.storyChoice ?? '';
      })()`);
      if (!chosen) throw new Error('Story choice panel opened without an enabled option');
      await delay(160);
      continue;
    }
    break;
  }
};
const interactHotspot = async (id, preferredChoice = '') => {
  await waitFor(`document.querySelector('[data-hotspot="${id}"]') !== null`, 12000, `hotspot ${id}`);
  await click(`[data-hotspot="${id}"]`);
  await delay(180);
  await settleStoryOverlays(preferredChoice);
};
const scanHidden = async (id) => {
  await click('#story-map-scan');
  await waitFor(`document.querySelector('[data-hotspot="${id}"].done') !== null`, 5000, `hidden trace ${id}`);
  await delay(180);
  await settleStoryOverlays();
};

const playStoryBattle = async () => {
  await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 15000, 'story battle');
  await click('#battle-tutorial button');
  await click('#battle-speed');
  await click('#battle-speed');
  for (let turn = 0; turn < 3; turn += 1) {
    await waitFor(`document.getElementById('battle-commands')?.hidden === false`, 30000, `story battle command ${turn + 1}`);
    await click('[data-command="attack"]');
    await waitFor(`document.getElementById('target-picker')?.hidden === false`, 5000, 'story target picker');
    await click('[data-target="heigou"]');
  }
  await waitFor(`document.getElementById('battle-result')?.hidden === false`, 30000, 'scripted defeat result');
  const result = await evaluate(`({ title: document.getElementById('result-title')?.textContent, kicker: document.getElementById('result-kicker')?.textContent })`);
  if (result.title !== '败' || result.kicker !== '剧情战败') throw new Error(`Expected scripted defeat, got ${JSON.stringify(result)}`);
  // Exercise the optional victory tutorial before continuing. The URL fixture
  // is added only after the real three-turn scripted defeat has completed.
  await evaluate(`(() => { const url = new URL(location.href); url.searchParams.set('combatTest', 'victory'); url.searchParams.delete('freshFlowTest'); history.replaceState({}, '', url); return location.href; })()`);
  await click('#result-training');
  await playQaVictoryBattle('training');
};

const playQaVictoryBattle = async (label) => {
  await waitFor(`document.getElementById('battle-screen')?.hidden === false`, 15000, `${label} battle`);
  await click('#battle-tutorial button');
  await click('#battle-speed');
  await click('#battle-speed');
  for (let action = 0; action < 4; action += 1) {
    await waitFor(`document.getElementById('battle-result')?.hidden === false || document.getElementById('battle-commands')?.hidden === false`, 20000, `${label} command or result ${action + 1}`);
    if (await evaluate(`document.getElementById('battle-result')?.hidden === false`)) break;
    await click('[data-command="attack"]');
    await waitFor(`document.getElementById('target-picker')?.hidden === false`, 5000, `${label} target picker`);
    const targetId = await evaluate(`document.getElementById('actor-heigou')?.classList.contains('dead') ? 'masan' : 'heigou'`);
    await click(`[data-target="${targetId}"]`);
    await delay(180);
  }
  await waitFor(`document.getElementById('battle-result')?.hidden === false`, 15000, `${label} victory result`);
  const title = await evaluate(`document.getElementById('result-title')?.textContent`);
  if (title !== '捷') throw new Error(`Expected ${label} victory, got ${title}`);
  if (await evaluate(`document.getElementById('result-spoils')?.hidden === false`)) {
    await click('#result-spoil-options button');
    await waitFor(`document.getElementById('result-spoils')?.hidden === true && !document.getElementById('result-primary')?.disabled`, 5000, `${label} spoil choice`);
  }
  await click('#result-primary');
};

const completeChore = async (id) => {
  await interactHotspot(id);
  await waitFor(`document.getElementById('camp-panel')?.hidden === false`, 5000, `camp chore ${id}`);
  if (id === 'water') {
    for (let count = 0; count < 3; count += 1) await click('#camp-game-action');
  } else if (id === 'fire') {
    for (let count = 0; count < 10; count += 1) await click('#camp-game-action');
  } else {
    for (let round = 0; round < 3; round += 1) {
      const answer = await evaluate(`document.getElementById('camp-game-field')?.dataset.answer`);
      await click(`[data-camp-choice="${answer}"]`);
    }
  }
  await waitFor(`document.getElementById('camp-game-action')?.textContent?.includes('返回营地')`, 5000, `${id} chore result`);
  await click('#camp-game-action');
  await delay(180);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor(`document.readyState === 'complete' && document.getElementById('chapter-cinematic')?.hidden === false`, 30000, 'opening cinematic');
await record('开场过场');

await skipCinematic();
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'village'`, 5000, 'village phase');
for (const id of ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya']) {
  await evaluate(`document.dispatchEvent(new CustomEvent('datang:interaction', { detail: { kind: 'dialogue', id: '${id}' } })); true`);
}
for (const id of ['opening-ration-bundle', 'opening-flint']) {
  await evaluate(`document.dispatchEvent(new CustomEvent('datang:interaction', { detail: { kind: 'pickup', id: '${id}' } })); true`);
}
for (const id of ['village-dry-well', 'village-relief-bell', 'village-relief-board']) {
  await evaluate(`document.dispatchEvent(new CustomEvent('datang:interaction', { detail: { kind: 'dialogue', id: '${id}' } })); true`);
}
await waitFor(`document.getElementById('battle-entry-button')?.disabled === false`, 5000, 'mountain road unlocked');
await record('青石村准备完成');

await click('#battle-entry-button');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'departure' && document.getElementById('chapter-cinematic')?.hidden === false`, 5000, 'departure cinematic');
await record('离开青石村');
await skipCinematic();
await playStoryBattle();
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 5000, 'rescue cinematic');
await record('首战败北与胜利演练');
await skipCinematic();
await waitFor(`document.getElementById('story-map')?.dataset.map === 'camp' && document.getElementById('story-map')?.hidden === false`, 5000, 'camp map');

for (const id of ['water', 'horse', 'fire']) await completeChore(id);
await scanHidden('worn-prayer-bead');
await interactHotspot('family-fire', 'family-children');
await interactHotspot('herb-pouch');
await completeChore('cart');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'dream'`, 5000, 'dream after camp');
await record('营地四项劳作');
await skipCinematic();
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false && document.getElementById('cinematic-title')?.textContent === '高热'`, 5000, 'snow dream after camp night prelude');
await skipCinematic();
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'morning' && document.getElementById('cinematic-title')?.textContent === '雪停在睁眼以前'`, 5000, 'morning departure after dream');
await record('雪山梦醒与破晓启程');
await skipCinematic();
await waitFor(`document.getElementById('story-map')?.dataset.map === 'escort' && document.getElementById('story-map')?.hidden === false`, 5000, 'escort map');

for (const id of ['zhaozhen', 'prisoner', 'cart-check', 'siblings', 'wheel-ruts', 'forest-exit']) await interactHotspot(id);
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'forest-attack' && document.getElementById('cinematic-title')?.textContent === '林影吞掉了官道'`, 5000, 'forest attack bridge');
await record('押送队密林遇袭');
await skipCinematic();
await waitFor(`document.getElementById('story-map')?.dataset.map === 'forest' && document.getElementById('story-map')?.hidden === false`, 5000, 'forest map');
await record('押送同行');

await interactHotspot('tracks');
await interactHotspot('catcher', 'catcher-bandage');
await interactHotspot('scout-camp');
await playQaVictoryBattle('patrol');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'forest' && document.getElementById('story-map')?.hidden === false`, 5000, 'forest after patrol battle');
await interactHotspot('bell-rope');
await waitFor(`document.getElementById('stealth-panel')?.hidden === false`, 5000, 'stealth route choice');
await click('[data-stealth-route="risky"]');
await waitFor(`document.getElementById('stealth-action')?.hidden === false`, 3000, 'stealth timing');
await click('#stealth-action');
await delay(220);
await interactHotspot('black-feather');
await scanHidden('grey-cloth-thread');
await interactHotspot('hua');

// The deterministic fixture was enabled only after the opening story defeat;
// it now keeps the later tutorial and boss regressions fast and repeatable.
await interactHotspot('assassin');
await playQaVictoryBattle('ambush');
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 5000, 'ambush finisher cinematic');
await record('密林首领战胜利');
await skipCinematic();
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang' && document.getElementById('story-map')?.hidden === false`, 5000, 'Luoyang gate map');

await interactHotspot('city-stele');
await interactHotspot('traveler');
await interactHotspot('refugees', 'relief-investigate');
await interactHotspot('city-gate');
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 5000, 'arrival cinematic');
await skipCinematic();
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 5000, 'Luoyang city map');
await record('抵达洛阳南市');

// Reload without the reset fixture and prove that the real autosave restores
// the current phase, choices, completed maps, stats, and inventory.
await evaluate(`location.reload(); true`);
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 30000, 'autosave restore in Luoyang');
const restored = await chapterSave();
if (restored.phase !== 'luoyang-city' || restored.choices?.['forest-catcher'] !== 'bandage' || restored.choices?.['luoyang-relief'] !== 'investigate') {
  throw new Error(`Autosave did not restore choices and phase: ${JSON.stringify(restored)}`);
}
await record('洛阳自动读档恢复');

await interactHotspot('south-market');
// Return to the same busy street instead of treating it as a one-use marker.
// These visits reveal three connected slices of city life and a concrete
// warehouse clue that feeds the chapter's relief-grain investigation.
for (let visit = 0; visit < 3; visit += 1) await interactHotspot('south-market');
await interactHotspot('escort-bureau');
await click('[data-hotspot="gambling-den"]');
await waitFor(`document.getElementById('market-gambling-panel')?.hidden === false`, 5000, 'market gambling game');
await evaluate(`window.__chapterFlowRandom = Math.random; Math.random = () => 0; true`);
for (let round = 0; round < 3; round += 1) await click('[data-market-bet="even"]');
await waitFor(`document.getElementById('market-gambling-action')?.dataset.marketAction === 'claim'`, 5000, 'market gambling victory');
await click('#market-gambling-action');
await settleStoryOverlays();
await evaluate(`Math.random = window.__chapterFlowRandom; delete window.__chapterFlowRandom; true`);
await interactHotspot('smithy');
await interactHotspot('black-market', 'market-rescue');
for (const id of ['wan-niang', 'wine-shop', 'timber-shop', 'zhou-qing']) await interactHotspot(id);
for (const id of ['wan-niang', 'timber-shop', 'zhou-qing']) await interactHotspot(id);
await interactHotspot('wine-shop');
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'clues' } })); true`);
await waitFor(`document.getElementById('rpg-menu')?.hidden === false && document.querySelector('[data-deduction="relief-route"]:not(:disabled)') !== null`, 5000, 'relief deduction ready');
await click('[data-deduction="relief-route"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).milestones?.includes('relief-route-deduced')`, 5000, 'relief deduction complete');
await waitFor(`document.querySelector('[data-deduction="prisoner-ambush"]:not(:disabled)') !== null`, 5000, 'ambush deduction ready');
await click('[data-deduction="prisoner-ambush"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).milestones?.includes('prisoner-ambush-deduced')`, 5000, 'ambush deduction complete');
await click('#rpg-menu-close');
await interactHotspot('clinic');
await evaluate(`document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'crafting' } })); true`);
await waitFor(`document.getElementById('rpg-menu')?.hidden === false && document.querySelector('[data-craft-recipe="field-salve"]') !== null`, 5000, 'clinic remedy crafting');
await click('[data-craft-recipe="field-salve"]');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-profile-v1')).crafting?.['field-salve'] === 1`, 5000, 'field salve crafted');
await click('#rpg-menu-close');
await interactHotspot('clinic', 'clinic-common');
await interactHotspot('bounty-board');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'wharf' && document.getElementById('story-map')?.hidden === false`, 5000, 'wharf investigation map');
for (const id of ['zhaozhen', 'boatman', 'broken-seal', 'cargo-tally', 'cart-tracks', 'warehouse']) await interactHotspot(id);
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 5000, 'warehouse breach cinematic');
await skipCinematic();
await playQaVictoryBattle('bounty');
await waitFor(`document.getElementById('story-map')?.dataset.map === 'luoyang-city' && document.getElementById('story-map')?.hidden === false`, 5000, 'return to Luoyang after bounty');
await record('洛水缉盗支线完成');
await interactHotspot('family-courtyard');
await interactHotspot('family-courtyard');
await interactHotspot('guest-room');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'prison'`, 5000, 'prison transition');
await waitFor(`document.getElementById('chapter-cinematic')?.hidden === false`, 5000, 'prison invitation cinematic');
await skipCinematic();
await waitFor(`document.getElementById('story-map')?.dataset.map === 'prison' && document.getElementById('story-map')?.hidden === false`, 5000, 'prison map');
await record('府狱空囚车');

for (const id of ['zhaozhen', 'guard-roster', 'iron-lock', 'cart-floor']) await interactHotspot(id);
await scanHidden('cold-incense-ash');
await interactHotspot('roof-scratch');
await interactHotspot('wall-message');
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'epilogue' && document.getElementById('cinematic-title')?.textContent === '更鼓后的洛阳'`, 8000, 'chapter epilogue');
await record('牛家与周青的嵩山之约');
await skipCinematic();
await waitFor(`JSON.parse(localStorage.getItem('datang-rpg-chapter-one-v1')).phase === 'complete' && document.getElementById('cinematic-title')?.textContent?.includes('青石村 · 评级')`, 8000, 'chapter complete phase');
await skipCinematic();
await waitFor(`document.getElementById('chapter-complete-panel')?.hidden === false`, 5000, 'chapter complete panel');
await record('第一章终章结算');
// Allow the fixed chapter panel, background wash, and font rasterization to
// settle before CDP captures the final visual evidence. Capturing on the same
// frame as the hidden-state flip can produce an incomplete black frame in
// headless Chrome even though the DOM state is already correct.
await delay(1000);
await screenshot('chapter-full-flow-complete.png');
const completionUi = await evaluate(`({
  grade: document.getElementById('chapter-complete-grade')?.textContent?.trim(),
  optional: document.getElementById('chapter-complete-optional')?.textContent?.trim(),
  deductions: document.getElementById('chapter-complete-deductions')?.textContent?.trim(),
  clinic: document.getElementById('chapter-complete-clinic')?.textContent?.trim(),
  market: document.getElementById('chapter-complete-market')?.textContent?.trim(),
})`);

await click('#chapter-complete-menu');
await waitFor(`document.getElementById('rpg-menu')?.hidden === false`, 5000, 'RPG menu after chapter completion');
await click('[data-rpg-tab="bestiary"]');
await waitFor(`document.querySelectorAll('.bestiary-grid [data-enemy-id]').length === 6`, 5000, 'complete enemy archive');
await delay(900);
await screenshot('chapter-full-flow-bestiary.png');
const bestiaryUiComplete = await evaluate(`document.querySelectorAll('.bestiary-grid article.defeated').length === 6`);
await click('[data-rpg-tab="crafting"]');
await waitFor(`document.querySelectorAll('.crafting-grid article').length === 4`, 5000, 'chapter crafting recipes');
await delay(500);
await screenshot('chapter-full-flow-crafting.png');
const craftingUiComplete = await evaluate(`document.querySelectorAll('.crafting-grid article:not(.locked)').length === 4`);

const finalSave = await chapterSave();
const finalProfile = await profile();
const failures = [];
if (finalSave.phase !== 'complete') failures.push(`final phase is ${finalSave.phase}`);
if (finalSave.chores?.length !== 4) failures.push(`completed chores ${finalSave.chores?.length ?? 0}/4`);
if (!finalSave.mapActions?.includes('prison:wall-message')) failures.push('prison wall message missing');
if (!finalSave.mapActions?.includes('forest:route-swift')) failures.push('risky stealth route missing');
if (!finalSave.mapActions?.includes('forest:scout-camp') || (finalProfile.inventory?.['black-signal-whistle'] ?? 0) < 1) failures.push('forest patrol encounter incomplete');
if (!finalSave.mapActions?.includes('wharf:warehouse') || !finalSave.mapActions?.includes('luoyang-city:bounty-board')) failures.push('wharf bounty route missing');
if (finalSave.choices?.['camp-family'] !== 'children') failures.push('family choice not persisted');
if (finalSave.choices?.['forest-catcher'] !== 'bandage') failures.push('catcher choice not persisted');
if (finalSave.choices?.['luoyang-relief'] !== 'investigate') failures.push('relief choice not persisted');
if (!finalSave.mapActions?.includes('side:relief-followup') || (finalProfile.inventory?.['heyin-transfer-copy'] ?? 0) < 1) failures.push('relief follow-up quest incomplete');
if (finalSave.choices?.['market-missing-escort'] !== 'rescue') failures.push('market rescue choice not persisted');
if ((finalProfile.inventory?.['prisoner-message-rubbing'] ?? 0) < 1) failures.push('prison rubbing missing from inventory');
if ((finalProfile.inventory?.['grain-ledger-scrap'] ?? 0) < 1) failures.push('grain ledger reward missing from inventory');
for (const itemId of ['worn-prayer-bead', 'grey-cloth-thread', 'cold-incense-ash']) {
  if ((finalProfile.inventory?.[itemId] ?? 0) < 1) failures.push(`hidden exploration item missing: ${itemId}`);
}
if ((finalProfile.inventory?.['cloth-greaves'] ?? 0) < 1) failures.push('training victory reward missing from inventory');
for (const skillId of ['farmers-fist', 'shoulder-pole-sweep', 'catcher-step', 'great-compassion-palm']) {
  if (!finalProfile.skills?.find((skill) => skill.id === skillId)?.unlocked) failures.push(`chapter technique not unlocked: ${skillId}`);
}
for (const relicId of ['flint-spark', 'black-whistle', 'river-pebble']) {
  if (!finalProfile.relics?.[relicId]) failures.push(`chapter journey relic not unlocked: ${relicId}`);
}
if (!finalProfile.equippedRelic || !finalProfile.relics?.[finalProfile.equippedRelic]) failures.push('equipped journey relic did not persist');
for (const artId of ['steadfast-breath', 'catcher-rhythm', 'formless-heart']) {
  if (!finalProfile.innerArts?.[artId]) failures.push(`chapter inner art not unlocked: ${artId}`);
}
if (!finalProfile.equippedInnerArt || !finalProfile.innerArts?.[finalProfile.equippedInnerArt]) failures.push('equipped inner art did not persist');
if ((finalProfile.inventory?.['hardwood-offcut'] ?? 0) < 2) failures.push('timber crafting material missing');
if ((finalProfile.inventory?.['black-tassel'] ?? 0) < 1) failures.push('ambush crafting material missing');
if ((finalProfile.crafting?.['field-salve'] ?? 0) !== 1) failures.push('clinic remedy was not crafted');
if (!finalProfile.milestones?.includes('clinic-remedy-resolved')) failures.push('clinic remedy quest unresolved');
if (!finalSave.mapActions?.includes('story:camp-night-prelude') || !finalProfile.milestones?.includes('camp-night-watch')) failures.push('camp night story bridge missing');
if (!finalSave.mapActions?.includes('story:departure') || !finalProfile.milestones?.includes('qingshi-departure-road')) failures.push('Qingshi departure story bridge missing');
if (!finalSave.mapActions?.includes('story:rescue-escort-terms') || !finalProfile.milestones?.includes('zhao-escort-terms')) failures.push('Zhao Zhen rescue-to-camp story bridge missing');
if ((finalProfile.bonds?.['zhao-zhen'] ?? 0) < 1) failures.push('Zhao Zhen rescue bond was not established');
if (!finalSave.mapActions?.includes('story:dream-first-form') || !finalProfile.milestones?.includes('dream-first-form')) failures.push('expanded snow dream story bridge missing');
if (!finalSave.mapActions?.includes('story:morning-departure') || !finalProfile.milestones?.includes('escort-morning-departure')) failures.push('morning departure story bridge missing');
if (!finalSave.mapActions?.includes('story:forest-attack') || !finalProfile.milestones?.includes('forest-attack-begins')) failures.push('forest attack story bridge missing');
if (!finalSave.mapActions?.includes('story:chapter-one-epilogue') || !finalProfile.milestones?.includes('chapter-one-road-to-songshan')) failures.push('chapter epilogue and Songshan decision missing');
if (!finalProfile.milestones?.includes('after-palm-silence')) failures.push('post-palm companion reaction missing');
if (!finalSave.mapActions?.includes('side:clinic-remedy')) failures.push('clinic remedy quest missing from chapter log');
if ((finalProfile.inventory?.['herbal-sachet'] ?? 0) < 1) failures.push('clinic common-route reward missing');
if (!finalProfile.milestones?.includes('bounty-reward-granted')) failures.push('bounty reward milestone missing');
if (!finalProfile.milestones?.includes('chapter-one-reward-granted')) failures.push('chapter completion reward milestone missing');
if (!finalSave.mapActions?.includes('side:missing-escort') || !finalProfile.milestones?.includes('market-missing-escort-resolved')) failures.push('market missing escort quest incomplete');
for (const action of ['market-event:porter', 'market-event:lost-child', 'market-event:warehouse-notice']) {
  if (!finalSave.mapActions?.includes(action)) failures.push(`South Market ambient event missing: ${action}`);
}
if (!finalProfile.milestones?.includes('luoyang-south-market-first-impression') || !finalProfile.milestones?.includes('luoyang-market-life')) failures.push('South Market story milestones incomplete');
for (const itemId of ['market-cloth-button', 'warehouse-notice-draft']) {
  if ((finalProfile.inventory?.[itemId] ?? 0) < 1) failures.push(`South Market event item missing: ${itemId}`);
}
for (const action of ['conversation:wan-settlement', 'conversation:timber-origin', 'conversation:zhou-palm', 'conversation:family-first-night']) {
  if (!finalSave.mapActions?.includes(action)) failures.push(`Luoyang settlement conversation missing: ${action}`);
}
for (const milestone of ['wan-niang-family-roof', 'timber-origin-mark', 'zhou-palm-observation', 'family-first-night-talk']) {
  if (!finalProfile.milestones?.includes(milestone)) failures.push(`Luoyang settlement milestone missing: ${milestone}`);
}
if ((finalProfile.inventory?.['timber-origin-rubbing'] ?? 0) < 1) failures.push('Timber origin rubbing missing from inventory');
for (const action of ['village:dry-well', 'village:relief-bell', 'village:relief-board', 'side:qingshi-last-look']) {
  if (!finalSave.mapActions?.includes(action)) failures.push(`Qingshi Village memory missing: ${action}`);
}
if ((finalProfile.inventory?.['village-relief-register'] ?? 0) < 1) failures.push('Qingshi relief register missing from inventory');
if (!finalProfile.milestones?.includes('qingshi-last-look') || !finalProfile.milestones?.includes('village-relief-register')) failures.push('Qingshi Village memory milestones incomplete');
if (!finalProfile.milestones?.includes('relief-route-deduced') || !finalProfile.milestones?.includes('prisoner-ambush-deduced')) failures.push('chapter deductions incomplete');
if (completionUi.grade !== '甲' || completionUi.optional !== '21 / 21' || completionUi.deductions !== '3 / 3') failures.push(`completionist grade mismatch: ${JSON.stringify(completionUi)}`);
const enemyIds = ['road-heigou', 'road-masan', 'forest-black-scouts', 'forest-black-clad', 'wharf-scar-six', 'wharf-thin-monkey'];
if (!enemyIds.every((id) => (finalProfile.bestiary?.[id]?.seen ?? 0) >= 1)) failures.push('enemy archive encounter records incomplete');
if (!enemyIds.every((id) => (finalProfile.bestiary?.[id]?.defeated ?? 0) >= 1)) failures.push('enemy archive defeat records incomplete');
if (!bestiaryUiComplete) failures.push('enemy archive UI is not fully revealed');
if (!craftingUiComplete) failures.push('crafting recipes are not fully unlocked');
if (await evaluate(`document.getElementById('battle-result')?.hidden === false`)) failures.push('stale battle result remains open after leaving combat');
if (runtimeErrors.length) failures.push(`runtime errors: ${runtimeErrors.join(' | ')}`);

const report = {
  passed: failures.length === 0,
  failures,
  timeline,
  final: {
    phase: finalSave.phase,
    chores: finalSave.chores,
    choices: finalSave.choices,
    mapActionCount: finalSave.mapActions?.length ?? 0,
    level: finalProfile.level,
    prisonerRubbing: finalProfile.inventory?.['prisoner-message-rubbing'] ?? 0,
    grainLedger: finalProfile.inventory?.['grain-ledger-scrap'] ?? 0,
    trainingGreaves: finalProfile.inventory?.['cloth-greaves'] ?? 0,
    unlockedSkills: finalProfile.skills?.filter((skill) => skill.unlocked).map((skill) => skill.name) ?? [],
    journeyRelics: finalProfile.relics,
    equippedRelic: finalProfile.equippedRelic,
    innerArts: finalProfile.innerArts,
    equippedInnerArt: finalProfile.equippedInnerArt,
    craftingMaterials: {
      wildMugwort: finalProfile.inventory?.['wild-mugwort'] ?? 0,
      hardwoodOffcut: finalProfile.inventory?.['hardwood-offcut'] ?? 0,
      blackTassel: finalProfile.inventory?.['black-tassel'] ?? 0,
    },
    craftingRecipesUnlocked: craftingUiComplete,
    clinicRemedy: {
      route: finalSave.choices?.['clinic-remedy'] ?? '',
      crafted: finalProfile.crafting?.['field-salve'] ?? 0,
      resolved: finalProfile.milestones?.includes('clinic-remedy-resolved') ?? false,
      herbalSachet: finalProfile.inventory?.['herbal-sachet'] ?? 0,
    },
    marketQuest: {
      route: finalSave.choices?.['market-missing-escort'] ?? '',
      resolved: finalProfile.milestones?.includes('market-missing-escort-resolved') ?? false,
      medicineCrateSeal: finalProfile.inventory?.['medicine-crate-seal'] ?? 0,
    },
    completionUi,
    bountyComplete: finalProfile.milestones?.includes('bounty-reward-granted') ?? false,
    chapterComplete: finalProfile.milestones?.includes('chapter-one-reward-granted') ?? false,
    bestiaryComplete: enemyIds.every((id) => (finalProfile.bestiary?.[id]?.defeated ?? 0) >= 1),
    bestiary: finalProfile.bestiary,
  },
  runtimeErrors,
};
await writeFile(`${outputDir}/chapter-full-flow.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
socket.close();
if (!report.passed) process.exitCode = 1;
