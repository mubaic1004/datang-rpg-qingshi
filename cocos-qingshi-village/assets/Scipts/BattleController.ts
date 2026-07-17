import { _decorator, Component, EventKeyboard, input, Input, KeyCode } from 'cc';
import { PlayerController } from './PlayerController';
import { consumeItem, derivedStats, EQUIPMENT_TRAITS, gainInnerArtMastery, gainJourneyRelicMastery, gainMastery, grantBountyVictory, grantPatrolVictory, grantTrainingVictory, INNER_ARTS, ITEM_DEFINITIONS, JOURNEY_RELICS, loadRpgProfile, recordEnemyDefeat, recordEnemyEncounter, resolveBattleSpoils, saveRpgProfile, type BattleSpoilChoice, type EquipmentTraitId } from './RpgData';

const { ccclass } = _decorator;

type FighterId = 'daniu' | 'zhaozhen' | 'heigou' | 'masan';
type PartyId = 'daniu' | 'zhaozhen';
type Command = 'attack' | 'skill' | 'item' | 'defend' | 'assist' | 'flee' | 'relic';
type BattleSkillId = 'farmers-fist' | 'shoulder-pole-sweep' | 'catcher-step' | 'great-compassion-palm' | 'zhao-catch-wind';
type BattleSkillOption = { id: BattleSkillId; name: string; cost: number; detail: string; mark: string; target: 'enemy' | 'all' };
type ActiveAssistId = 'family' | 'zhao' | 'zhou';
type ActiveAssistOption = { id: ActiveAssistId; icon: string; name: string; tone: 'family' | 'catcher' | 'guide'; effect: string; requirement: string; available: boolean };
type BattleScenario = 'story' | 'training' | 'patrol' | 'ambush' | 'bounty';
type CombatQaMode = 'bleed' | 'slow' | 'block' | 'break' | 'boss' | 'victory' | 'defeat';
type BondQaMode = 'family' | 'catcher' | 'guide' | 'none';
const BATTLE_SPEED_KEY = 'datang-rpg-battle-speed-v1';
type EnemyIntent = 'attack' | 'heavy' | 'bleed' | 'slow' | 'charge' | 'execution';

type Fighter = {
    id: FighterId;
    name: string;
    maxHp: number;
    hp: number;
    maxQi: number;
    qi: number;
    speed: number;
    gauge: number;
    attack: number;
    defense: number;
    defending: boolean;
    bleedTurns: number;
    slowTurns: number;
    brokenTurns: number;
    alive: boolean;
};

@ccclass('BattleController')
export class BattleController extends Component {
    private player: PlayerController | null = null;
    private active = false;
    private training = false;
    private scenario: BattleScenario = 'story';
    private choosing = false;
    private busy = false;
    private tutorialOpen = true;
    private pendingCommand: Command | null = null;
    private selectedSkill: BattleSkillId | null = null;
    private unlockedSkills = new Set<string>();
    private equippedRelicId: string | null = null;
    private equippedRelicLevel = 1;
    private relicMasteryGained = 0;
    private usedRelic = false;
    private equippedInnerArtId: string | null = null;
    private innerArtLevel = 1;
    private innerArtLevelAtStart = 1;
    private innerArtMasteryGained = 0;
    private steadfastTriggered = false;
    private readonly equipmentTraits = new Set<EquipmentTraitId>();
    private paddedGuardTriggered = false;
    private sureFootingTriggered = false;
    private herbalWardTriggered = false;
    private currentActor: PartyId = 'daniu';
    private playerTurns = 0;
    private speedMultiplier = 1;
    private skillCost = 12;
    private palmUnlocked = false;
    private palmLevel = 1;
    private palmLevelAtStart = 1;
    private palmMasteryGained = 0;
    private bossPhase = 1;
    private bossCharging = false;
    private catcherInsight = false;
    private bondValues: Record<string, number> = {};
    private readonly usedBondAssists = new Set<string>();
    private assistCooldownTurns = 0;
    private bondAssistTimer: number | null = null;
    private readonly enemyTurns = new Map<FighterId, number>();
    private readonly enemyIntents = new Map<FighterId, EnemyIntent>();
    private timer: number | null = null;
    private audio: AudioContext | null = null;
    private readonly fighters = new Map<FighterId, Fighter>();
    private screen: HTMLElement | null = null;
    private commands: HTMLElement | null = null;
    private picker: HTMLElement | null = null;
    private itemPicker: HTMLElement | null = null;
    private skillPicker: HTMLElement | null = null;
    private assistPicker: HTMLElement | null = null;
    private spoilsPanel: HTMLElement | null = null;
    private result: HTMLElement | null = null;
    private log: HTMLElement | null = null;
    private effects: HTMLElement | null = null;
    private lastResult: { victory: boolean; scripted: boolean; training: boolean; scenario: BattleScenario } | null = null;
    private resumeStoryAfterTraining = false;

    public configure(player: PlayerController): void {
        this.player = player;
        this.bindDom();
        const qaScenario = this.battleScenarioQa();
        if (qaScenario) window.setTimeout(() => this.startScenario(qaScenario), 1200);
    }

    onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        this.stopTimer();
        this.hideBondAssist();
    }

    public startBattle(training = false): void {
        // A direct battle entry is a new route. Only the dedicated button on
        // the scripted-defeat result is allowed to suspend and later resume
        // that story result around the optional training battle.
        this.resumeStoryAfterTraining = false;
        this.startScenario(training ? 'training' : 'story');
    }

    public startAmbushBattle(): void {
        this.startScenario('ambush');
    }

    public startPatrolBattle(): void {
        this.startScenario('patrol');
    }

    public startBountyBattle(): void {
        this.startScenario('bounty');
    }

    private startScenario(scenario: BattleScenario): void {
        if (!this.screen) this.bindDom();
        if (!this.screen) return;
        const storyMap = document.getElementById('story-map');
        if (storyMap) storyMap.hidden = true;
        this.scenario = scenario;
        this.training = scenario === 'training';
        this.active = true;
        this.busy = false;
        this.choosing = false;
        this.tutorialOpen = true;
        this.pendingCommand = null;
        this.selectedSkill = null;
        this.currentActor = 'daniu';
        this.playerTurns = 0;
        const profile = loadRpgProfile();
        this.unlockedSkills = new Set(profile.skills.filter((skill) => skill.unlocked).map((skill) => skill.id));
        this.equippedRelicId = profile.equippedRelic;
        this.equippedRelicLevel = profile.equippedRelic ? profile.relics[profile.equippedRelic]?.level ?? 1 : 1;
        this.relicMasteryGained = 0;
        this.usedRelic = false;
        this.equippedInnerArtId = profile.equippedInnerArt;
        this.innerArtLevel = profile.equippedInnerArt ? profile.innerArts[profile.equippedInnerArt]?.level ?? 1 : 1;
        this.innerArtLevelAtStart = this.innerArtLevel;
        this.innerArtMasteryGained = 0;
        this.steadfastTriggered = false;
        this.equipmentTraits.clear();
        Object.values(profile.equipment).forEach((id) => {
            const trait = id ? ITEM_DEFINITIONS[id]?.trait : undefined;
            if (trait) this.equipmentTraits.add(trait);
        });
        this.paddedGuardTriggered = false;
        this.sureFootingTriggered = false;
        this.herbalWardTriggered = false;
        const palm = profile.skills.find((skill) => skill.id === 'great-compassion-palm');
        this.palmUnlocked = Boolean(palm?.unlocked);
        this.palmLevel = palm?.level ?? 1;
        this.palmLevelAtStart = this.palmLevel;
        this.palmMasteryGained = 0;
        this.skillCost = this.palmUnlocked ? this.innerArtSkillCost(this.palmQiCost()) : 12;
        this.speedMultiplier = this.storedBattleSpeed();
        this.bossPhase = 1;
        this.bossCharging = false;
        this.enemyTurns.clear();
        this.enemyIntents.clear();
        this.usedBondAssists.clear();
        this.assistCooldownTurns = 0;
        this.bondValues = { ...profile.bonds };
        const bondQa = this.bondQaMode();
        if (bondQa === 'family') Object.assign(this.bondValues, { 'niu-bo': 3, 'wang-shen': 3, 'er-hu': 4, 'hua-ya': 4 });
        if (bondQa === 'catcher') this.bondValues['zhao-zhen'] = 4;
        if (bondQa === 'guide') this.bondValues['zhou-qing'] = 4;
        if (bondQa === 'none') Object.keys(this.bondValues).forEach((id) => { this.bondValues[id] = 0; });
        this.lastResult = null;
        this.resetFighters();
        recordEnemyEncounter(this.enemyArchiveIds());
        this.resetPresentation();
        this.planAllEnemyIntents();
        this.player?.setInputActive(false);
        this.screen.hidden = false;
        this.screen.dataset.scenario = this.scenario;
        const combatQa = this.combatQaMode();
        if (combatQa) this.screen.dataset.combatQa = combatQa;
        else delete this.screen.dataset.combatQa;
        this.setExplorationHud(false);
        this.updateHud();
        this.setLog(this.training
            ? '演练战：击倒黑狗与麻三，检验刚刚领悟的武学。'
            : this.scenario === 'ambush'
                ? '黑衣客挟持花丫退入林间。赵震被数名刺客缠住，只能由大牛迎战。'
                : this.scenario === 'patrol'
                    ? '铜铃已经惊动守哨者。两名黑衣暗哨封住林路，必须先夺下他们的传讯哨。'
                : this.scenario === 'bounty'
                    ? '洛水码头的盗粮贼拔刀围了上来。赵震拔刀与大牛并肩入阵。'
                    : '山风卷着黄土，两个饿红眼的流民拦住了牛家的去路。');
        document.dispatchEvent(new CustomEvent('datang:battle-started', { detail: { scenario: this.scenario } }));
        this.stopTimer();
        this.timer = window.setInterval(() => { void this.tick(); }, 50);
        this.chime(180, .08, 'sawtooth');
    }

    private bindDom(): void {
        if (typeof document === 'undefined') return;
        this.screen = document.getElementById('battle-screen');
        this.commands = document.getElementById('battle-commands');
        this.picker = document.getElementById('target-picker');
        this.itemPicker = document.getElementById('item-picker');
        this.skillPicker = document.getElementById('skill-picker');
        this.assistPicker = document.getElementById('assist-picker');
        this.spoilsPanel = document.getElementById('result-spoils');
        this.result = document.getElementById('battle-result');
        this.log = document.getElementById('battle-log-text');
        this.effects = document.getElementById('battle-effects');

        document.addEventListener('datang:start-story-battle', () => this.startBattle(false));
        document.querySelectorAll<HTMLElement>('[data-command]').forEach((button) => {
            button.addEventListener('click', () => this.chooseCommand(button.dataset.command as Command));
        });
        document.querySelectorAll<HTMLElement>('[data-target]').forEach((target) => {
            target.addEventListener('click', () => {
                if (this.active && this.pendingCommand) void this.chooseTarget(target.dataset.target as FighterId);
            });
        });
        this.itemPicker?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-battle-item]');
            if (button?.dataset.battleItem) void this.useBattleItem(button.dataset.battleItem);
        });
        this.skillPicker?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-battle-skill]');
            if (button?.dataset.battleSkill && !button.disabled) void this.selectBattleSkill(button.dataset.battleSkill as BattleSkillId);
        });
        this.assistPicker?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-battle-assist]');
            if (button?.dataset.battleAssist && !button.disabled) void this.useActiveAssist(button.dataset.battleAssist as ActiveAssistId);
        });
        this.spoilsPanel?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-spoil-choice]');
            if (button?.dataset.spoilChoice && !button.disabled) this.resolveSpoils(button.dataset.spoilChoice as BattleSpoilChoice);
        });
        document.querySelector<HTMLButtonElement>('#battle-tutorial button')?.addEventListener('click', () => this.dismissTutorial());
        document.getElementById('result-primary')?.addEventListener('click', () => this.leaveBattle());
        document.getElementById('result-training')?.addEventListener('click', () => this.startTrainingFromResult());
        document.getElementById('battle-speed')?.addEventListener('click', () => this.toggleSpeed());
        document.addEventListener('datang:battle-speed-setting', (event) => {
            const speed = Number(((event as CustomEvent).detail as { speed?: number } | undefined)?.speed);
            if (![1, 1.5, 2].includes(speed)) return;
            this.speedMultiplier = speed;
            const button = document.getElementById('battle-speed');
            if (button) button.textContent = `速度 ×${speed}`;
        });
        document.addEventListener('datang:start-training', () => this.startBattle(true));
        document.addEventListener('datang:start-patrol-battle', () => this.startPatrolBattle());
        document.addEventListener('datang:start-ambush-battle', () => this.startAmbushBattle());
        document.addEventListener('datang:start-bounty-battle', () => this.startBountyBattle());
    }

    private startTrainingFromResult(): void {
        const scriptedStoryResult = this.lastResult?.scenario === 'story' && this.lastResult.scripted;
        // Keep the flag through a failed training retry. The original story
        // defeat has already happened and must not be lost simply because the
        // player chose to practise before continuing.
        this.resumeStoryAfterTraining = this.resumeStoryAfterTraining || scriptedStoryResult;
        this.startScenario('training');
    }

    private resetFighters(): void {
        // 演练战压缩到约四次玩家行动，方便玩家在剧情必败后立即验证完整胜利循环。
        const enemyHp = this.training ? [82, 70] : this.scenario === 'patrol' ? [118, 94] : this.scenario === 'ambush' ? [205, 1] : this.scenario === 'bounty' ? [176, 148] : [460, 410];
        const profile = loadRpgProfile();
        const stats = derivedStats(profile);
        const levelLabel = document.getElementById('battle-hero-level');
        if (levelLabel) levelLabel.textContent = `Lv. ${profile.level}　农家少年`;
        this.catcherInsight = this.scenario === 'ambush' && profile.milestones.includes('choice-catcher-medicine');
        this.fighters.clear();
        const innerArtOpening = this.equippedInnerArtId === 'catcher-rhythm' ? 14 + this.innerArtLevel * 4 : 0;
        const equipmentOpening = this.equipmentTraits.has('swift-step') ? 12 : 0;
        this.fighters.set('daniu', { id: 'daniu', name: '牛大牛', maxHp: profile.maxHp, hp: profile.hp, maxQi: profile.maxQi, qi: profile.qi, speed: stats.speed, gauge: Math.min(100, (this.catcherInsight ? 82 : 64) + innerArtOpening + equipmentOpening), attack: stats.attack, defense: stats.defense, defending: false, bleedTurns: 0, slowTurns: 0, brokenTurns: 0, alive: true });
        if (this.scenario === 'bounty') {
            const zhaoMaxHp = 188 + Math.max(0, profile.level - 1) * 12;
            this.fighters.set('zhaozhen', { id: 'zhaozhen', name: '赵震', maxHp: zhaoMaxHp, hp: zhaoMaxHp, maxQi: 38, qi: 38, speed: 31, gauge: 48, attack: 43 + Math.max(0, profile.level - 1) * 2, defense: 18, defending: false, bleedTurns: 0, slowTurns: 0, brokenTurns: 0, alive: true });
        }
        this.fighters.set('heigou', { id: 'heigou', name: this.scenario === 'patrol' ? '黑衣斥候' : this.scenario === 'ambush' ? '黑衣客' : this.scenario === 'bounty' ? '刀疤六' : '黑狗', maxHp: enemyHp[0], hp: enemyHp[0], maxQi: 0, qi: 0, speed: this.scenario === 'patrol' ? 34 : this.scenario === 'ambush' ? 36 : this.scenario === 'bounty' ? 31 : 27, gauge: 22, attack: this.scenario === 'patrol' ? 28 : this.scenario === 'ambush' ? 37 : this.scenario === 'bounty' ? 33 : 31, defense: this.scenario === 'ambush' ? 14 : 9, defending: false, bleedTurns: 0, slowTurns: 0, brokenTurns: 0, alive: true });
        this.fighters.set('masan', { id: 'masan', name: this.scenario === 'patrol' ? '响铃暗哨' : this.scenario === 'bounty' ? '瘦猴' : '麻三', maxHp: enemyHp[1], hp: this.scenario === 'ambush' ? 0 : enemyHp[1], maxQi: 0, qi: 0, speed: this.scenario === 'patrol' ? 38 : this.scenario === 'bounty' ? 34 : 33, gauge: 38, attack: this.scenario === 'patrol' ? 25 : this.scenario === 'bounty' ? 29 : 27, defense: this.scenario === 'bounty' ? 8 : 7, defending: false, bleedTurns: 0, slowTurns: 0, brokenTurns: 0, alive: this.scenario !== 'ambush' });
        const combatQa = this.combatQaMode();
        if (combatQa) {
            this.get('daniu').gauge = combatQa === 'block' || combatQa === 'break' || combatQa === 'boss' ? 100 : 92;
            this.get('heigou').gauge = combatQa === 'block' ? 96 : combatQa === 'break' || combatQa === 'boss' ? 0 : 100;
            if (combatQa === 'break') this.get('heigou').speed = 0;
            if (combatQa === 'boss') this.get('heigou').hp = Math.ceil(this.get('heigou').maxHp * .8);
            this.get('masan').gauge = 0;
            if (combatQa === 'victory') {
                this.get('daniu').gauge = 100;
                this.get('heigou').gauge = 0;
                this.get('heigou').hp = 1;
                this.get('masan').hp = this.get('masan').alive ? 1 : 0;
            }
            if (combatQa === 'defeat') {
                this.get('daniu').hp = 1;
                this.get('daniu').gauge = 0;
                this.get('heigou').attack = 999;
                this.get('heigou').gauge = 100;
                if (this.get('masan').alive) {
                    this.get('masan').attack = 999;
                    this.get('masan').gauge = 96;
                }
                const zhao = this.fighters.get('zhaozhen');
                if (zhao) { zhao.hp = 1; zhao.gauge = 0; }
            }
        }
        const bondQa = this.bondQaMode();
        if (bondQa === 'family' && this.scenario === 'ambush') {
            this.get('daniu').hp = Math.ceil(this.get('daniu').maxHp * .25);
            this.get('daniu').gauge = 0;
            this.get('heigou').gauge = 100;
        }
        if (bondQa === 'catcher' && this.scenario === 'bounty') {
            this.get('daniu').gauge = 0;
            this.get('heigou').gauge = 100;
        }
    }

    private resetPresentation(): void {
        this.hideBondAssist();
        if (this.commands) this.commands.hidden = true;
        if (this.picker) this.picker.hidden = true;
        if (this.itemPicker) this.itemPicker.hidden = true;
        if (this.skillPicker) this.skillPicker.hidden = true;
        if (this.assistPicker) this.assistPicker.hidden = true;
        if (this.result) this.result.hidden = true;
        if (this.spoilsPanel) this.spoilsPanel.hidden = true;
        const resultPrimary = document.getElementById('result-primary') as HTMLButtonElement | null;
        if (resultPrimary) resultPrimary.disabled = false;
        const tutorial = document.getElementById('battle-tutorial');
        if (tutorial) tutorial.hidden = false;
        const intro = document.getElementById('battle-intro');
        if (intro) {
            intro.style.animation = 'none';
            void intro.offsetWidth;
            intro.style.animation = '';
        }
        document.querySelectorAll('.battle-actor').forEach((actor) => actor.classList.remove('dead', 'hurt', 'attack-lunge', 'attacking-right', 'defending', 'weakened', 'charging'));
        this.screen?.classList.remove('boss-phase-two');
        const masanActor = this.actor('masan'); if (masanActor) masanActor.style.display = this.scenario === 'ambush' ? 'none' : '';
        const zhaoActor = this.actor('zhaozhen'); if (zhaoActor) zhaoActor.hidden = this.scenario !== 'bounty';
        const zhaoPanel = document.getElementById('zhao-vitals'); if (zhaoPanel) zhaoPanel.hidden = this.scenario !== 'bounty';
        const enemyName = document.getElementById('heigou-name'); if (enemyName) enemyName.textContent = this.scenario === 'patrol' ? '黑衣斥候' : this.scenario === 'ambush' ? '黑衣客' : this.scenario === 'bounty' ? '刀疤六' : '黑狗';
        const secondEnemyName = document.getElementById('masan-name'); if (secondEnemyName) secondEnemyName.textContent = this.scenario === 'patrol' ? '响铃暗哨' : this.scenario === 'bounty' ? '瘦猴' : '麻三';
        const pickerHeigou = this.picker?.querySelector<HTMLButtonElement>('[data-target="heigou"]');
        if (pickerHeigou) pickerHeigou.textContent = this.scenario === 'patrol' ? '黑衣斥候' : this.scenario === 'ambush' ? '黑衣客' : this.scenario === 'bounty' ? '刀疤六' : '黑狗';
        const pickerMasan = this.picker?.querySelector<HTMLButtonElement>('[data-target="masan"]');
        if (pickerMasan) {
            pickerMasan.textContent = this.scenario === 'patrol' ? '响铃暗哨' : this.scenario === 'bounty' ? '瘦猴' : '麻三';
            pickerMasan.hidden = this.scenario === 'ambush';
            pickerMasan.disabled = this.scenario === 'ambush';
        }
        const headerTitle = document.getElementById('battle-title'); if (headerTitle) headerTitle.textContent = this.scenario === 'patrol' ? '暗哨截路' : this.scenario === 'ambush' ? '密林救援' : this.scenario === 'bounty' ? '洛水缉盗' : '流民劫粮';
        const battleLocation = document.getElementById('battle-location'); if (battleLocation) battleLocation.textContent = this.scenario === 'patrol' || this.scenario === 'ambush' ? '洛阳道 · 密林' : this.scenario === 'bounty' ? '东都洛阳 · 洛水码头' : '泽州 · 太行山道';
        const introNames = document.getElementById('battle-intro-names'); if (introNames) introNames.textContent = this.scenario === 'patrol' ? '黑衣斥候　响铃暗哨' : this.scenario === 'ambush' ? '黑衣客' : this.scenario === 'bounty' ? '刀疤六　瘦猴' : '黑狗　麻三';
        const introCopy = document.getElementById('battle-intro-copy'); if (introCopy) introCopy.textContent = this.scenario === 'patrol' ? '“铃已经响了，一个也别放走。”' : this.scenario === 'ambush' ? '“再近一步，她就没命。”' : this.scenario === 'bounty' ? '“官粮也是粮，谁抢到就是谁的！”' : '“把粮留下，人可以走。”';
        this.setFrame('daniu', 0);
        this.setFrame('zhaozhen', 0);
        this.setFrame('heigou', 0);
        this.setFrame('masan', 4);
        const mode = document.getElementById('battle-mode-label');
        if (mode) mode.textContent = this.training ? '演练战 · 可正常获胜' : this.scenario === 'patrol' ? '探索战 · 清除警戒暗哨' : this.scenario === 'ambush' ? '首领战 · 营救花丫' : this.scenario === 'bounty' ? '支线战 · 洛水盗粮案' : '剧情战 · 此战将推动主线';
        const speed = document.getElementById('battle-speed');
        if (speed) speed.textContent = `速度 ×${this.speedMultiplier}`;
        this.refreshPalmPresentation();
        this.refreshItemPresentation();
        this.refreshInnerArtPresentation();
        const tutorialTitle = document.querySelector<HTMLElement>('#battle-tutorial strong');
        const tutorialCopy = document.querySelector<HTMLElement>('#battle-tutorial span');
        if (tutorialTitle) tutorialTitle.textContent = this.catcherInsight ? '捕快提示 · 抢得先机' : '战斗要诀';
        if (tutorialCopy) tutorialCopy.textContent = this.catcherInsight
            ? '伤者认出黑衣首领的起手：沉肩后必接重刀。牛大牛初始行动值提高，可尽快用大悲掌造成「破势」；按 5 可请求符合当前场景的同行者援护。'
            : this.scenario === 'bounty'
                ? '赵震正式加入战阵。行动条亮起时，指令会自动切换到对应队员；赵震的「捕风刀」可削减敌方行动并造成破势。只有两名队员全部倒下才会战败。'
                : '留意右上角的敌方意图。大悲掌能造成「破势」并打断蓄力；防御可减伤并解除流血。按 5 可请求同行援护，每位同行者每战只能发动一次。';
    }

    private dismissTutorial(): void {
        this.tutorialOpen = false;
        const tutorial = document.getElementById('battle-tutorial');
        if (tutorial) tutorial.hidden = true;
        this.setLog('观察行动条。轮到牛大牛时，时间会暂停等待你的指令。');
        this.applyOpeningBondAssist();
        this.updateHud();
        this.chime(520, .07);
    }

    private async tick(): Promise<void> {
        if (document.getElementById('title-screen')?.hidden === false) return;
        if (document.getElementById('system-menu')?.hidden === false) return;
        if (!this.active || this.busy || this.choosing || this.tutorialOpen || !this.screen || !this.result?.hidden) return;
        for (const fighter of this.fighters.values()) {
            if (!fighter.alive || fighter.gauge >= 100) continue;
            const statusScale = fighter.slowTurns > 0 ? .68 : 1;
            fighter.gauge = Math.min(100, fighter.gauge + fighter.speed * statusScale * .045 * this.speedMultiplier);
        }
        this.updateHud();
        const readyParty = (['daniu', 'zhaozhen'] as PartyId[])
            .map((id) => this.fighters.get(id))
            .filter((fighter): fighter is Fighter => Boolean(fighter?.alive && fighter.gauge >= 100))
            .sort((a, b) => b.gauge - a.gauge)[0];
        if (readyParty) {
            this.openCommands(readyParty.id as PartyId);
            return;
        }
        const readyEnemy = ['masan', 'heigou']
            .map((id) => this.get(id as FighterId))
            .filter((fighter) => fighter.alive && fighter.gauge >= 100)
            .sort((a, b) => b.speed - a.speed)[0];
        if (readyEnemy) await this.enemyAction(readyEnemy);
    }

    private openCommands(actorId: PartyId): void {
        this.choosing = true;
        this.currentActor = actorId;
        const hero = this.get(actorId);
        let statusLog = '';
        if (hero.bleedTurns > 0) {
            const bleedDamage = Math.max(4, Math.round(hero.maxHp * .045));
            hero.bleedTurns -= 1;
            this.applyDamage(hero, bleedDamage, false);
            statusLog = `伤口流血，${hero.name}损失 ${bleedDamage} 点体力。`;
            if (!hero.alive) {
                hero.gauge = 0;
                this.choosing = false;
                if (this.commands) this.commands.hidden = true;
                this.setLog(`${hero.name}因伤势过重倒下！`);
                if (!this.partyAlive()) void this.finishBattle(false, false);
                else this.endAction();
                return;
            }
        }
        if (this.commands) this.commands.hidden = false;
        this.refreshCommandPresentation();
        this.setLog(statusLog || `轮到${hero.name}行动。请选择指令。`);
        const skill = document.querySelector<HTMLButtonElement>('[data-command="skill"]');
        if (skill) skill.disabled = !this.battleSkills(actorId).some((entry) => hero.qi >= entry.cost);
        const item = document.querySelector<HTMLButtonElement>('[data-command="item"]');
        if (item) item.disabled = this.healingItems().length <= 0 || hero.hp >= hero.maxHp;
        const assist = document.querySelector<HTMLButtonElement>('[data-command="assist"]');
        if (assist) assist.disabled = this.currentActor !== 'daniu' || this.availableActiveAssists().length <= 0;
        const relic = document.querySelector<HTMLButtonElement>('[data-command="relic"]');
        if (relic) relic.disabled = this.currentActor !== 'daniu' || !this.equippedRelicId || this.usedRelic;
        this.chime(730, .06);
    }

    private chooseCommand(command: Command): void {
        if (!this.active || !this.choosing || this.busy) return;
        if (command === 'attack') {
            this.pendingCommand = command;
            this.selectedSkill = null;
            if (this.commands) this.commands.hidden = true;
            if (this.picker) this.picker.hidden = false;
            this.setLog('攻击：选择一名敌人。');
            this.chime(480, .05);
            return;
        }
        if (command === 'skill') this.openSkillPicker();
        if (command === 'item') this.openItemPicker();
        if (command === 'defend') void this.defend();
        if (command === 'assist') this.openAssistPicker();
        if (command === 'flee') void this.tryFlee();
        if (command === 'relic') void this.useJourneyRelic();
    }

    private async chooseTarget(id: FighterId): Promise<void> {
        if (!this.pendingCommand || !this.get(id).alive) return;
        const command = this.pendingCommand;
        const skill = command === 'skill' ? this.selectedSkill : null;
        this.pendingCommand = null;
        this.selectedSkill = null;
        if (this.picker) this.picker.hidden = true;
        await this.partyAttack(this.currentActor, id, skill);
    }

    private async partyAttack(actorId: PartyId, targetId: FighterId, skillId: BattleSkillId | null): Promise<void> {
        this.beginAction();
        const hero = this.get(actorId);
        const target = this.get(targetId);
        const skill = skillId ? this.skillById(actorId, skillId) : null;
        if (skill) {
            hero.qi -= skill.cost;
            const skillCopy = skill.id === 'great-compassion-palm'
                ? `牛大牛丹田发热，使出「大悲掌」第 ${this.palmLevel} 重！`
                : actorId === 'zhaozhen'
                    ? '赵震踏前封住退路，使出「捕风刀」！'
                    : `牛大牛沉肩抢步，使出「${skill.name}」！`;
            this.setLog(skillCopy);
            this.setFrame(actorId, 6);
            this.flashSkill();
            await this.wait(360);
        } else {
            this.setLog(`${hero.name}向右侧逼近${target.name}，${actorId === 'zhaozhen' ? '挥刀抢攻' : '沉肩出掌'}！`);
            // 我方固定站在左侧：起手直接切到朝右冲掌帧，避免旧蓄势帧看起来像向左攻击。
            this.setFrame(actorId, 2);
            await this.wait(180);
        }
        this.setFrame(actorId, 2);
        this.actor(actorId)?.classList.add('attacking-right', 'attack-lunge');
        await this.wait(260);
        const critical = this.combatQaMode() !== 'boss' && Math.random() < .14;
        const skillBonus = !skill ? 0
            : skill.id === 'zhao-catch-wind' ? 31
                : skill.id === 'great-compassion-palm' ? this.palmDamageBonus() + this.formlessPalmBonus()
                    : skill.id === 'catcher-step' ? 18
                        : 14;
        const equipmentBonus = actorId !== 'daniu' ? 0 : skill ? (this.equipmentTraits.has('threaded-force') ? 8 : 0) : (this.equipmentTraits.has('steady-strike') ? 6 : 0);
        if (equipmentBonus > 0) this.showEquipmentTrait(skill ? 'threaded-force' : 'steady-strike', `本次攻击伤害 ＋${equipmentBonus}`);
        const raw = hero.attack + skillBonus + equipmentBonus + this.roll(-4, 6);
        const effectiveDefense = target.defense * (target.brokenTurns > 0 ? .55 : 1);
        const damage = Math.max(1, Math.round((raw - effectiveDefense * .55) * (critical ? 1.55 : 1)));
        this.applyDamage(target, damage, critical);
        if ((skill?.id === 'great-compassion-palm' || skill?.id === 'zhao-catch-wind') && target.alive) {
            const breakTurns = actorId === 'zhaozhen' ? 1 : this.palmBreakTurns();
            target.brokenTurns = Math.max(target.brokenTurns, breakTurns);
            if (actorId === 'zhaozhen') target.gauge = Math.max(0, target.gauge - 32);
            this.actor(targetId)?.classList.add('weakened');
            const interrupted = targetId === 'heigou' && this.bossCharging;
            if (interrupted) this.interruptBossCharge(target);
            this.updateHud();
            this.setLog(interrupted
                ? `大悲掌正中气门！${target.name}的「断魂斩」被打断，并陷入破势！`
                : actorId === 'zhaozhen'
                    ? `捕风刀封住${target.name}去路：行动值下降并陷入「破势」！`
                    : `大悲掌震散${target.name}的架势：「破势」${breakTurns} 回合！`);
        } else if (skill?.id === 'catcher-step' && target.alive) {
            target.gauge = Math.max(0, target.gauge - 42);
            hero.gauge = 24;
            this.updateHud();
            this.setLog(`捕风步抢到${target.name}侧后：敌方行动值大幅下降，大牛保留部分身法！`);
        } else if (skill?.id === 'farmers-fist' && target.alive) {
            target.gauge = Math.max(0, target.gauge - 16);
            this.updateHud();
            this.setLog(`庄稼把式不求花巧，硬生生把${target.name}逼退半步。`);
        }
        if (actorId === 'daniu' && target.alive) this.applyCatcherRhythm([target]);
        const phaseChanged = this.advanceBossPhaseIfNeeded(targetId);
        if (phaseChanged) this.setLog('黑衣客抹去嘴角鲜血，气息陡变：第二阶段！他正在寻找蓄力机会。');
        this.hitFeedback(targetId, Boolean(skill));
        await this.wait(390);
        this.actor(actorId)?.classList.remove('attack-lunge', 'attacking-right');
        // 收招直接回到正面待机，不再闪回可能被误读为向左出手的旧帧。
        this.setFrame(actorId, 0);
        await this.wait(160);
        this.setFrame(actorId, 0);
        if (skill?.id !== 'catcher-step') hero.gauge = 0;
        hero.defending = false;
        if (hero.slowTurns > 0) hero.slowTurns -= 1;
        this.actor(actorId)?.classList.remove('defending');
        this.playerTurns += 1;
        if (skill && actorId === 'daniu') {
            if (skill.id === 'great-compassion-palm') this.applyPalmMastery(12);
            else gainMastery(skill.id, skill.id === 'catcher-step' ? 9 : 7);
            if (this.equippedInnerArtId === 'formless-heart') this.applyInnerArtMastery(8, '运气无滞，武学真气消耗降低');
        }
        this.updateHud();
        if (this.checkVictory()) return;
        if (this.scenario === 'story' && this.playerTurns >= 3) {
            await this.wait(500);
            await this.scriptedDefeat();
            return;
        }
        this.endAction();
    }

    private async enemyAction(enemy: Fighter): Promise<void> {
        this.busy = true;
        const hero = this.chooseEnemyTarget();
        const intent = this.enemyIntents.get(enemy.id) ?? 'attack';
        if (intent === 'charge') {
            this.bossCharging = true;
            this.actor(enemy.id)?.classList.add('charging');
            this.setFrame(enemy.id, 1);
            this.setLog(`${enemy.name}骤然退开半步，刀锋压低，周身杀气不断攀升！`);
            this.chime(110, .32, 'sawtooth');
            await this.wait(650);
            enemy.gauge = 46;
            hero.gauge = Math.max(hero.gauge, 72);
            this.consumeBrokenTurn(enemy);
            this.enemyTurns.set(enemy.id, (this.enemyTurns.get(enemy.id) ?? 0) + 1);
            this.enemyIntents.set(enemy.id, 'execution');
            this.updateHud();
            this.busy = false;
            return;
        }
        const isBleedStrike = intent === 'bleed';
        const isSlowStrike = intent === 'slow';
        const isHeavy = intent === 'heavy';
        const isExecution = intent === 'execution';
        const actionCopy = isExecution ? '暴喝一声，使出蓄力已久的「断魂斩」！' : isBleedStrike ? '压低刀锋，朝腰肋横切！' : isSlowStrike ? '扬起沙土，随即扫向下盘！' : isHeavy ? '抡圆兵器，重重砸来！' : '抓住空当扑了上来！';
        this.setLog(`${enemy.name}${actionCopy}`);
        this.setFrame(enemy.id, enemy.id === 'heigou' ? 1 : 5);
        await this.wait(isExecution ? 390 : 230);
        this.setFrame(enemy.id, enemy.id === 'heigou' ? 2 : 6);
        this.actor(enemy.id)?.classList.add('attack-lunge');
        await this.wait(260);
        const bracedDefense = hero.id === 'daniu' && this.equipmentTraits.has('brace-defense');
        const defenseScale = hero.defending ? (isExecution ? (bracedDefense ? .2 : .26) : (bracedDefense ? .32 : .42)) : 1;
        if (hero.defending && bracedDefense) this.showEquipmentTrait('brace-defense', '架臂卸力，防御效果提高');
        let damage = Math.max(1, Math.round((enemy.attack + this.roll(-3, 5) + (isExecution ? 28 : isHeavy ? 10 : 0) - hero.defense * .55) * defenseScale));
        damage = hero.id === 'daniu' ? await this.applyCatcherIntercept(intent, damage) : damage;
        damage = hero.id === 'daniu' ? this.applySteadfastBreath(damage) : damage;
        damage = hero.id === 'daniu' ? this.applyPaddedGuard(damage) : damage;
        this.applyDamage(hero, damage, isHeavy || isExecution);
        const familyRescued = hero.id === 'daniu' ? await this.applyFamilyRescue() : false;
        this.hitFeedback(hero.id, isHeavy || isExecution);
        if (isExecution) {
            this.setLog(hero.defending
                ? `${hero.name}护住要害，硬接「断魂斩」，只受 ${damage} 点伤害！`
                : `「断魂斩」正面命中！${hero.name}受到 ${damage} 点重创！`);
            this.bossCharging = false;
            this.actor(enemy.id)?.classList.remove('charging');
        }
        if (hero.alive && !hero.defending && isBleedStrike && !familyRescued) {
            if (hero.id === 'daniu' && this.equipmentTraits.has('herbal-ward') && !this.herbalWardTriggered) {
                this.herbalWardTriggered = true;
                this.showEquipmentTrait('herbal-ward', '药香护住心神，本次流血无效');
                this.setLog('辟瘟香囊的药气散开：本次「流血」被抵消！');
            } else {
                hero.bleedTurns = Math.max(hero.bleedTurns, 2);
                this.updateHud();
                this.setLog(`${enemy.name}的刀锋割开伤口：牛大牛陷入「流血」！`);
            }
        }
        if (hero.alive && !hero.defending && isSlowStrike) {
            if (hero.id === 'daniu' && this.equipmentTraits.has('sure-footing') && !this.sureFootingTriggered) {
                this.sureFootingTriggered = true;
                this.showEquipmentTrait('sure-footing', '绑腿稳住下盘，本次迟滞无效');
                this.setLog('粗布绑腿勒稳脚踝：本次「迟滞」被抵消！');
            } else {
                hero.slowTurns = Math.max(hero.slowTurns, 2);
                hero.gauge = Math.max(0, hero.gauge - 24);
                this.updateHud();
                this.setLog(`${enemy.name}扫中下盘：牛大牛陷入「迟滞」！`);
            }
        }
        await this.wait(400);
        this.actor(enemy.id)?.classList.remove('attack-lunge');
        this.setFrame(enemy.id, enemy.id === 'heigou' ? 0 : 4);
        enemy.gauge = 0;
        this.consumeBrokenTurn(enemy);
        this.enemyTurns.set(enemy.id, (this.enemyTurns.get(enemy.id) ?? 0) + 1);
        this.planEnemyIntent(enemy);
        if (hero.defending) {
            hero.defending = false;
            this.actor(hero.id)?.classList.remove('defending');
        }
        this.updateHud();
        if (!this.partyAlive()) {
            await this.finishBattle(false, false);
            return;
        }
        this.busy = false;
    }

    private applyOpeningBondAssist(): void {
        if (this.scenario !== 'training' || (this.bondValues['zhou-qing'] ?? 0) < 1) return;
        const hero = this.get('daniu');
        const bond = this.bondValues['zhou-qing'] ?? 0;
        hero.gauge = Math.min(100, hero.gauge + (bond >= 4 ? 28 : 18));
        hero.qi = Math.min(hero.maxQi, hero.qi + (bond >= 4 ? 10 : 6));
        this.usedBondAssists.add('zhou-guidance');
        this.showBondAssist('青', '周青 · 看清步法', bond >= 4 ? '初始行动提前，真气恢复 10 点' : '初始行动提前，真气恢复 6 点', 'guide');
    }

    private async applyCatcherIntercept(intent: EnemyIntent, damage: number): Promise<number> {
        const bond = this.bondValues['zhao-zhen'] ?? 0;
        if (this.fighters.get('zhaozhen')?.alive || this.scenario !== 'bounty' || bond < 1 || this.usedBondAssists.has('zhao-intercept') || !['heavy', 'bleed', 'execution'].includes(intent)) return damage;
        this.usedBondAssists.add('zhao-intercept');
        const reduction = bond >= 4 ? .45 : .3;
        const reducedDamage = Math.max(1, Math.round(damage * (1 - reduction)));
        this.showBondAssist('赵', '赵震 · 横刀截势', `替大牛卸去 ${damage - reducedDamage} 点伤害`, 'catcher');
        this.setLog('赵震从侧面撞开敌刃：“盯住他的肩，别只看刀！”');
        this.chime(510, .13, 'triangle');
        await this.wait(360);
        return reducedDamage;
    }

    private async applyFamilyRescue(): Promise<boolean> {
        const familyBond = ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].reduce((total, id) => total + (this.bondValues[id] ?? 0), 0);
        const hero = this.get('daniu');
        if (this.scenario !== 'ambush' || familyBond < 12 || this.usedBondAssists.has('family-rescue') || hero.hp > hero.maxHp * .35) return false;
        this.usedBondAssists.add('family-rescue');
        const heal = Math.max(30, Math.round(hero.maxHp * (familyBond >= 16 ? .28 : .22)));
        hero.alive = true;
        hero.hp = Math.min(hero.maxHp, Math.max(1, hero.hp) + heal);
        hero.bleedTurns = 0;
        hero.slowTurns = Math.max(0, hero.slowTurns - 1);
        this.actor('daniu')?.classList.remove('dead');
        this.showNumber('daniu', heal, false, true);
        this.showBondAssist('花', '花丫 · 哥，别倒下！', '恢复体力并清除流血', 'family');
        this.setLog('花丫带着哭腔的呼喊穿过刀光。大牛咬牙重新站稳。');
        this.updateHud();
        this.chime(620, .12); window.setTimeout(() => this.chime(780, .14), 120);
        await this.wait(420);
        return true;
    }

    private showBondAssist(icon: string, title: string, copy: string, tone: 'family' | 'catcher' | 'guide'): void {
        const banner = document.getElementById('bond-assist-banner');
        if (!banner) return;
        if (this.bondAssistTimer !== null) window.clearTimeout(this.bondAssistTimer);
        banner.className = `bond-assist-banner ${tone}`;
        const iconElement = document.getElementById('bond-assist-icon');
        const titleElement = document.getElementById('bond-assist-title');
        const copyElement = document.getElementById('bond-assist-copy');
        if (iconElement) iconElement.textContent = icon;
        if (titleElement) titleElement.textContent = title;
        if (copyElement) copyElement.textContent = copy;
        banner.hidden = false;
        this.bondAssistTimer = window.setTimeout(() => this.hideBondAssist(), 2600 / this.speedMultiplier);
    }

    private hideBondAssist(): void {
        if (this.bondAssistTimer !== null) window.clearTimeout(this.bondAssistTimer);
        this.bondAssistTimer = null;
        const banner = document.getElementById('bond-assist-banner');
        if (banner) banner.hidden = true;
    }

    private async defend(): Promise<void> {
        this.beginAction();
        const hero = this.get(this.currentActor);
        const clearedBleed = hero.bleedTurns > 0;
        hero.defending = true;
        hero.bleedTurns = 0;
        if (hero.slowTurns > 0) hero.slowTurns -= 1;
        hero.gauge = 22;
        this.setFrame(hero.id, 4);
        this.actor(hero.id)?.classList.add('defending');
        this.setLog(clearedBleed ? `${hero.name}压住伤口并护住要害：「流血」已解除！` : `${hero.name}护住要害：下一次受到的伤害降低，行动条保留一部分。`);
        this.chime(360, .14, 'triangle');
        this.playerTurns += 1;
        this.updateHud();
        await this.wait(450);
        if (this.scenario === 'story' && this.playerTurns >= 3) {
            await this.scriptedDefeat();
            return;
        }
        this.endAction();
    }

    private async useJourneyRelic(): Promise<void> {
        if (this.currentActor !== 'daniu' || !this.equippedRelicId || this.usedRelic) return;
        const definition = JOURNEY_RELICS.find((entry) => entry.id === this.equippedRelicId);
        if (!definition) return;
        this.beginAction();
        this.usedRelic = true;
        const hero = this.get('daniu');
        const targets = (['heigou', 'masan'] as FighterId[]).map((id) => this.get(id)).filter((fighter) => fighter.alive);
        this.setLog(`牛大牛发动行旅器物「${definition.name}」！`);
        this.showRelicActivation(definition.mark, definition.name);
        this.setFrame('daniu', 6);
        this.flashSkill();
        await this.wait(430);
        if (definition.id === 'flint-spark') {
            targets.forEach((target) => {
                const damage = 10 + this.equippedRelicLevel * 4;
                this.applyDamage(target, damage, false);
                if (target.alive) {
                    target.gauge = Math.max(0, target.gauge - 12 - this.equippedRelicLevel * 2);
                    target.brokenTurns = Math.max(target.brokenTurns, 1);
                    this.actor(target.id)?.classList.add('weakened');
                }
                this.hitFeedback(target.id, true);
            });
            this.advanceBossPhaseIfNeeded('heigou');
            this.setLog(`火星照眼：敌方全体受创并陷入破势，行动值下降！`);
        } else if (definition.id === 'black-whistle') {
            const delay = 32 + this.equippedRelicLevel * 4;
            targets.forEach((target) => { target.gauge = Math.max(0, target.gauge - delay); });
            this.setLog(`黑竹哨发出相反号令：敌方全体行动值 −${delay}！`);
        } else {
            const before = hero.hp;
            const healing = 38 + this.equippedRelicLevel * 14;
            hero.hp = Math.min(hero.maxHp, hero.hp + healing);
            hero.bleedTurns = 0;
            hero.slowTurns = 0;
            this.showNumber('daniu', hero.hp - before, false, true);
            this.setLog(`握紧归心石，想起仍在等待的家人：恢复 ${hero.hp - before} 体力并清除异常！`);
        }
        const beforeLevel = this.equippedRelicLevel;
        const profile = gainJourneyRelicMastery(definition.id, 14);
        this.relicMasteryGained += 14;
        this.equippedRelicLevel = profile.relics[definition.id]?.level ?? this.equippedRelicLevel;
        if (this.equippedRelicLevel > beforeLevel) this.showRelicActivation('升', `${definition.name} · 第 ${this.equippedRelicLevel} 重`);
        hero.gauge = 0;
        hero.defending = false;
        if (hero.slowTurns > 0) hero.slowTurns -= 1;
        this.setFrame('daniu', 0);
        this.playerTurns += 1;
        this.updateHud();
        await this.wait(420);
        if (this.checkVictory()) return;
        if (this.scenario === 'story' && this.playerTurns >= 3) {
            await this.scriptedDefeat();
            return;
        }
        this.endAction();
    }

    private showRelicActivation(mark: string, name: string): void {
        if (!this.effects) return;
        const banner = document.createElement('div');
        banner.className = 'relic-activation';
        banner.innerHTML = `<i>${mark}</i><span><small>行旅器物</small><strong>${name}</strong></span>`;
        this.effects.appendChild(banner);
        window.setTimeout(() => banner.remove(), 1900 / this.speedMultiplier);
        this.chime(560, .08, 'triangle'); window.setTimeout(() => this.chime(760, .12, 'triangle'), 110);
    }

    private battleSkills(actorId: PartyId): BattleSkillOption[] {
        if (actorId === 'zhaozhen') return [{ id: 'zhao-catch-wind', name: '捕风刀', cost: 14, detail: '单体重击 · 破势 1 回合 · 行动值 −32', mark: '刀', target: 'enemy' }];
        const skills: BattleSkillOption[] = [
            { id: 'farmers-fist', name: '庄稼把式', cost: this.innerArtSkillCost(4), detail: '稳健单击 · 推迟敌方行动', mark: '拳', target: 'enemy' },
            { id: 'shoulder-pole-sweep', name: '横担扫', cost: this.innerArtSkillCost(8), detail: '横扫全体 · 各退行动值', mark: '扫', target: 'all' },
            { id: 'catcher-step', name: '捕风步', cost: this.innerArtSkillCost(7), detail: '抢位突击 · 大幅退行动 · 保留身法', mark: '步', target: 'enemy' },
            { id: 'great-compassion-palm', name: `大悲掌（残）· ${this.palmLevel}重`, cost: this.innerArtSkillCost(this.palmQiCost()), detail: `重击 · 破势 ${this.palmBreakTurns()} 回合 · 可断蓄力`, mark: '掌', target: 'enemy' },
        ];
        return skills.filter((skill) => this.unlockedSkills.has(skill.id));
    }

    private skillById(actorId: PartyId, id: BattleSkillId): BattleSkillOption | null {
        return this.battleSkills(actorId).find((skill) => skill.id === id) ?? null;
    }

    private openSkillPicker(): void {
        const actor = this.get(this.currentActor);
        const skills = this.battleSkills(this.currentActor);
        if (!skills.some((skill) => actor.qi >= skill.cost)) return;
        if (this.currentActor === 'zhaozhen') {
            this.selectedSkill = 'zhao-catch-wind';
            this.pendingCommand = 'skill';
            if (this.commands) this.commands.hidden = true;
            if (this.picker) this.picker.hidden = false;
            this.setLog('捕风刀：选择一名敌人。');
            return;
        }
        if (!this.skillPicker) return;
        this.pendingCommand = 'skill';
        this.selectedSkill = null;
        if (this.commands) this.commands.hidden = true;
        const list = document.getElementById('battle-skill-list');
        if (list) list.innerHTML = skills.map((skill) => `<button type="button" data-battle-skill="${skill.id}" ${actor.qi >= skill.cost ? '' : 'disabled'}><i>${skill.mark}</i><span><b>${skill.name}</b><small>${skill.detail}</small></span><em>${skill.cost} 气</em></button>`).join('');
        this.skillPicker.hidden = false;
        this.setLog('选择一式武学。不同招式可破势、扫击或改变行动顺序。');
        this.chime(520, .05);
    }

    private async selectBattleSkill(id: BattleSkillId): Promise<void> {
        const hero = this.get(this.currentActor);
        const skill = this.skillById(this.currentActor, id);
        if (!skill || hero.qi < skill.cost) return;
        this.selectedSkill = skill.id;
        if (this.skillPicker) this.skillPicker.hidden = true;
        if (skill.target === 'all') {
            this.pendingCommand = null;
            this.selectedSkill = null;
            await this.partySweep(skill);
            return;
        }
        if (this.picker) this.picker.hidden = false;
        this.setLog(`${skill.name}：选择一名敌人。`);
        this.chime(480, .05);
    }

    private async partySweep(skill: BattleSkillOption): Promise<void> {
        this.beginAction();
        const hero = this.get('daniu');
        hero.qi -= skill.cost;
        this.setLog('牛大牛抄起横担，借转腰之势使出「横担扫」！');
        this.setFrame('daniu', 2);
        this.flashSkill();
        this.actor('daniu')?.classList.add('attacking-right', 'attack-lunge');
        await this.wait(420);
        const targets = (['heigou', 'masan'] as FighterId[]).map((id) => this.get(id)).filter((fighter) => fighter.alive);
        targets.forEach((target) => {
            const equipmentBonus = this.equipmentTraits.has('threaded-force') ? 8 : 0;
            const damage = Math.max(1, Math.round(hero.attack * .72 + 12 + equipmentBonus - target.defense * .35 + this.roll(-2, 4)));
            this.applyDamage(target, damage, false);
            if (target.alive) target.gauge = Math.max(0, target.gauge - 20);
            this.hitFeedback(target.id, true);
        });
        if (this.equipmentTraits.has('threaded-force')) this.showEquipmentTrait('threaded-force', '横扫全体伤害 ＋8');
        this.applyCatcherRhythm(targets.filter((target) => target.alive));
        const phaseChanged = this.advanceBossPhaseIfNeeded('heigou');
        this.setLog(phaseChanged ? '横担扫开敌阵，黑衣客受创后气息陡变：第二阶段！' : `横担横扫 ${targets.length} 名敌人，并压低他们的行动值！`);
        await this.wait(450);
        this.actor('daniu')?.classList.remove('attacking-right', 'attack-lunge');
        this.setFrame('daniu', 0);
        hero.gauge = 0;
        hero.defending = false;
        if (hero.slowTurns > 0) hero.slowTurns -= 1;
        this.playerTurns += 1;
        gainMastery('shoulder-pole-sweep', 10);
        if (this.equippedInnerArtId === 'formless-heart') this.applyInnerArtMastery(8, '无相运息贯通横扫，真气消耗降低');
        this.updateHud();
        if (this.checkVictory()) return;
        if (this.scenario === 'story' && this.playerTurns >= 3) {
            await this.wait(500);
            await this.scriptedDefeat();
            return;
        }
        this.endAction();
    }

    private openItemPicker(): void {
        const items = this.healingItems();
        if (!items.length || !this.itemPicker) return;
        this.pendingCommand = 'item';
        if (this.commands) this.commands.hidden = true;
        const list = document.getElementById('battle-item-list');
        if (list) list.innerHTML = items.map(({ id, quantity }) => {
            const item = ITEM_DEFINITIONS[id];
            return `<button type="button" data-battle-item="${id}"><i>${item.name.slice(0, 1)}</i><span><b>${item.name}</b><small>恢复 ${item.heal} 体力</small></span><em>×${quantity}</em></button>`;
        }).join('');
        this.itemPicker.hidden = false;
        this.setLog('选择一件药品。使用药品会消耗本次行动。');
        this.chime(520, .05);
    }

    private activeAssistOptions(): ActiveAssistOption[] {
        const familyBond = ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].reduce((total, id) => total + (this.bondValues[id] ?? 0), 0);
        const zhaoBond = this.bondValues['zhao-zhen'] ?? 0;
        const zhouBond = this.bondValues['zhou-qing'] ?? 0;
        const cooldownReady = this.assistCooldownTurns <= 0;
        const options: ActiveAssistOption[] = [];
        if (this.scenario === 'story' || this.scenario === 'training' || this.scenario === 'ambush') options.push({
            id: 'family', icon: '家', name: '牛家 · 一声牵挂', tone: 'family',
            effect: `恢复体力、清除流血与迟滞（亲情羁绊 ${familyBond}）`,
            requirement: familyBond < 4 ? '亲情羁绊不足' : this.usedBondAssists.has('active-family') || this.usedBondAssists.has('family-rescue') ? '本场已经发动' : this.assistCooldownTurns > 0 ? `援护冷却 ${this.assistCooldownTurns} 回合` : '可发动',
            available: familyBond >= 4 && !this.usedBondAssists.has('active-family') && !this.usedBondAssists.has('family-rescue') && cooldownReady,
        });
        if (this.scenario === 'patrol' || this.scenario === 'ambush') options.push({
            id: 'zhao', icon: '赵', name: '赵震 · 横刀破阵', tone: 'catcher',
            effect: `攻击全体并推迟敌方行动（羁绊 ${zhaoBond}）`,
            requirement: zhaoBond < 1 ? '尚未取得赵震信任' : this.usedBondAssists.has('active-zhao') ? '本场已经发动' : this.assistCooldownTurns > 0 ? `援护冷却 ${this.assistCooldownTurns} 回合` : '可发动',
            available: zhaoBond >= 1 && !this.usedBondAssists.has('active-zhao') && cooldownReady,
        });
        if (this.scenario === 'training') options.push({
            id: 'zhou', icon: '青', name: '周青 · 点破虚实', tone: 'guide',
            effect: `恢复真气并使敌方陷入破势（羁绊 ${zhouBond}）`,
            requirement: zhouBond < 1 ? '尚未结识周青' : this.usedBondAssists.has('active-zhou') ? '本场已经发动' : this.assistCooldownTurns > 0 ? `援护冷却 ${this.assistCooldownTurns} 回合` : '可发动',
            available: zhouBond >= 1 && !this.usedBondAssists.has('active-zhou') && cooldownReady,
        });
        return options;
    }

    private availableActiveAssists(): ActiveAssistOption[] {
        return this.activeAssistOptions().filter((option) => option.available);
    }

    private openAssistPicker(): void {
        if (this.currentActor !== 'daniu' || !this.assistPicker) return;
        const options = this.activeAssistOptions();
        if (!options.some((option) => option.available)) return;
        this.pendingCommand = 'assist';
        if (this.commands) this.commands.hidden = true;
        const list = document.getElementById('battle-assist-list');
        if (list) list.innerHTML = options.map((option) => `<button type="button" data-battle-assist="${option.id}" class="${option.tone}" ${option.available ? '' : 'disabled'}><i>${option.icon}</i><span><b>${option.name}</b><small>${option.effect}</small></span><em>${option.requirement}</em></button>`).join('');
        this.assistPicker.hidden = false;
        this.setLog('选择一名同行者发动援护。援护会消耗大牛本次行动。');
        this.chime(565, .06, 'triangle');
    }

    private async useActiveAssist(id: ActiveAssistId): Promise<void> {
        const option = this.activeAssistOptions().find((entry) => entry.id === id);
        if (!option?.available || this.currentActor !== 'daniu') return;
        this.pendingCommand = null;
        this.beginAction();
        const hero = this.get('daniu');
        this.usedBondAssists.add(`active-${id}`);
        this.assistCooldownTurns = 2;
        if (id === 'family') {
            this.usedBondAssists.add('family-rescue');
            const familyBond = ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].reduce((total, member) => total + (this.bondValues[member] ?? 0), 0);
            const heal = Math.max(26, Math.round(hero.maxHp * Math.min(.34, .16 + familyBond * .009)));
            hero.hp = Math.min(hero.maxHp, hero.hp + heal);
            hero.bleedTurns = 0;
            hero.slowTurns = 0;
            this.showNumber('daniu', heal, false, true);
            this.showBondAssist('家', '牛家 · 一声牵挂', `恢复 ${heal} 点体力，清除流血与迟滞`, 'family');
            this.setLog('王婶与弟妹的呼喊从身后传来。大牛稳住呼吸，再次护到家人身前。');
            this.chime(620, .12); window.setTimeout(() => this.chime(780, .14), 120);
        } else if (id === 'zhao') {
            const bond = this.bondValues['zhao-zhen'] ?? 0;
            const damage = 18 + bond * 5;
            (['heigou', 'masan'] as FighterId[]).forEach((enemyId) => {
                const enemy = this.get(enemyId);
                if (!enemy.alive) return;
                this.applyDamage(enemy, damage, true);
                enemy.gauge = Math.max(0, enemy.gauge - (20 + bond * 2));
                enemy.brokenTurns = Math.max(enemy.brokenTurns, 1);
                this.actor(enemyId)?.classList.add('weakened');
                this.showNumber(enemyId, damage, true, false);
                this.hitFeedback(enemyId, true);
            });
            this.showBondAssist('赵', '赵震 · 横刀破阵', `全体受创 ${damage}，行动推迟并陷入破势`, 'catcher');
            this.setLog('赵震荡开缠斗者，横刀切入敌阵：“大牛，看准现在！”');
            this.chime(430, .11, 'triangle'); window.setTimeout(() => this.chime(610, .16, 'triangle'), 120);
        } else {
            const bond = this.bondValues['zhou-qing'] ?? 0;
            const qi = 8 + bond * 2;
            hero.qi = Math.min(hero.maxQi, hero.qi + qi);
            (['heigou', 'masan'] as FighterId[]).forEach((enemyId) => {
                const enemy = this.get(enemyId);
                if (!enemy.alive) return;
                enemy.gauge = Math.max(0, enemy.gauge - 16);
                enemy.brokenTurns = Math.max(enemy.brokenTurns, 1);
                this.actor(enemyId)?.classList.add('weakened');
            });
            this.showBondAssist('青', '周青 · 点破虚实', `真气恢复 ${qi}，全体敌人陷入破势`, 'guide');
            this.setLog('周青盯住对方脚步：“左肩是虚，落脚才是真。现在出掌！”');
            this.chime(540, .1, 'sine'); window.setTimeout(() => this.chime(720, .14), 120);
        }
        hero.gauge = 0;
        hero.defending = false;
        this.playerTurns += 1;
        this.updateHud();
        await this.wait(620);
        if (this.checkVictory()) return;
        if (this.scenario === 'story' && this.playerTurns >= 3) {
            await this.wait(400);
            await this.scriptedDefeat();
            return;
        }
        this.endAction();
    }

    private async useBattleItem(id: string): Promise<void> {
        const item = ITEM_DEFINITIONS[id];
        if (!item?.heal || !consumeItem(id)) return;
        this.pendingCommand = null;
        this.beginAction();
        const hero = this.get(this.currentActor);
        const traitBoost = hero.id === 'daniu' && this.equipmentTraits.has('medicine-sense') ? 1.2 : 1;
        const heal = Math.min(Math.round(item.heal * traitBoost), hero.maxHp - hero.hp);
        hero.hp += heal;
        if (hero.slowTurns > 0) hero.slowTurns -= 1;
        hero.gauge = 0;
        this.showNumber(hero.id, heal, false, true);
        if (traitBoost > 1) this.showEquipmentTrait('medicine-sense', `识药增效，本次恢复提高至 ${heal} 点`);
        this.setLog(`${hero.name}使用${item.name}，恢复 ${heal} 点体力。`);
        this.chime(610, .12, 'sine');
        this.playerTurns += 1;
        this.refreshItemPresentation();
        this.updateHud();
        await this.wait(520);
        if (this.scenario === 'story' && this.playerTurns >= 3) {
            await this.scriptedDefeat();
            return;
        }
        this.endAction();
    }

    private async tryFlee(): Promise<void> {
        this.beginAction();
        this.setLog(this.training ? '演练尚未完成，不能中途逃跑。' : '家人就在身后，牛大牛不能逃。');
        this.chime(160, .12, 'square');
        await this.wait(700);
        const hero = this.get(this.currentActor);
        hero.gauge = 45;
        if (hero.slowTurns > 0) hero.slowTurns -= 1;
        this.endAction();
    }

    private async scriptedDefeat(): Promise<void> {
        this.busy = true;
        const hero = this.get('daniu');
        const enemy = this.get('heigou');
        this.setLog('黑狗趁大牛回身护住粮袋，一棍砸向他的后脑！');
        this.setFrame('heigou', 1);
        await this.wait(420);
        this.setFrame('heigou', 2);
        this.actor('heigou')?.classList.add('attack-lunge');
        await this.wait(250);
        const damage = Math.max(1, hero.hp);
        this.applyDamage(hero, damage, true);
        this.hitFeedback('daniu', true);
        await this.wait(700);
        enemy.gauge = 0;
        this.actor('heigou')?.classList.remove('attack-lunge');
        this.setFrame('heigou', 0);
        await this.finishBattle(false, true);
    }

    private applyDamage(target: Fighter, damage: number, critical: boolean): void {
        target.hp = Math.max(0, target.hp - damage);
        if (target.hp === 0) target.alive = false;
        this.showNumber(target.id, damage, critical, false);
        this.updateHud();
        if (!target.alive) {
            this.actor(target.id)?.classList.add('dead');
            this.setFrame(target.id, target.id === 'daniu' ? 7 : target.id === 'heigou' ? 3 : 7);
        }
    }

    private hitFeedback(id: FighterId, heavy: boolean): void {
        const actor = this.actor(id);
        actor?.classList.add('hurt');
        if (this.get(id).alive) this.setFrame(id, id === 'daniu' ? 5 : id === 'heigou' ? 3 : 7);
        window.setTimeout(() => {
            actor?.classList.remove('hurt');
            if (this.get(id).alive) this.setFrame(id, id === 'daniu' ? 0 : id === 'heigou' ? 0 : 4);
        }, 390);
        if (heavy) {
            this.screen?.classList.add('screen-shake');
            window.setTimeout(() => this.screen?.classList.remove('screen-shake'), 330);
        }
        this.chime(heavy ? 92 : 125, heavy ? .18 : .1, 'square');
    }

    private checkVictory(): boolean {
        if (this.get('heigou').alive || this.get('masan').alive) return false;
        void this.finishBattle(true, false);
        return true;
    }

    private partyAlive(): boolean {
        return (['daniu', 'zhaozhen'] as PartyId[]).some((id) => this.fighters.get(id)?.alive);
    }

    private chooseEnemyTarget(): Fighter {
        const alive = (['daniu', 'zhaozhen'] as PartyId[]).map((id) => this.fighters.get(id)).filter((fighter): fighter is Fighter => Boolean(fighter?.alive));
        if (alive.length === 1) return alive[0];
        return Math.random() < .58 ? this.get('daniu') : this.get('zhaozhen');
    }

    private async finishBattle(victory: boolean, scripted: boolean): Promise<void> {
        this.busy = true;
        this.choosing = false;
        this.stopTimer();
        this.lastResult = { victory, scripted, training: this.training, scenario: this.scenario };
        if (this.commands) this.commands.hidden = true;
        if (this.picker) this.picker.hidden = true;
        if (this.itemPicker) this.itemPicker.hidden = true;
        if (this.assistPicker) this.assistPicker.hidden = true;
        this.persistBattleVitals(victory, scripted);
        if (victory) recordEnemyDefeat(this.enemyArchiveIds());
        await this.wait(450);
        if (!this.result) return;
        const kicker = document.getElementById('result-kicker');
        const title = document.getElementById('result-title');
        const copy = document.getElementById('result-copy');
        const rewards = document.getElementById('result-rewards');
        const primary = document.getElementById('result-primary');
        const trainingButton = document.getElementById('result-training');
        if (victory) {
            const profile = this.training ? grantTrainingVictory() : this.scenario === 'patrol' ? grantPatrolVictory() : this.scenario === 'bounty' ? grantBountyVictory() : loadRpgProfile();
            if (kicker) kicker.textContent = '战斗胜利';
            if (title) title.textContent = '捷';
            if (copy) copy.textContent = this.scenario === 'patrol' ? '两名暗哨倒在铜铃总绳旁。大牛从其中一人腰间取下一枚刻着三道斜纹的黑竹哨。' : this.scenario === 'ambush' ? '黑衣客被逼退到花丫身前，却仍死死扣着她的咽喉。丹田深处的热流再次涌起。' : this.scenario === 'bounty' ? '盗粮贼被制服，赵震从货车夹层里找到了一页记着官仓暗号的残账。' : '两个山匪丢下抢来的东西，仓皇逃进山林。';
            if (rewards) {
                const bountyExperience = profile.milestones.includes('choice-relief-investigate') ? 88 : 64;
                const bountyMoney = profile.milestones.includes('choice-relief-official') ? 46 : 28;
                rewards.innerHTML = this.scenario === 'patrol' ? `<span>阅历 ＋38</span><span>铜钱 ＋12</span><span>黑竹传讯哨 ×1</span><span>当前等级 ${profile.level}</span>` : this.scenario === 'ambush' ? '<span>花丫仍被挟持</span><span>终结机会出现</span>' : this.scenario === 'bounty' ? `<span>阅历 ＋${bountyExperience}</span><span>铜钱 ＋${bountyMoney}</span><span>赈粮残账 ×1</span><span>当前等级 ${profile.level}</span>` : `<span>阅历 ＋42</span><span>铜钱 ＋18</span><span>粗布绑腿 ×1</span><span>当前等级 ${profile.level}</span>`;
                this.appendPalmRewards(rewards);
            }
            if (primary) primary.textContent = this.training && this.resumeStoryAfterTraining ? '继续赵震救援剧情' : this.scenario === 'patrol' ? '返回密林' : this.scenario === 'ambush' ? '发动大悲掌' : this.scenario === 'bounty' ? '返回南市' : '返回青石村';
            this.prepareBattleSpoils(profile);
            if (trainingButton) trainingButton.hidden = true;
            this.chime(523, .1); window.setTimeout(() => this.chime(659, .1), 130); window.setTimeout(() => this.chime(784, .18), 260);
        } else {
            if (this.spoilsPanel) this.spoilsPanel.hidden = true;
            if (primary) (primary as HTMLButtonElement).disabled = false;
            if (kicker) kicker.textContent = scripted ? '剧情战败' : '全员倒下';
            if (title) title.textContent = '败';
            if (copy) copy.textContent = scripted ? '牛大牛被一棍击中后脑，眼前骤然一黑……远处传来急促的马蹄声。' : this.scenario === 'patrol' ? '黑衣暗哨趁乱退回铜铃总绳。赵震掩护大牛回到受伤捕快处，暗哨仍可重新挑战。' : this.scenario === 'ambush' ? '黑衣客趁隙退回密林。赵震护住大牛，示意他重新寻找机会。' : this.scenario === 'bounty' ? '赵震带人护住大牛退回盐栈外。整顿好后，可重新攻入暗仓。' : '牛大牛无力再战。整顿之后可重新挑战。';
            if (rewards) {
                rewards.innerHTML = scripted ? '<span>物品未丢失</span><span>剧情：官差将至</span>' : this.scenario === 'patrol' ? '<span>返回受伤捕快处</span><span>暗哨保持未清除</span>' : this.scenario === 'ambush' ? '<span>返回密林检查点</span><span>可立即重试</span>' : this.scenario === 'bounty' ? '<span>返回盐栈检查点</span><span>物品不会丢失</span>' : '<span>可立即重新演练</span>';
                this.appendPalmRewards(rewards);
            }
            if (primary) primary.textContent = this.training && this.resumeStoryAfterTraining ? '结束演练，继续剧情' : scripted ? '继续剧情' : this.scenario === 'patrol' || this.scenario === 'ambush' ? '返回密林' : this.scenario === 'bounty' ? '返回码头' : '返回青石村';
            if (trainingButton) trainingButton.hidden = this.scenario === 'patrol' || this.scenario === 'ambush' || this.scenario === 'bounty';
            this.chime(196, .2, 'triangle'); window.setTimeout(() => this.chime(146, .34, 'triangle'), 220);
        }
        this.result.hidden = false;
    }

    private prepareBattleSpoils(profile: ReturnType<typeof loadRpgProfile>): void {
        const primary = document.getElementById('result-primary') as HTMLButtonElement | null;
        const options = document.getElementById('result-spoil-options');
        const title = document.getElementById('result-spoil-title');
        const copy = document.getElementById('result-spoil-copy');
        const eligible = this.scenario === 'patrol' || this.scenario === 'bounty';
        const resolved = eligible && profile.milestones.some((id) => id.startsWith(`battle-spoils-${this.scenario}-`));
        if (!eligible || resolved || !this.spoilsPanel || !options) {
            if (this.spoilsPanel) this.spoilsPanel.hidden = true;
            if (primary) primary.disabled = false;
            return;
        }
        this.spoilsPanel.hidden = false;
        this.spoilsPanel.dataset.scenario = this.scenario;
        if (primary) primary.disabled = true;
        if (title) title.textContent = this.scenario === 'patrol' ? '暗哨倒下后，先做什么？' : '赈粮与伤者都在眼前';
        if (copy) copy.textContent = this.scenario === 'patrol' ? '战场只能仔细搜查一次；也可以放下线索，先照料受伤的捕快。' : '盐栈即将被官差接管。你只能先清点证物，或先把伤药送往灾民棚。';
        options.innerHTML = this.scenario === 'patrol'
            ? '<button type="button" data-spoil-choice="investigate"><i>查</i><b>沿路搜查</b><span>取得墨羽、铁砂与更多阅历</span></button><button type="button" data-spoil-choice="aid"><i>救</i><b>先救伤者</b><span>取得药草，提高赵震羁绊</span></button>'
            : '<button type="button" data-spoil-choice="evidence"><i>证</i><b>清点夹层</b><span>取得铁砂、赃款与更多物证</span></button><button type="button" data-spoil-choice="relief"><i>粮</i><b>先运伤药</b><span>取得药草，提高赵震羁绊</span></button>';
    }

    private resolveSpoils(choice: BattleSpoilChoice): void {
        if (this.scenario !== 'patrol' && this.scenario !== 'bounty') return;
        const result = resolveBattleSpoils(this.scenario, choice);
        if (!result.ok) return;
        const rewards = document.getElementById('result-rewards');
        result.rewards.forEach((reward) => rewards?.insertAdjacentHTML('beforeend', `<span class="spoil-reward">${reward}</span>`));
        const copy = document.getElementById('result-copy');
        if (copy) copy.textContent = result.reason;
        if (this.spoilsPanel) this.spoilsPanel.hidden = true;
        const primary = document.getElementById('result-primary') as HTMLButtonElement | null;
        if (primary) primary.disabled = false;
        this.chime(698, .12, 'triangle');
        window.setTimeout(() => this.chime(880, .16, 'triangle'), 130);
    }

    private leaveBattle(): void {
        const completed = this.lastResult;
        this.stopTimer();
        this.hideBondAssist();
        this.active = false;
        this.busy = false;
        if (this.screen) this.screen.hidden = true;
        // The whole battle screen is hidden here, but the result panel must
        // also return to its neutral state. Otherwise a later scene switch can
        // briefly expose the previous victory/defeat card before reset runs.
        if (this.result) this.result.hidden = true;
        this.setExplorationHud(true);
        this.player?.setInputActive(true);
        if (completed && typeof document !== 'undefined') {
            const resultToDispatch = completed.training && this.resumeStoryAfterTraining
                ? { victory: false, scripted: true, training: false, scenario: 'story' as BattleScenario }
                : completed;
            this.resumeStoryAfterTraining = false;
            document.dispatchEvent(new CustomEvent('datang:battle-finished', { detail: resultToDispatch }));
            this.lastResult = null;
        }
    }

    private beginAction(): void {
        this.busy = true;
        this.choosing = false;
        if (this.commands) this.commands.hidden = true;
        if (this.picker) this.picker.hidden = true;
        if (this.itemPicker) this.itemPicker.hidden = true;
        if (this.skillPicker) this.skillPicker.hidden = true;
        if (this.assistPicker) this.assistPicker.hidden = true;
    }

    private endAction(): void {
        if (this.currentActor === 'daniu' && this.assistCooldownTurns > 0) this.assistCooldownTurns -= 1;
        this.busy = false;
        this.choosing = false;
        this.pendingCommand = null;
        this.selectedSkill = null;
        this.updateHud();
    }

    private planAllEnemyIntents(): void {
        (['heigou', 'masan'] as FighterId[]).forEach((id) => {
            const fighter = this.fighters.get(id);
            if (fighter?.alive) this.planEnemyIntent(fighter);
        });
    }

    private planEnemyIntent(enemy: Fighter): void {
        if (!enemy.alive) return;
        const qa = this.combatQaMode();
        let intent: EnemyIntent = 'attack';
        if (enemy.id === 'heigou' && (qa === 'bleed' || qa === 'block')) intent = 'bleed';
        else if (qa === 'slow') intent = 'slow';
        else {
            const turns = this.enemyTurns.get(enemy.id) ?? 0;
            if (enemy.id === 'masan') intent = turns % 2 === 0 ? 'slow' : 'attack';
            else if (this.scenario === 'patrol') intent = turns % 2 === 0 ? 'bleed' : 'attack';
            else if (this.scenario === 'ambush') intent = this.bossPhase >= 2
                ? (turns % 2 === 0 ? 'bleed' : 'heavy')
                : (turns % 2 === 0 ? 'bleed' : 'attack');
            else if (this.scenario === 'bounty') intent = turns % 2 === 0 ? 'heavy' : 'bleed';
            else intent = turns % 2 === 0 ? 'attack' : 'heavy';
        }
        this.enemyIntents.set(enemy.id, intent);
        this.updateIntentHud();
    }

    private advanceBossPhaseIfNeeded(targetId: FighterId): boolean {
        if (targetId !== 'heigou' || this.scenario !== 'ambush' || this.bossPhase !== 1) return false;
        const boss = this.get('heigou');
        if (!boss.alive || boss.hp > boss.maxHp * .5) return false;
        this.bossPhase = 2;
        this.screen?.classList.add('boss-phase-two');
        this.enemyIntents.set('heigou', 'charge');
        boss.gauge = Math.max(boss.gauge, 48);
        this.updateHud();
        this.chime(138, .34, 'sawtooth');
        return true;
    }

    private interruptBossCharge(boss: Fighter): void {
        this.bossCharging = false;
        boss.gauge = 0;
        this.actor('heigou')?.classList.remove('charging');
        this.planEnemyIntent(boss);
        this.chime(680, .12, 'triangle');
    }

    private consumeBrokenTurn(enemy: Fighter): void {
        if (enemy.brokenTurns <= 0) return;
        enemy.brokenTurns -= 1;
        if (enemy.brokenTurns === 0) this.actor(enemy.id)?.classList.remove('weakened');
    }

    private updateIntentHud(): void {
        const banner = document.getElementById('enemy-intent-banner');
        const title = document.getElementById('enemy-intent-title');
        const hint = document.getElementById('enemy-intent-hint');
        const phase = document.getElementById('enemy-intent-phase');
        const enemies = (['heigou', 'masan'] as FighterId[])
            .map((id) => this.fighters.get(id))
            .filter((fighter): fighter is Fighter => Boolean(fighter?.alive))
            .sort((a, b) => b.gauge - a.gauge || b.speed - a.speed);
        const visible = this.active && enemies.length > 0;
        if (!banner) return;
        banner.hidden = !visible;
        if (!visible) return;
        const primaryIntent = this.enemyIntents.get(enemies[0].id) ?? 'attack';
        banner.dataset.intent = primaryIntent;
        banner.classList.toggle('multi-intent', enemies.length > 1);
        if (this.scenario === 'ambush') {
            const [intentTitle, intentHint] = this.intentPresentation(primaryIntent);
            if (title) title.textContent = intentTitle;
            if (hint) hint.textContent = intentHint;
            if (phase) phase.textContent = `黑衣客 · 第${this.bossPhase === 1 ? '一' : '二'}阶段`;
            return;
        }
        if (title) title.textContent = enemies.map((enemy) => {
            const intent = this.enemyIntents.get(enemy.id) ?? 'attack';
            return `${enemy.name} · ${this.intentPresentation(intent)[0]}`;
        }).join('　　');
        if (hint) hint.textContent = enemies.map((enemy) => {
            const intent = this.enemyIntents.get(enemy.id) ?? 'attack';
            return `${enemy.name}：${this.intentPresentation(intent)[1]}`;
        }).join('　｜　');
        if (phase) phase.textContent = '敌方意图 · 行动条靠前者优先';
    }

    private updateHud(): void {
        const hero = this.get('daniu');
        this.setWidth('hero-hp-bar', hero.hp / hero.maxHp);
        this.setWidth('hero-qi-bar', hero.qi / hero.maxQi);
        this.setWidth('hero-atb-bar', hero.gauge / 100);
        this.setWidth('heigou-hp', this.get('heigou').hp / this.get('heigou').maxHp);
        this.setWidth('masan-hp', this.get('masan').hp / this.get('masan').maxHp);
        const hp = document.getElementById('hero-hp-text'); if (hp) hp.textContent = `${hero.hp} / ${hero.maxHp}`;
        const qi = document.getElementById('hero-qi-text'); if (qi) qi.textContent = `${hero.qi} / ${hero.maxQi}`;
        const state = document.getElementById('hero-state');
        if (state) state.textContent = hero.bleedTurns > 0 ? `流血·${hero.bleedTurns}` : hero.slowTurns > 0 ? `迟滞·${hero.slowTurns}` : hero.gauge >= 100 ? '可行动' : hero.defending ? '防御' : '蓄势';
        const zhao = this.fighters.get('zhaozhen');
        if (zhao) {
            this.setWidth('zhao-hp-bar', zhao.hp / zhao.maxHp);
            this.setWidth('zhao-qi-bar', zhao.qi / zhao.maxQi);
            this.setWidth('zhao-atb-bar', zhao.gauge / 100);
            const zhaoHp = document.getElementById('zhao-hp-text'); if (zhaoHp) zhaoHp.textContent = `${zhao.hp} / ${zhao.maxHp}`;
            const zhaoQi = document.getElementById('zhao-qi-text'); if (zhaoQi) zhaoQi.textContent = `${zhao.qi} / ${zhao.maxQi}`;
            const zhaoState = document.getElementById('zhao-state');
            if (zhaoState) zhaoState.textContent = zhao.alive ? zhao.bleedTurns > 0 ? `流血·${zhao.bleedTurns}` : zhao.slowTurns > 0 ? `迟滞·${zhao.slowTurns}` : zhao.gauge >= 100 ? '可行动' : zhao.defending ? '防御' : '蓄势' : '倒下';
        }
        const heigouStatus = document.getElementById('heigou-status'); if (heigouStatus) heigouStatus.textContent = this.enemyStatusCopy(this.get('heigou'));
        const masanStatus = document.getElementById('masan-status'); if (masanStatus) masanStatus.textContent = this.enemyStatusCopy(this.get('masan'));
        (['heigou', 'masan'] as FighterId[]).forEach((id) => {
            const fighter = this.get(id);
            const actor = this.actor(id);
            if (!actor) return;
            if (fighter.alive) actor.dataset.intent = this.enemyIntents.get(id) ?? 'attack';
            else delete actor.dataset.intent;
        });
        this.renderTurnOrder();
        this.updateIntentHud();
    }

    private renderTurnOrder(): void {
        const order = document.getElementById('battle-turn-order');
        if (!order) return;
        order.replaceChildren();
        // Array.from 避免旧版 Web 构建器错误转译 Map iterator 的展开语法。
        Array.from(this.fighters.values()).filter((fighter) => fighter.alive).sort((a, b) => b.gauge - a.gauge).forEach((fighter) => {
            const token = document.createElement('div');
            token.className = `turn-token${fighter.gauge >= 100 ? ' ready' : ''}`;
            const span = document.createElement('span');
            span.textContent = fighter.id === 'daniu' ? '牛' : fighter.id === 'zhaozhen' ? '赵' : fighter.name.slice(0, 1);
            token.appendChild(span);
            order.appendChild(token);
        });
    }

    private statusCopy(fighter: Fighter): string {
        if (!fighter.alive) return '';
        if (fighter.brokenTurns > 0) return `破势 ${fighter.brokenTurns}`;
        if (fighter.bleedTurns > 0) return `流血 ${fighter.bleedTurns}`;
        if (fighter.slowTurns > 0) return `迟滞 ${fighter.slowTurns}`;
        return '';
    }

    private enemyStatusCopy(fighter: Fighter): string {
        if (!fighter.alive) return '';
        const status = this.statusCopy(fighter);
        const intent = this.enemyIntents.get(fighter.id) ?? 'attack';
        const compactIntent = this.intentPresentation(intent)[2];
        return status ? `${status}　预告·${compactIntent}` : `预告·${compactIntent}`;
    }

    private intentPresentation(intent: EnemyIntent): [string, string, string] {
        const copy: Record<EnemyIntent, [string, string, string]> = {
            attack: ['试探进击', '普通招式，可趁机抢攻', '试探'],
            heavy: ['重兵砸击', '伤害较高，防御可减伤', '重击'],
            bleed: ['横刀割脉', '命中造成流血，防御可免疫', '横切'],
            slow: ['扫腿扬沙', '命中造成迟滞，防御可免疫', '扫腿'],
            charge: ['敛息蓄势', '下一次行动将准备致命杀招', '蓄势'],
            execution: ['断魂斩', '大悲掌可打断，防御可硬接', '断魂斩'],
        };
        return copy[intent];
    }

    private showNumber(id: FighterId, value: number, critical: boolean, heal: boolean): void {
        if (!this.effects) return;
        const number = document.createElement('span');
        number.className = `damage-number${critical ? ' critical' : ''}${heal ? ' heal' : ''}`;
        const positions: Record<FighterId, [number, number]> = { daniu: [20, 47], zhaozhen: [35, 42], heigou: [80, 43], masan: [61, 52] };
        number.style.left = `${positions[id][0]}%`;
        number.style.top = `${positions[id][1]}%`;
        number.textContent = `${heal ? '+' : '−'}${value}`;
        this.effects.appendChild(number);
        window.setTimeout(() => number.remove(), 950);
    }

    private flashSkill(): void {
        if (!this.effects) return;
        const flash = document.createElement('div');
        flash.className = 'skill-flash';
        this.effects.appendChild(flash);
        window.setTimeout(() => flash.remove(), 600);
        this.chime(240, .14, 'sawtooth');
    }

    private palmDamageBonus(): number {
        return 42 + (this.palmLevel - 1) * 7;
    }

    private palmQiCost(): number {
        return Math.max(12, 16 - Math.floor((this.palmLevel - 1) / 2));
    }

    private palmBreakTurns(): number {
        return 2 + Math.floor((this.palmLevel - 1) / 3);
    }

    private innerArtSkillCost(base: number): number {
        if (this.equippedInnerArtId !== 'formless-heart') return base;
        return Math.max(1, base - (2 + this.innerArtLevel));
    }

    private formlessPalmBonus(): number {
        return this.equippedInnerArtId === 'formless-heart' ? 4 + this.innerArtLevel * 3 : 0;
    }

    private applyCatcherRhythm(targets: Fighter[]): void {
        if (this.equippedInnerArtId !== 'catcher-rhythm' || !targets.length) return;
        const delay = 4 + this.innerArtLevel * 2;
        targets.forEach((target) => { target.gauge = Math.max(0, target.gauge - delay); });
        this.applyInnerArtMastery(7, `抢先半步，敌方行动值额外下降 ${delay}`);
    }

    private applySteadfastBreath(damage: number): number {
        if (this.equippedInnerArtId !== 'steadfast-breath' || this.steadfastTriggered || damage <= 0) return damage;
        this.steadfastTriggered = true;
        const reduction = Math.min(.42, .22 + this.innerArtLevel * .03);
        const reduced = Math.max(1, Math.round(damage * (1 - reduction)));
        this.applyInnerArtMastery(10, `稳住腰腹，首次受伤减轻 ${damage - reduced} 点`);
        return reduced;
    }

    private applyPaddedGuard(damage: number): number {
        if (!this.equipmentTraits.has('padded-guard') || this.paddedGuardTriggered || damage <= 0) return damage;
        this.paddedGuardTriggered = true;
        const reduced = Math.max(1, Math.round(damage * .8));
        this.showEquipmentTrait('padded-guard', `护住胸腹，首次受伤减轻 ${damage - reduced} 点`);
        return reduced;
    }

    private showEquipmentTrait(id: EquipmentTraitId, copy: string): void {
        if (!this.effects) return;
        const trait = EQUIPMENT_TRAITS[id];
        const banner = document.createElement('div');
        banner.className = 'equipment-trait-flash';
        banner.innerHTML = `<i>装</i><span><small>装备特性 · ${trait.name}</small><strong>${copy}</strong></span>`;
        this.effects.appendChild(banner);
        window.setTimeout(() => banner.remove(), 1500 / this.speedMultiplier);
        this.chime(680, .06, 'triangle');
    }

    private applyInnerArtMastery(amount: number, triggerCopy: string): void {
        if (!this.equippedInnerArtId) return;
        const beforeLevel = this.innerArtLevel;
        const profile = gainInnerArtMastery(this.equippedInnerArtId, amount);
        this.innerArtMasteryGained += amount;
        this.innerArtLevel = profile.innerArts[this.equippedInnerArtId]?.level ?? this.innerArtLevel;
        this.activateInnerArt(this.innerArtLevel > beforeLevel ? `境界提升 · 第 ${this.innerArtLevel} 重` : triggerCopy);
        this.refreshPalmPresentation();
        this.refreshInnerArtPresentation();
    }

    private refreshInnerArtPresentation(): void {
        const badge = document.getElementById('battle-inner-art');
        if (!badge) return;
        const definition = INNER_ARTS.find((entry) => entry.id === this.equippedInnerArtId);
        badge.hidden = !definition;
        if (!definition) return;
        badge.dataset.art = definition.id;
        const mark = badge.querySelector<HTMLElement>('i'); if (mark) mark.textContent = definition.mark;
        const name = badge.querySelector<HTMLElement>('strong'); if (name) name.textContent = `${definition.name} · 第 ${this.innerArtLevel} 重`;
        const copy = badge.querySelector<HTMLElement>('span'); if (copy) copy.textContent = definition.effect;
    }

    private activateInnerArt(copy: string): void {
        const badge = document.getElementById('battle-inner-art');
        if (!badge) return;
        const definition = INNER_ARTS.find((entry) => entry.id === this.equippedInnerArtId);
        const detail = badge.querySelector<HTMLElement>('span');
        badge.classList.remove('triggered');
        void badge.offsetWidth;
        badge.classList.add('triggered');
        if (detail) detail.textContent = copy;
        window.setTimeout(() => {
            badge.classList.remove('triggered');
            if (detail && definition) detail.textContent = definition.effect;
        }, 1500 / this.speedMultiplier);
        this.chime(610, .08, 'triangle');
    }

    private refreshPalmPresentation(): void {
        this.skillCost = this.palmUnlocked ? this.innerArtSkillCost(this.palmQiCost()) : 12;
        const skillLabel = document.querySelector<HTMLElement>('[data-command="skill"] span');
        if (!skillLabel) return;
        const count = this.battleSkills('daniu').length;
        skillLabel.innerHTML = `武学<small>选择招式 · 已掌握 ${count} 式</small>`;
    }

    private actorSkillCost(actorId: PartyId): number {
        return actorId === 'zhaozhen' ? 14 : this.skillCost;
    }

    private refreshCommandPresentation(): void {
        const actor = this.get(this.currentActor);
        const attackLabel = document.querySelector<HTMLElement>('[data-command="attack"] span');
        const skillLabel = document.querySelector<HTMLElement>('[data-command="skill"] span');
        const defendLabel = document.querySelector<HTMLElement>('[data-command="defend"] span');
        const assistLabel = document.querySelector<HTMLElement>('[data-command="assist"] span');
        const relicLabel = document.querySelector<HTMLElement>('[data-command="relic"] span');
        if (attackLabel) attackLabel.innerHTML = this.currentActor === 'zhaozhen' ? '横刀<small>稳健斩击</small>' : '攻击<small>普通攻击</small>';
        if (skillLabel) skillLabel.innerHTML = this.currentActor === 'zhaozhen'
            ? `捕风刀<small>破势 · 退行动 · 耗气 ${this.actorSkillCost('zhaozhen')}</small>`
            : `武学<small>选择招式 · 可用 ${this.battleSkills('daniu').length} 式</small>`;
        if (defendLabel) defendLabel.innerHTML = `防御<small>${actor.bleedTurns > 0 ? '减伤 · 立即止血' : '减伤 · 保留行动'}</small>`;
        if (assistLabel) {
            const available = this.availableActiveAssists().length;
            const contextCount = this.activeAssistOptions().length;
            assistLabel.innerHTML = this.currentActor !== 'daniu'
                ? '援护<small>仅大牛可发动</small>'
                : this.assistCooldownTurns > 0
                    ? `援护<small>冷却 ${this.assistCooldownTurns} 回合</small>`
                    : `援护<small>${available > 0 ? `可用 ${available} 人` : contextCount > 0 ? '本场已用尽' : '当前无人可援'}</small>`;
        }
        if (relicLabel) {
            const definition = JOURNEY_RELICS.find((entry) => entry.id === this.equippedRelicId);
            relicLabel.innerHTML = this.currentActor !== 'daniu'
                ? '器物<small>仅大牛可发动</small>'
                : !definition
                    ? '器物<small>尚未佩用</small>'
                    : this.usedRelic
                        ? `${definition.name}<small>本场已经发动</small>`
                        : `${definition.name}<small>第 ${this.equippedRelicLevel} 重 · 每战一次</small>`;
        }
        const panel = document.getElementById('party-vitals');
        if (panel) panel.dataset.active = this.currentActor;
    }

    private healingItems(): Array<{ id: string; quantity: number }> {
        const profile = loadRpgProfile();
        return Object.entries(profile.inventory)
            .filter(([id, quantity]) => quantity > 0 && Boolean(ITEM_DEFINITIONS[id]?.heal))
            .map(([id, quantity]) => ({ id, quantity }));
    }

    private refreshItemPresentation(): void {
        const total = this.healingItems().reduce((sum, item) => sum + item.quantity, 0);
        const count = document.getElementById('item-count');
        if (count) count.textContent = `持有 ${total}`;
    }

    private persistBattleVitals(victory: boolean, scripted: boolean): void {
        const hero = this.get('daniu');
        const profile = loadRpgProfile();
        if (victory) {
            profile.hp = Math.max(1, Math.min(profile.maxHp, hero.hp));
            profile.qi = Math.max(0, Math.min(profile.maxQi, hero.qi));
        } else if (scripted) {
            // 赵震救下牛家后会替大牛处理伤势，避免剧情必败留下不可继续的零体力存档。
            profile.hp = profile.maxHp;
            profile.qi = profile.maxQi;
        } else {
            // 普通战败返回检查点，保留代价但给予可立即整顿重试的最低状态。
            profile.hp = Math.max(1, Math.round(profile.maxHp * .35));
            profile.qi = Math.max(0, Math.round(profile.maxQi * .35));
        }
        saveRpgProfile(profile);
    }

    private enemyArchiveIds(): string[] {
        if (this.scenario === 'patrol') return ['forest-black-scouts'];
        if (this.scenario === 'ambush') return ['forest-black-clad'];
        if (this.scenario === 'bounty') return ['wharf-scar-six', 'wharf-thin-monkey'];
        return ['road-heigou', 'road-masan'];
    }

    private applyPalmMastery(amount: number): void {
        const before = this.palmLevel;
        const profile = gainMastery('great-compassion-palm', amount);
        const palm = profile.skills.find((skill) => skill.id === 'great-compassion-palm');
        this.palmMasteryGained += amount;
        this.palmLevel = palm?.level ?? this.palmLevel;
        this.refreshPalmPresentation();
        if (this.palmLevel > before) this.showPalmLevelUp();
    }

    private showPalmLevelUp(): void {
        if (!this.effects) return;
        const banner = document.createElement('div');
        banner.className = 'skill-level-up';
        banner.innerHTML = `<small>武学精进</small><strong>大悲掌 · 第 ${this.palmLevel} 重</strong><span>威力、破势与运气法门均有提升</span>`;
        this.effects.appendChild(banner);
        window.setTimeout(() => banner.remove(), 2200);
        this.chime(659, .1); window.setTimeout(() => this.chime(880, .18), 130);
    }

    private appendPalmRewards(rewards: HTMLElement): void {
        if (this.palmMasteryGained > 0) {
            rewards.insertAdjacentHTML('beforeend', `<span class="mastery-reward">大悲掌熟练 ＋${this.palmMasteryGained}</span>`);
            if (this.palmLevel > this.palmLevelAtStart) rewards.insertAdjacentHTML('beforeend', `<span class="mastery-level">提升至第 ${this.palmLevel} 重</span>`);
        }
        if (this.relicMasteryGained > 0 && this.equippedRelicId) {
            const definition = JOURNEY_RELICS.find((entry) => entry.id === this.equippedRelicId);
            rewards.insertAdjacentHTML('beforeend', `<span class="mastery-reward">${definition?.name ?? '行旅器物'}熟练 ＋${this.relicMasteryGained}</span>`);
        }
        if (this.innerArtMasteryGained > 0 && this.equippedInnerArtId) {
            const definition = INNER_ARTS.find((entry) => entry.id === this.equippedInnerArtId);
            rewards.insertAdjacentHTML('beforeend', `<span class="mastery-reward">${definition?.name ?? '心诀'}熟练 ＋${this.innerArtMasteryGained}</span>`);
            if (this.innerArtLevel > this.innerArtLevelAtStart) rewards.insertAdjacentHTML('beforeend', `<span class="mastery-level">心诀提升至第 ${this.innerArtLevel} 重</span>`);
        }
    }

    private setFrame(id: FighterId, frame: number): void {
        const sprite = this.actor(id)?.querySelector<HTMLElement>('.sprite');
        if (!sprite) return;
        if (id === 'zhaozhen') return;
        for (let index = 0; index < 8; index += 1) sprite.classList.remove(`frame-${index}`);
        sprite.classList.add(`frame-${frame}`);
    }

    private actor(id: FighterId): HTMLElement | null {
        return document.getElementById(`actor-${id}`);
    }

    private get(id: FighterId): Fighter {
        return this.fighters.get(id)!;
    }

    private setWidth(id: string, ratio: number): void {
        const element = document.getElementById(id);
        if (element) element.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    }

    private setLog(message: string): void {
        if (this.log) this.log.textContent = message;
    }

    private setExplorationHud(visible: boolean): void {
        document.querySelectorAll<HTMLElement>('.chapter-mark,.drought-mark,.controls,.inventory-hud,.quest-hud,.interaction-prompt,.dialogue-box,.pickup-toast,.chapter-toast,.battle-entry-button,.paper-grain,.vignette').forEach((element) => {
            element.style.visibility = visible ? '' : 'hidden';
        });
    }

    private toggleSpeed(): void {
        this.speedMultiplier = this.speedMultiplier === 1 ? 1.5 : this.speedMultiplier === 1.5 ? 2 : 1;
        window.localStorage.setItem(BATTLE_SPEED_KEY, String(this.speedMultiplier));
        const button = document.getElementById('battle-speed');
        if (button) button.textContent = `速度 ×${this.speedMultiplier}`;
        this.chime(440 + this.speedMultiplier * 80, .04);
    }

    private onKeyDown(event: EventKeyboard): void {
        if (document.getElementById('title-screen')?.hidden === false) return;
        if (document.getElementById('system-menu')?.hidden === false) return;
        if (!this.active && event.keyCode === KeyCode.KEY_B) {
            this.startBattle(false);
            return;
        }
        if (!this.active) return;
        if (event.keyCode === KeyCode.ESCAPE && this.pendingCommand) {
            this.pendingCommand = null;
            this.selectedSkill = null;
            if (this.picker) this.picker.hidden = true;
            if (this.itemPicker) this.itemPicker.hidden = true;
            if (this.skillPicker) this.skillPicker.hidden = true;
            if (this.assistPicker) this.assistPicker.hidden = true;
            if (this.commands) this.commands.hidden = false;
            this.refreshCommandPresentation();
            return;
        }
        if (!this.choosing || this.pendingCommand) return;
        const map = new Map<KeyCode, Command>([
            [KeyCode.DIGIT_1, 'attack'], [KeyCode.DIGIT_2, 'skill'], [KeyCode.DIGIT_3, 'item'], [KeyCode.DIGIT_4, 'defend'], [KeyCode.DIGIT_5, 'assist'], [KeyCode.DIGIT_6, 'flee'],
            [KeyCode.DIGIT_7, 'relic'],
        ]);
        const command = map.get(event.keyCode);
        if (command) this.chooseCommand(command);
    }

    private stopTimer(): void {
        if (this.timer !== null && typeof window !== 'undefined') window.clearInterval(this.timer);
        this.timer = null;
    }

    private storedBattleSpeed(): number {
        const speed = Number(window.localStorage.getItem(BATTLE_SPEED_KEY));
        return speed === 1.5 || speed === 2 ? speed : 1;
    }

    private wait(milliseconds: number): Promise<void> {
        return new Promise((resolve) => window.setTimeout(resolve, milliseconds / this.speedMultiplier));
    }

    private roll(minimum: number, maximum: number): number {
        return Math.floor(Math.random() * (maximum - minimum + 1)) + minimum;
    }

    /** Deterministic combat regression hooks; never available on deployed hosts. */
    private combatQaMode(): CombatQaMode | null {
        if (typeof window === 'undefined') return null;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        if (!localHosts.has(window.location.hostname)) return null;
        const mode = new URLSearchParams(window.location.search).get('combatTest');
        return mode === 'bleed' || mode === 'slow' || mode === 'block' || mode === 'break' || mode === 'boss' || mode === 'victory' || mode === 'defeat' ? mode : null;
    }

    private bondQaMode(): BondQaMode | null {
        if (typeof window === 'undefined') return null;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        if (!localHosts.has(window.location.hostname)) return null;
        const mode = new URLSearchParams(window.location.search).get('bondTest');
        return mode === 'family' || mode === 'catcher' || mode === 'guide' || mode === 'none' ? mode : null;
    }

    /** Direct local battle entry for repeatable regression tests. */
    private battleScenarioQa(): BattleScenario | null {
        if (typeof window === 'undefined') return null;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        if (!localHosts.has(window.location.hostname)) return null;
        const scenario = new URLSearchParams(window.location.search).get('battleTest');
        return scenario === 'story' || scenario === 'training' || scenario === 'patrol' || scenario === 'ambush' || scenario === 'bounty' ? scenario : null;
    }

    private chime(frequency: number, duration: number, type: OscillatorType = 'sine'): void {
        try {
            const storedLevel = window.localStorage.getItem('datang-rpg-audio-level');
            const audioLevel = storedLevel === 'full' || storedLevel === 'low' || storedLevel === 'off'
                ? storedLevel
                : window.localStorage.getItem('datang-rpg-audio-muted') === '1' ? 'off' : 'full';
            if (audioLevel === 'off') return;
            this.audio ??= new AudioContext();
            const oscillator = this.audio.createOscillator();
            const gain = this.audio.createGain();
            oscillator.type = type;
            oscillator.frequency.value = frequency;
            gain.gain.setValueAtTime(audioLevel === 'low' ? .02 : .045, this.audio.currentTime);
            gain.gain.exponentialRampToValueAtTime(.001, this.audio.currentTime + duration);
            oscillator.connect(gain).connect(this.audio.destination);
            oscillator.start();
            oscillator.stop(this.audio.currentTime + duration);
        } catch {
            // Browsers can deny audio before the first gesture; combat remains fully playable.
        }
    }
}
