import { _decorator, Component, EventKeyboard, input, Input, KeyCode } from 'cc';
import { PlayerController } from './PlayerController';
import { addItem, consumeItem, ensureItem, gainBond, gainExperience, gainMoney, grantChapterOneCompletion, learnSkill, loadRpgProfile, saveRpgProfile, unlockExclusiveMilestone, unlockMilestone } from './RpgData';

const { ccclass } = _decorator;

type ChapterPhase = 'intro' | 'village' | 'departure' | 'battle' | 'rescue' | 'camp' | 'dream' | 'morning' | 'escort' | 'forest-attack' | 'forest' | 'patrol' | 'ambush' | 'finisher' | 'luoyang' | 'arrival' | 'luoyang-city' | 'wharf' | 'prison' | 'epilogue' | 'complete';
type ChoreId = 'water' | 'horse' | 'fire' | 'cart';
type StoryStep = {
    kicker: string;
    title: string;
    body: string;
    speaker?: string;
    tone?: 'drought' | 'road' | 'night' | 'rest' | 'dream' | 'danger' | 'ambush' | 'city' | 'wharf' | 'prison';
    beat?: 'story' | 'approach' | 'threat' | 'qte' | 'impact' | 'aftermath';
    shot?: 'wide' | 'pan-left' | 'pan-right' | 'push' | 'close' | 'hold';
    action?: string;
    qte?: boolean;
};
type ChapterSave = {
    version: 1;
    phase: ChapterPhase;
    talked: string[];
    pickups: string[];
    chores: string[];
    choreScores: Record<string, number>;
    mapActions: string[];
    choices: Record<string, string>;
    skills: string[];
    checkpoint: string;
};

const SAVE_KEY = 'datang-rpg-chapter-one-v1';
const CINEMATIC_AUTO_KEY = 'datang-rpg-cinematic-auto-v1';
const FAMILY_IDS = ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'];
const PICKUP_IDS = ['opening-ration-bundle', 'opening-flint'];
const VILLAGE_MEMORY_IDS = ['village-dry-well', 'village-relief-bell', 'village-relief-board'];
const CHORE_IDS = ['water', 'horse', 'fire', 'cart'];
const OPTIONAL_ACTIONS = [
    'village:dry-well', 'village:relief-bell', 'village:relief-board',
    'camp:herb-pouch', 'camp:family-fire', 'camp:worn-prayer-bead', 'escort:siblings', 'escort:wheel-ruts', 'forest:scout-camp', 'forest:black-feather', 'forest:grey-cloth-thread', 'luoyang:refugees',
    'luoyang-city:wine-shop', 'luoyang-city:clinic', 'luoyang-city:bounty-board', 'luoyang-city:family-courtyard',
    'side:relief-followup', 'side:clinic-remedy', 'side:missing-escort', 'prison:guard-roster', 'prison:cold-incense-ash',
];
const CINEMATIC_PORTRAITS: Record<string, { src: string; kind: 'family' | 'npc' }> = {
    '牛伯': { src: 'portraits/niu-bo.png', kind: 'family' },
    '王婶': { src: 'portraits/wang-shen.png', kind: 'family' },
    '二虎': { src: 'portraits/er-hu.png', kind: 'family' },
    '花丫': { src: 'portraits/hua-ya.png', kind: 'family' },
    '赵震': { src: 'portraits/zhao-zhen-v1.jpg', kind: 'npc' },
    '周青': { src: 'portraits/zhou-qing-v1.jpg', kind: 'npc' },
    '牛婉娘': { src: 'portraits/niu-wanniang-v1.jpg', kind: 'npc' },
    '医者': { src: 'portraits/jishengtang-healer-v1.jpg', kind: 'npc' },
    '济生堂医者': { src: 'portraits/jishengtang-healer-v1.jpg', kind: 'npc' },
    '无名囚犯': { src: 'portraits/nameless-prisoner-v1.jpg', kind: 'npc' },
    '酒胡姬': { src: 'portraits/npc-first-chapter-contact-v1.png', kind: 'npc' },
};

@ccclass('ChapterController')
export class ChapterController extends Component {
    private player: PlayerController | null = null;
    private save: ChapterSave = this.freshSave();
    private cinematic: HTMLElement | null = null;
    private campPanel: HTMLElement | null = null;
    private questHud: HTMLElement | null = null;
    private sequence: StoryStep[] = [];
    private sequenceIndex = 0;
    private sequenceDone: (() => void) | null = null;
    private bound = false;
    private activeChore: ChoreId | null = null;
    private pendingChoreCompletion: ChoreId | null = null;
    private campResultOpen = false;
    private campRound = 0;
    private campScore = 0;
    private campMistakes = 0;
    private campTapCount = 0;
    private campPosition = 8;
    private campDirection = 1;
    private campStartedAt = 0;
    private campTimer: number | null = null;
    private stealthRiskActive = false;
    private stealthPosition = 5;
    private stealthDirection = 1;
    private stealthTimer: number | null = null;
    private activeStoryChoice: 'family' | 'catcher' | 'relief' | 'clinic' | 'market' | null = null;
    private marketAmbientIndex = 0;
    private gamblingRound = 0;
    private gamblingWins = 0;
    private qteState: 'idle' | 'active' | 'failed' | 'success' = 'idle';
    private qteStartedAt = 0;
    private qteTimeout: number | null = null;
    private qteAdvanceTimeout: number | null = null;
    private cinematicAuto = false;
    private cinematicAutoTimer: number | null = null;
    private cinematicLogOpen = false;
    private cinematicHistory: StoryStep[] = [];

    public configure(player: PlayerController): void {
        this.player = player;
        this.bindDom();
        this.load();
        this.applyLocalQaCheckpoint();
        this.restorePhase();
    }

    onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        this.stopCampTimer();
        this.stopStealthTimer();
        this.stopQteTimers();
        this.stopCinematicAutoTimer();
    }

    private freshSave(): ChapterSave {
        return { version: 1, phase: 'intro', talked: [], pickups: [], chores: [], choreScores: {}, mapActions: [], choices: {}, skills: [], checkpoint: '青石村·开场' };
    }

    /**
     * Local-only chapter checkpoints keep full-flow regression tests practical.
     * They are deliberately unavailable on deployed hosts and never affect a
     * normal playthrough unless the explicit `qa` query parameter is present.
     */
    private applyLocalQaCheckpoint(): void {
        if (typeof window === 'undefined') return;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        if (!localHosts.has(window.location.hostname)) return;
        const params = new URLSearchParams(window.location.search);
        if (params.get('freshFlowTest') === '1') {
            window.localStorage.removeItem('datang-rpg-profile-v1');
            window.localStorage.removeItem('datang-rpg-save-slots-v1');
            window.localStorage.removeItem('datang-rpg-qingshi-pickups-v1');
            this.save = this.freshSave();
            this.saveProgress();
            console.info('[ChapterQA] 已载入纯净第一章连续流程');
            return;
        }
        const qa = params.get('qa') as ChapterPhase | null;
        const allowed: ChapterPhase[] = ['intro', 'village', 'departure', 'battle', 'rescue', 'camp', 'dream', 'morning', 'escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'];
        if (!qa || !allowed.includes(qa)) return;

        this.save = this.freshSave();
        this.save.talked = [...FAMILY_IDS];
        this.save.pickups = [...PICKUP_IDS];
        const afterCamp = ['dream', 'morning', 'escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa);
        const afterDream = ['morning', 'escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa);
        const afterMorning = ['escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa);
        const afterEscort = ['forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa);
        const afterForestAttack = ['forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa);
        this.save.chores = afterCamp ? [...CHORE_IDS] : [];
        if (afterCamp) CHORE_IDS.forEach((id) => { this.save.choreScores[id] = 85; });
        this.save.mapActions = [];
        if (afterCamp) {
            this.save.mapActions.push('camp:water', 'camp:horse', 'camp:fire', 'camp:cart', 'story:camp-night-prelude');
            if (qa === 'dream' && params.get('campPreludeTest') === '1') {
                this.save.mapActions = this.save.mapActions.filter((entry) => entry !== 'story:camp-night-prelude');
            }
        }
        if (afterDream) {
            this.save.mapActions.push('story:dream-first-form');
            unlockMilestone('dream-first-form');
        }
        if (afterMorning) {
            this.save.mapActions.push('story:morning-departure');
            unlockMilestone('escort-morning-departure');
        }
        if (afterEscort) this.save.mapActions.push('escort:zhaozhen', 'escort:prisoner', 'escort:cart-check', 'escort:forest-exit');
        if (afterForestAttack) {
            this.save.mapActions.push('story:forest-attack');
            unlockMilestone('forest-attack-begins');
        }
        if (['morning', 'escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa)) {
            this.save.skills = ['大悲掌（残）'];
            learnSkill('great-compassion-palm');
        }
        if (['ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa)) {
            this.save.mapActions.push(
                'forest:tracks', 'forest:catcher', 'forest:bell-rope', 'forest:hua', 'forest:assassin',
            );
        }
        if (['arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'].includes(qa)) {
            this.save.mapActions.push('luoyang:city-stele', 'luoyang:traveler', 'luoyang:city-gate');
        }
        if (qa === 'wharf' || qa === 'prison' || qa === 'epilogue' || qa === 'complete') {
            this.save.mapActions.push('luoyang-city:south-market', 'luoyang-city:wan-niang', 'luoyang-city:timber-shop', 'luoyang-city:zhou-qing', 'luoyang-city:guest-room');
        }
        if (qa === 'epilogue' || qa === 'complete') {
            this.save.mapActions.push('prison:zhaozhen', 'prison:iron-lock', 'prison:cart-floor', 'prison:roof-scratch', 'prison:wall-message');
            unlockMilestone('prisoner-escaped');
        }
        if (qa === 'complete') {
            this.save.mapActions.push('story:chapter-one-epilogue');
            unlockMilestone('chapter-one-road-to-songshan');
        }
        const choiceTest = params.get('choiceTest');
        if (choiceTest === 'medicine' || choiceTest === 'bandage') {
            this.save.choices['forest-catcher'] = choiceTest;
            this.save.mapActions.push(`choice:catcher-${choiceTest}`);
            unlockExclusiveMilestone(`choice-catcher-${choiceTest}`, ['choice-catcher-medicine', 'choice-catcher-bandage']);
        }
        const reliefTest = params.get('reliefTest');
        if (reliefTest === 'official' || reliefTest === 'investigate') {
            this.save.choices['luoyang-relief'] = reliefTest;
            this.save.mapActions.push('luoyang:refugees', `choice:relief-${reliefTest}`);
            unlockExclusiveMilestone(`choice-relief-${reliefTest}`, ['choice-relief-official', 'choice-relief-investigate']);
            if (reliefTest === 'investigate') ensureItem('relief-wood-token');
        }
        this.save.phase = qa;
        this.save.checkpoint = `本地验收·${qa}`;
        this.saveProgress();
        console.info(`[ChapterQA] 已载入检查点：${qa}`);
    }

    private bindDom(): void {
        if (this.bound || typeof document === 'undefined') return;
        this.bound = true;
        this.cinematic = document.getElementById('chapter-cinematic');
        this.campPanel = document.getElementById('camp-panel');
        this.questHud = document.getElementById('quest-hud');
        document.getElementById('cinematic-next')?.addEventListener('click', () => this.advanceSequence());
        document.getElementById('cinematic-skip')?.addEventListener('click', () => this.finishSequence());
        document.getElementById('cinematic-auto')?.addEventListener('click', () => this.toggleCinematicAuto());
        document.getElementById('cinematic-log')?.addEventListener('click', () => this.openCinematicLog());
        document.getElementById('cinematic-log-close')?.addEventListener('click', () => this.closeCinematicLog());
        this.cinematicAuto = window.localStorage.getItem(CINEMATIC_AUTO_KEY) === '1';
        this.updateCinematicAutoButton();
        document.addEventListener('datang:cinematic-auto-setting', (event) => {
            const enabled = Boolean(((event as CustomEvent).detail as { enabled?: boolean } | undefined)?.enabled);
            this.cinematicAuto = enabled;
            window.localStorage.setItem(CINEMATIC_AUTO_KEY, enabled ? '1' : '0');
            this.stopCinematicAutoTimer();
            const step = this.sequence[this.sequenceIndex];
            this.updateCinematicAutoButton(Boolean(step?.qte));
            if (enabled && step && !step.qte) this.scheduleCinematicAuto(step);
        });
        document.getElementById('chapter-complete-replay-palm')?.addEventListener('click', () => this.replayPalmFinisher());
        document.getElementById('chapter-complete-replay')?.addEventListener('click', () => {
            const panel = document.getElementById('chapter-complete-panel');
            if (panel) panel.hidden = true;
            this.showChapterComplete();
        });
        document.getElementById('chapter-complete-menu')?.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'save' } }));
        });
        document.getElementById('battle-entry-button')?.addEventListener('click', () => {
            if (this.save.phase === 'battle') {
                document.dispatchEvent(new CustomEvent('datang:start-story-battle'));
                return;
            }
            if (!this.isVillageReady() || this.save.phase !== 'village') return;
            this.startDeparture();
        });
        document.querySelectorAll<HTMLElement>('[data-chore]').forEach((button) => {
            button.addEventListener('click', () => this.startChoreGame(button.dataset.chore ?? ''));
        });
        document.getElementById('camp-game-action')?.addEventListener('click', () => this.handleCampPrimary());
        document.getElementById('camp-game-field')?.addEventListener('click', (event) => {
            const choice = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-camp-choice]');
            if (choice?.dataset.campChoice) this.handleCampChoice(choice.dataset.campChoice);
        });
        document.querySelectorAll<HTMLElement>('[data-stealth-route]').forEach((button) => {
            button.addEventListener('click', () => this.chooseStealthRoute(button.dataset.stealthRoute ?? ''));
        });
        document.getElementById('stealth-action')?.addEventListener('click', () => this.handleStealthAction());
        document.querySelectorAll<HTMLElement>('[data-story-choice]').forEach((button) => {
            button.addEventListener('click', () => this.resolveStoryChoice(button.dataset.storyChoice ?? ''));
        });
        document.querySelectorAll<HTMLElement>('[data-market-bet]').forEach((button) => {
            button.addEventListener('click', () => this.playGamblingRound(button.dataset.marketBet ?? ''));
        });
        document.getElementById('market-gambling-action')?.addEventListener('click', () => this.handleGamblingAction());
        document.querySelectorAll<HTMLElement>('[data-chapter-action]').forEach((button) => {
            button.addEventListener('click', () => this.chapterAction(button.dataset.chapterAction ?? ''));
        });
        document.addEventListener('datang:interaction', (event) => this.onInteraction(event as CustomEvent));
        document.addEventListener('datang:battle-finished', (event) => this.onBattleFinished(event as CustomEvent));
        document.addEventListener('datang:story-map-action', (event) => this.onStoryMapAction(event as CustomEvent));
        document.addEventListener('datang:story-map-interaction', (event) => this.onStoryMapInteraction(event as CustomEvent));
        document.addEventListener('datang:story-map-complete', (event) => this.onStoryMapComplete(event as CustomEvent));
        document.addEventListener('datang:forest-alert', () => this.playForestDetected());
    }

    private restorePhase(): void {
        this.updateQuestHud();
        document.dispatchEvent(new CustomEvent('datang:chapter-phase', { detail: { phase: this.save.phase, checkpoint: this.save.checkpoint, restored: true } }));
        if (this.save.phase === 'intro') {
            this.playIntro();
            return;
        }
        if (this.save.phase === 'departure') {
            this.playDeparture();
            return;
        }
        if (this.save.phase === 'battle') {
            window.setTimeout(() => document.dispatchEvent(new CustomEvent('datang:start-story-battle')), 0);
            return;
        }
        if (this.save.phase === 'rescue') {
            this.playRescue();
            return;
        }
        if (this.save.phase === 'camp') {
            window.setTimeout(() => this.showCamp(), 0);
            if (this.save.mapActions.includes('camp:family-fire') && !this.save.choices['camp-family']) {
                window.setTimeout(() => this.startFamilyChoice(), 80);
            }
            return;
        }
        if (this.save.phase === 'dream') {
            this.playCampNightPrelude();
            return;
        }
        if (this.save.phase === 'morning') {
            this.playMorningDeparture();
            return;
        }
        if (this.save.phase === 'escort') {
            window.setTimeout(() => this.showStoryMap('escort'), 0);
            return;
        }
        if (this.save.phase === 'forest-attack') {
            this.playForestAttack();
            return;
        }
        if (this.save.phase === 'forest') {
            window.setTimeout(() => this.showStoryMap('forest'), 0);
            if (this.save.mapActions.includes('forest:catcher') && !this.save.choices['forest-catcher']) {
                window.setTimeout(() => this.startCatcherChoice(), 80);
            }
            return;
        }
        if (this.save.phase === 'patrol') {
            document.dispatchEvent(new CustomEvent('datang:start-patrol-battle'));
            return;
        }
        if (this.save.phase === 'ambush') {
            document.dispatchEvent(new CustomEvent('datang:start-ambush-battle'));
            return;
        }
        if (this.save.phase === 'finisher') {
            this.playAmbush();
            return;
        }
        if (this.save.phase === 'luoyang') {
            window.setTimeout(() => this.showStoryMap('luoyang'), 0);
            if (this.save.mapActions.includes('luoyang:refugees') && !this.save.choices['luoyang-relief']) {
                window.setTimeout(() => this.startReliefChoice(), 80);
            }
            return;
        }
        if (this.save.phase === 'arrival') {
            this.playArrival();
            return;
        }
        if (this.save.phase === 'luoyang-city') {
            window.setTimeout(() => this.showStoryMap('luoyang-city'), 0);
            return;
        }
        if (this.save.phase === 'wharf') {
            window.setTimeout(() => this.showStoryMap('wharf'), 0);
            return;
        }
        if (this.save.phase === 'prison') {
            window.setTimeout(() => this.showStoryMap('prison'), 0);
            return;
        }
        if (this.save.phase === 'epilogue') {
            this.playChapterEpilogue();
            return;
        }
        if (this.save.phase === 'complete') {
            this.showChapterComplete();
            return;
        }
        this.player?.setInputActive(true);
    }

    private playIntro(): void {
        this.setPhase('intro', '青石村·大旱');
        this.playSequence([
            { kicker: '唐高宗 · 永淳年间', title: '天下未乱', body: '北地久旱，盐铁、漕运与赈灾皆被层层盘剥。朝堂仍奏太平，百姓脚下的土地却已裂开。', tone: 'drought' },
            { kicker: '泽州 · 青石村', title: '井底见石', body: '黄土漫天，田垄龟裂。村长敲响铜钟，告诉所有人：今年，颗粒无收。', tone: 'drought' },
            { kicker: '村口', title: '赈粮未至', body: '老人说朝廷的粮迟迟不到。年轻人咬着牙：再等，全村都得饿死。', tone: 'drought' },
            { kicker: '牛家', title: '离乡', body: '牛伯和王婶收拾仅剩的家当，决定带着一家人去洛阳，投奔远房表姐牛婉娘。', speaker: '旁白', tone: 'road' },
            { kicker: '任务开始', title: '临行之前', body: '与家人逐一交谈，收好干粮包与火镰石。准备妥当后，从村东离开。', tone: 'road', action: '进入青石村' },
        ], () => {
            this.setPhase('village', '青石村·临行准备');
            this.player?.setInputActive(true);
            this.toast('主线任务', '临行之前：与家人告别，并收拾行装。');
        });
    }

    private onInteraction(event: CustomEvent): void {
        if (this.save.phase !== 'village') return;
        const detail = event.detail as { kind?: string; id?: string };
        if (!detail.id) return;
        if (detail.kind === 'dialogue' && VILLAGE_MEMORY_IDS.includes(detail.id)) {
            const action = detail.id.replace('village-', 'village:');
            if (this.save.mapActions.includes(action)) return;
            this.save.mapActions.push(action);
            const milestoneById: Record<string, string> = {
                'village-dry-well': 'village-dry-well',
                'village-relief-bell': 'village-farewell-bell',
                'village-relief-board': 'village-relief-register',
            };
            unlockMilestone(milestoneById[detail.id]);
            gainExperience(detail.id === 'village-relief-board' ? 7 : 5);
            if (detail.id === 'village-relief-board') ensureItem('village-relief-register');
            const completedMemories = VILLAGE_MEMORY_IDS.every((id) => this.save.mapActions.includes(id.replace('village-', 'village:')));
            if (completedMemories && !this.save.mapActions.includes('side:qingshi-last-look')) {
                this.save.mapActions.push('side:qingshi-last-look');
                unlockMilestone('qingshi-last-look');
                gainExperience(8);
            }
            this.saveProgress();
            this.updateQuestHud();
            this.toast(completedMemories ? '支线完成 · 临行前再看一眼' : '青石村见闻', completedMemories ? '三处旧景都已记下；阅历 +8。' : detail.id === 'village-relief-board' ? '获得青石村赈籍抄页；阅历 +7。' : '阅历 +5。');
            return;
        }
        const list = detail.kind === 'dialogue' ? this.save.talked : this.save.pickups;
        if (!list.includes(detail.id)) list.push(detail.id);
        this.saveProgress();
        this.updateQuestHud();
        if (this.isVillageReady()) {
            this.toast('准备完成', '一家人已经收拾妥当，可以从村东前往山道。');
            this.unlockBattleEntry();
        }
    }

    private isVillageReady(): boolean {
        return FAMILY_IDS.every((id) => this.save.talked.includes(id)) && PICKUP_IDS.every((id) => this.save.pickups.includes(id));
    }

    private startDeparture(): void {
        if (this.save.mapActions.includes('story:departure')) {
            this.setPhase('battle', '太行山道·流民劫粮');
            document.dispatchEvent(new CustomEvent('datang:start-story-battle'));
            return;
        }
        this.setPhase('departure', '青石村·村东旱路');
        this.playDeparture();
    }

    private playDeparture(): void {
        this.playSequence([
            { kicker: '青石村 · 村东', title: '村门在身后合上', body: '牛伯把最后一捆铺盖压紧，王婶回身替木门落了闩。屋里没有留下粮，也没有谁知道下一次回来会是什么年月。远处铜钟又响了一声，这次是为牛家送行。', speaker: '王婶', tone: 'drought', shot: 'wide' },
            { kicker: '太行旱路', title: '每个人都背着一点家', body: '牛伯挑锅与农具，王婶背衣被，二虎把花丫磨破的草鞋挂在自己包袱外。大牛走在最前面，干粮贴着后背，火镰石在腰间一步一响。', tone: 'road', shot: 'pan-right' },
            { kicker: '晌午', title: '路边没有可以问的人', body: '官道旁倒着一辆拆空的独轮车，车底只剩几粒发黑的粟米。更远处的荒坡上升着两缕炊烟，却没有人敢靠近陌生人的火堆。', tone: 'road', shot: 'push' },
            { kicker: '山坳', title: '把粮留下', body: '两个人从枯树后走出。高个握着木棍，自称黑狗；瘦个堵住退路，别人叫他麻三。他们的衣裳比牛家更破，眼睛却只盯着大牛背后的干粮包：“我们不伤人。把吃的留下。”', tone: 'danger', beat: 'threat', shot: 'close' },
            { kicker: '牛大牛', title: '弟妹站到我身后', body: '大牛把扁担横在身前。黑狗没有再劝，木棍拖过碎石；麻三则绕向王婶与两个孩子。山风把最后一句“别逼我们”吹散，第一次交手已经无法避开。', tone: 'danger', beat: 'approach', shot: 'hold', action: '迎战流民' },
        ], () => {
            if (!this.save.mapActions.includes('story:departure')) this.save.mapActions.push('story:departure');
            unlockMilestone('qingshi-departure-road');
            this.setPhase('battle', '太行山道·流民劫粮');
            document.dispatchEvent(new CustomEvent('datang:start-story-battle'));
        });
    }

    private unlockBattleEntry(): void {
        const button = document.getElementById('battle-entry-button') as HTMLButtonElement | null;
        if (!button) return;
        const routeOpen = this.save.phase === 'village' || this.save.phase === 'battle';
        const unlocked = routeOpen && this.isVillageReady();
        button.hidden = !routeOpen;
        button.disabled = !unlocked;
        button.classList.toggle('locked', !unlocked);
        const label = button.querySelector('small');
        if (label) label.textContent = unlocked ? '一家人已准备妥当' : '完成临行准备后解锁';
    }

    private onBattleFinished(event: CustomEvent): void {
        const detail = event.detail as { victory?: boolean; scripted?: boolean; training?: boolean; scenario?: string };
        if (detail.training) return;
        if (detail.scenario === 'bounty') {
            if (detail.victory && !this.save.mapActions.includes('luoyang-city:bounty-board')) {
                this.save.mapActions.push('luoyang-city:bounty-board');
                unlockMilestone('luoyang-grain-bandits');
                this.saveProgress();
                this.toast('悬赏完成 · 洛水盗粮案', '获得阅历、铜钱与半页赈粮账册。');
            }
            if (detail.victory) {
                this.setPhase('luoyang-city', '洛阳南市·周记木行');
                this.showStoryMap('luoyang-city');
            } else {
                this.save.mapActions = this.save.mapActions.filter((entry) => entry !== 'wharf:warehouse');
                this.setPhase('wharf', '洛水码头·废弃盐栈外');
                this.showStoryMap('wharf');
            }
            return;
        }
        if (detail.scenario === 'ambush') {
            if (detail.victory) {
                this.setPhase('finisher', '密林·大悲掌终式');
                this.playAmbush();
            } else {
                this.save.mapActions = this.save.mapActions.filter((entry) => entry !== 'forest:assassin');
                this.setPhase('forest', '洛阳道·密林检查点');
                this.showStoryMap('forest');
            }
            return;
        }
        if (detail.scenario === 'patrol') {
            if (detail.victory) {
                if (!this.save.mapActions.includes('forest:scout-camp')) this.save.mapActions.push('forest:scout-camp');
                unlockMilestone('forest-patrol-defeated');
                this.saveProgress();
                this.toast('隐藏战斗 · 清除暗哨', '获得黑竹传讯哨、阅历与铜钱；密林警戒暂时解除。');
            }
            this.setPhase('forest', detail.victory ? '洛阳道·暗哨已除' : '洛阳道·受伤捕快处');
            this.showStoryMap('forest');
            return;
        }
        if (detail.scripted) {
            this.setPhase('rescue', '太行山道·官差救援');
            this.playRescue();
            return;
        }
        if (!detail.victory) {
            this.setPhase('village', '青石村·整顿');
            this.updateQuestHud();
        }
    }

    private playRescue(): void {
        this.playSequence([
            { kicker: '太行山道', title: '马蹄声近', body: '牛大牛倒在黄土里。黑狗正要去抢粮袋，远处忽然响起一声暴喝。', tone: 'danger', beat: 'aftermath', shot: 'wide' },
            { kicker: '泽州捕头', title: '活着的人先扶起来', body: '“官差办案！放下兵器！”赵震领人冲进山坳。黑狗和麻三丢棍逃进荒坡，他却没有命人放箭，只让两名捕快记下去向：“饿成贼也是贼，但先别把逃荒人逼成死人。”', speaker: '赵震', tone: 'road', beat: 'aftermath', shot: 'push' },
            { kicker: '押送队', title: '四名捕快，一辆囚车', body: '队伍只剩四名捕快：一人牵马，一人扶着伤臂，两人守住铁皮囚车。水囊已经见底，左轮的车轴还在渗油。赵震押的显然不是可以随意停留的普通犯人。', speaker: '赵震', tone: 'road', shot: 'pan-right' },
            { kicker: '牛家', title: '后脑不能再挨第二下', body: '赵震蹲下摸过大牛后脑的肿块，用冷水浸布扎紧：“命保住了，今晚若呕吐、眼花，立刻叫我。再挨一下，谁也救不了。”花丫这才敢把攥皱的衣角松开。', speaker: '赵震', tone: 'rest', shot: 'close' },
            { kicker: '去洛阳', title: '我们不带百姓', body: '牛伯说明投亲去处，想求一程照应。赵震先摇头：“囚车里的人比山匪麻烦。你们跟着，遇上劫囚的便是五条人命压在我身上。”二虎抱紧花丫，没有出声。', speaker: '赵震', tone: 'road', shot: 'hold' },
            { kicker: '同行条件', title: '同行不是搭车', body: '赵震看了看两个孩子，最终把一只空水囊递给大牛：“天黑前跟上。挑水、喂马、生火、修车，能做多少做多少；不许靠近囚车，更不许同犯人说话。答应这些，我带你们走到洛阳道。”', speaker: '赵震', tone: 'road', shot: 'push' },
            { kicker: '铁皮囚车', title: '囚车里的人睁开了眼', body: '车帘被风掀起一线。里面的人没有看赵震，也没有看逃走的山匪，只盯着大牛垂在身侧的右手与掌根旧茧。两人视线相触时，他已经重新闭上眼，一句话也没说。', speaker: '无名囚犯', tone: 'danger', beat: 'story', shot: 'close' },
            { kicker: '太行驿道', title: '天黑前扎营', body: '牛伯背起大牛的行囊，王婶扶他跟上车辙。夕阳沉进山梁前，押送队在废驿旁停下：水、马、火、车轴都等着人手，而囚车始终停在火光照不到的地方。', tone: 'night', shot: 'wide', action: '进入夜宿营地' },
        ], () => {
            if (!this.save.mapActions.includes('story:rescue-escort-terms')) {
                this.save.mapActions.push('story:rescue-escort-terms');
                unlockMilestone('zhao-escort-terms');
                gainBond('zhao-zhen', 1);
                gainExperience(6);
                this.saveProgress();
            }
            this.setPhase('camp', '太行山驿道·夜宿');
            this.showCamp();
        });
    }

    private showCamp(): void {
        this.player?.setInputActive(false);
        const prompt = document.getElementById('interaction-prompt'); if (prompt) prompt.hidden = true;
        if (this.campPanel) this.campPanel.hidden = true;
        this.showStoryMap('camp');
        this.updateQuestHud();
    }

    private startChoreGame(id: string): void {
        if (!CHORE_IDS.includes(id) || this.save.chores.includes(id) || this.activeChore) return;
        this.activeChore = id as ChoreId;
        this.pendingChoreCompletion = null;
        this.campResultOpen = false;
        this.campRound = 0;
        this.campScore = 0;
        this.campMistakes = 0;
        this.campTapCount = 0;
        this.campPosition = 8;
        this.campDirection = 1;
        this.campStartedAt = performance.now();
        this.stopCampTimer();
        if (!this.campPanel) return;
        this.campPanel.hidden = false;
        this.campPanel.dataset.game = this.activeChore;
        const definitions: Record<ChoreId, [string, string, string]> = {
            water: ['浅泉取水', '稳住扁担', '水桶经过中央安全区时按下 SPACE，连续稳住三次。'],
            horse: ['安抚驿马', '察看反应', '根据驿马的动作选择合适的照料方式，完成三轮。'],
            fire: ['火镰引火', '连续打火', '在火星熄灭前快速敲击火镰十次，让绒草燃烧起来。'],
            cart: ['楔紧车轴', '选择木楔', '观察车轴缝隙，选择厚薄合适的木楔，完成三处。'],
        };
        const [titleCopy, actionCopy, instructionCopy] = definitions[this.activeChore];
        const title = document.getElementById('camp-game-title'); if (title) title.textContent = titleCopy;
        const instruction = document.getElementById('camp-game-instruction'); if (instruction) instruction.textContent = instructionCopy;
        const action = document.getElementById('camp-game-action');
        if (action) { action.textContent = `${actionCopy}　SPACE`; action.hidden = this.activeChore === 'horse' || this.activeChore === 'cart'; }
        const feedback = document.getElementById('camp-game-feedback'); if (feedback) feedback.textContent = '准备好了就开始。';
        this.renderChoreRound();
        if (this.activeChore === 'water') {
            this.campTimer = window.setInterval(() => {
                if (this.activeChore !== 'water' || this.campResultOpen) return;
                this.campPosition += this.campDirection * 2.35;
                if (this.campPosition >= 98 || this.campPosition <= 2) this.campDirection *= -1;
                const marker = document.getElementById('camp-balance-marker');
                if (marker) marker.style.left = `${this.campPosition}%`;
            }, 30);
        }
        if (this.activeChore === 'fire') {
            this.campStartedAt = performance.now();
            this.campTimer = window.setInterval(() => this.updateFireTimer(), 100);
        }
    }

    private renderChoreRound(): void {
        if (!this.activeChore) return;
        const field = document.getElementById('camp-game-field');
        const round = document.getElementById('camp-game-round');
        if (!field || !round) return;
        if (this.activeChore === 'water') {
            round.textContent = `平衡 ${this.campRound} / 3`;
            field.innerHTML = '<div class="camp-balance"><span class="safe-zone"></span><i id="camp-balance-marker"></i></div><small>让木桶停在金色区域</small>';
            this.setCampProgress(this.campRound / 3);
            return;
        }
        if (this.activeChore === 'fire') {
            round.textContent = `火星 ${this.campTapCount} / 10`;
            field.innerHTML = `<div class="camp-fire"><i id="camp-fire-spark">火</i><span id="camp-fire-time">剩余 ${this.campFireDuration().toFixed(1)} 息</span></div><small>连续点击按钮或按 SPACE</small>`;
            this.setCampProgress(this.campTapCount / 10);
            return;
        }
        if (this.activeChore === 'horse') {
            const cues = [
                ['驿马耳朵向后压，鼻息急促。', 'soothe'],
                ['驿马低头嗅着空草袋。', 'feed'],
                ['缰绳绷得太紧，驿马不断甩头。', 'loosen'],
            ];
            const cue = cues[this.campRound] ?? cues[2];
            round.textContent = `安抚 ${this.campRound} / 3`;
            field.innerHTML = `<div class="camp-cue"><b>${cue[0]}</b><div><button data-camp-choice="feed">递上草料</button><button data-camp-choice="soothe">轻声抚颈</button><button data-camp-choice="loosen">放松缰绳</button></div></div>`;
            field.dataset.answer = cue[1];
            this.setCampProgress(this.campRound / 3);
            return;
        }
        const gaps = [
            ['缝隙只有一指，木楔太厚会撑裂车轴。', 'thin'],
            ['轴套晃动适中，需要刚好填实。', 'medium'],
            ['旧木已经磨损，缝隙足有三指。', 'thick'],
        ];
        const gap = gaps[this.campRound] ?? gaps[2];
        round.textContent = `车轴 ${this.campRound} / 3`;
        field.innerHTML = `<div class="camp-cue cart"><b>${gap[0]}</b><div><button data-camp-choice="thin">薄木楔</button><button data-camp-choice="medium">中木楔</button><button data-camp-choice="thick">厚木楔</button></div></div>`;
        field.dataset.answer = gap[1];
        this.setCampProgress(this.campRound / 3);
    }

    private handleCampPrimary(): void {
        if (this.campResultOpen) { this.closeChoreResult(); return; }
        if (this.activeChore === 'water') {
            const position = this.campQaPerfect() ? 50 : this.campPosition;
            const distance = Math.abs(position - 50);
            const feedback = document.getElementById('camp-game-feedback');
            if (distance <= 17) {
                this.campScore += Math.max(60, Math.round(100 - distance * 2.4));
                this.campRound += 1;
                if (feedback) feedback.textContent = distance < 7 ? '稳稳当当，水面几乎没有晃动！' : '桶身晃了两下，总算稳住。';
                if (this.campRound >= 3) this.finishChoreGame(Math.round(this.campScore / 3));
                else { this.campPosition = 8; this.renderChoreRound(); }
            } else {
                this.campMistakes += 1;
                if (feedback) feedback.textContent = '扁担偏了，水洒出不少。等木桶回到中央再稳住！';
            }
            return;
        }
        if (this.activeChore === 'fire') {
            this.campTapCount += 1;
            const spark = document.getElementById('camp-fire-spark');
            spark?.classList.remove('strike'); void spark?.offsetWidth; spark?.classList.add('strike');
            const round = document.getElementById('camp-game-round'); if (round) round.textContent = `火星 ${this.campTapCount} / 10`;
            this.setCampProgress(this.campTapCount / 10);
            if (this.campTapCount >= 10) {
                const elapsed = (performance.now() - this.campStartedAt) / 1000;
                this.finishChoreGame(this.campQaPerfect() ? 100 : Math.max(60, Math.round(105 - elapsed * 7 - this.campMistakes * 4)));
            }
        }
    }

    private handleCampChoice(choice: string): void {
        if (!this.activeChore || this.campResultOpen || (this.activeChore !== 'horse' && this.activeChore !== 'cart')) return;
        const field = document.getElementById('camp-game-field');
        const feedback = document.getElementById('camp-game-feedback');
        if (choice !== field?.dataset.answer) {
            this.campMistakes += 1;
            if (feedback) feedback.textContent = this.activeChore === 'horse' ? '驿马更加焦躁了，再看看它的动作。' : '尺寸不合，木楔塞不稳，重新选一块。';
            return;
        }
        this.campScore += 100;
        this.campRound += 1;
        if (feedback) feedback.textContent = this.activeChore === 'horse' ? '判断正确，驿马渐渐安静下来。' : '木楔严丝合缝，车轮不再晃动。';
        if (this.campRound >= 3) this.finishChoreGame(Math.max(60, Math.round(this.campScore / 3 - this.campMistakes * 8)));
        else this.renderChoreRound();
    }

    private updateFireTimer(): void {
        if (this.activeChore !== 'fire' || this.campResultOpen) return;
        const remaining = this.campFireDuration() - (performance.now() - this.campStartedAt) / 1000;
        const time = document.getElementById('camp-fire-time'); if (time) time.textContent = `剩余 ${Math.max(0, remaining).toFixed(1)} 息`;
        if (remaining > 0) return;
        this.campMistakes += 1;
        this.campTapCount = 0;
        this.campStartedAt = performance.now();
        const feedback = document.getElementById('camp-game-feedback'); if (feedback) feedback.textContent = '火星熄了。重新聚拢绒草，再快一些！';
        this.renderChoreRound();
    }

    private finishChoreGame(score: number): void {
        if (!this.activeChore) return;
        this.stopCampTimer();
        score = Math.max(0, Math.min(100, score));
        const id = this.activeChore;
        const grade = score >= 90 ? '甲' : score >= 75 ? '乙' : '丙';
        if (!this.save.chores.includes(id)) this.save.chores.push(id);
        const key = `camp:${id}`;
        if (!this.save.mapActions.includes(key)) this.save.mapActions.push(key);
        this.save.choreScores[id] = score;
        this.pendingChoreCompletion = id;
        this.campResultOpen = true;
        this.saveProgress();
        this.updateQuestHud();
        const field = document.getElementById('camp-game-field');
        const replies: Record<ChoreId, string> = {
            water: '花丫抱住水囊：“大牛哥挑回来的水，一滴都没洒进土里。”',
            horse: '赵震点了点头：“懂得看马的性子，路上能少吃很多苦。”',
            fire: '王婶把二虎拉近火边：“有这堆火，今夜孩子不会受冻了。”',
            cart: '囚车里的人低声道：“这双手……不像第一次摸车轴。”',
        };
        if (field) field.innerHTML = `<div class="camp-result-seal"><small>劳作评价</small><b>${grade}</b><span>${score} 分</span></div>`;
        const round = document.getElementById('camp-game-round'); if (round) round.textContent = `完成 · 评价 ${grade}`;
        const feedback = document.getElementById('camp-game-feedback'); if (feedback) feedback.textContent = replies[id];
        const action = document.getElementById('camp-game-action'); if (action) { action.hidden = false; action.textContent = '返回营地'; }
        this.setCampProgress(1);
    }

    private closeChoreResult(): void {
        const id = this.pendingChoreCompletion;
        if (!id) return;
        const messages: Record<ChoreId, string> = {
            water: '清水已经挑回，足够所有人饮用。',
            horse: '两匹驿马吃下草料，焦躁的鼻息渐渐平稳。',
            fire: '绒草被火星点燃，营地终于有了暖意。',
            cart: '松动的车轴被重新楔紧，明日可以继续赶路。',
        };
        if (this.campPanel) this.campPanel.hidden = true;
        this.activeChore = null;
        this.pendingChoreCompletion = null;
        this.campResultOpen = false;
        const learnedSweep = CHORE_IDS.every((chore) => this.save.chores.includes(chore)) && !this.save.skills.includes('横担扫');
        if (learnedSweep) {
            this.save.skills.push('横担扫');
            learnSkill('shoulder-pole-sweep');
            unlockMilestone('camp-shoulder-pole-sweep');
            this.saveProgress();
            this.updateQuestHud();
        }
        document.dispatchEvent(new CustomEvent('datang:story-map-mark-complete', { detail: { map: 'camp', action: id, message: messages[id] } }));
        this.toast(learnedSweep ? '武学领悟 · 横担扫' : `营地杂务 · ${this.save.choreScores[id]} 分`, learnedSweep ? '四项劳作连成一势：沉肩、转腰，以横担扫开身前数敌。' : messages[id]);
    }

    private setCampProgress(ratio: number): void {
        const bar = document.getElementById('camp-game-progress');
        if (bar) bar.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    }

    private stopCampTimer(): void {
        if (this.campTimer !== null) window.clearInterval(this.campTimer);
        this.campTimer = null;
    }

    private campQaPerfect(): boolean {
        if (typeof window === 'undefined') return false;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        return localHosts.has(window.location.hostname) && new URLSearchParams(window.location.search).get('campTest') === 'perfect';
    }

    private campFireDuration(): number {
        return this.campQaPerfect() ? 30 : 6.5;
    }

    private startStealthRouteChoice(): void {
        const panel = document.getElementById('stealth-panel');
        if (!panel || this.stealthRiskActive || this.save.mapActions.includes('forest:bell-rope')) return;
        this.stopStealthTimer();
        panel.hidden = false;
        panel.dataset.mode = 'choice';
        const title = document.getElementById('stealth-title'); if (title) title.textContent = '选择潜入路线';
        const instruction = document.getElementById('stealth-instruction'); if (instruction) instruction.textContent = '响绳横在林间，一旦触碰就会惊动黑衣人。';
        const options = document.getElementById('stealth-route-options'); if (options) options.hidden = false;
        const timing = document.getElementById('stealth-timing'); if (timing) timing.hidden = true;
        const action = document.getElementById('stealth-action'); if (action) action.hidden = true;
        const feedback = document.getElementById('stealth-feedback'); if (feedback) feedback.textContent = '赵震压低声音：“选一条路，别碰到铜铃。”';
    }

    private chooseStealthRoute(route: string): void {
        const panel = document.getElementById('stealth-panel');
        if (!panel || panel.hidden) return;
        if (route === 'safe') {
            this.completeStealthRoute('safe');
            return;
        }
        if (route !== 'risky') return;
        this.stealthRiskActive = true;
        this.stealthPosition = 5;
        this.stealthDirection = 1;
        panel.dataset.mode = 'timing';
        const title = document.getElementById('stealth-title'); if (title) title.textContent = '穿过铃阵';
        const instruction = document.getElementById('stealth-instruction'); if (instruction) instruction.textContent = '标记进入中央安全区时按下 SPACE，落脚必须悄无声息。';
        const options = document.getElementById('stealth-route-options'); if (options) options.hidden = true;
        const timing = document.getElementById('stealth-timing'); if (timing) timing.hidden = false;
        const action = document.getElementById('stealth-action'); if (action) { action.hidden = false; action.textContent = '穿阵　SPACE'; }
        const feedback = document.getElementById('stealth-feedback'); if (feedback) feedback.textContent = '铜铃随风轻晃，只有一瞬空隙。';
        this.stopStealthTimer();
        this.stealthTimer = window.setInterval(() => {
            if (!this.stealthRiskActive) return;
            this.stealthPosition += this.stealthDirection * 2.65;
            if (this.stealthPosition >= 98 || this.stealthPosition <= 2) this.stealthDirection *= -1;
            const marker = document.getElementById('stealth-marker'); if (marker) marker.style.left = `${this.stealthPosition}%`;
        }, 30);
    }

    private handleStealthAction(): void {
        if (!this.stealthRiskActive) return;
        const position = this.stealthQaPerfect() ? 50 : this.stealthPosition;
        if (Math.abs(position - 50) <= 13) {
            this.completeStealthRoute('risky');
            return;
        }
        this.stopStealthTimer();
        this.stealthRiskActive = false;
        const panel = document.getElementById('stealth-panel'); if (panel) panel.hidden = true;
        document.dispatchEvent(new CustomEvent('datang:forest-raise-alert', { detail: { amount: 95, source: 'bell-rope' } }));
        this.toast('潜行失手', '鞋底踩断枯枝，铜铃响成一片！');
    }

    private completeStealthRoute(route: 'safe' | 'risky'): void {
        this.stopStealthTimer();
        this.stealthRiskActive = false;
        const panel = document.getElementById('stealth-panel'); if (panel) panel.hidden = true;
        const bellKey = 'forest:bell-rope';
        const routeKey = route === 'risky' ? 'forest:route-swift' : 'forest:route-safe';
        if (!this.save.mapActions.includes(bellKey)) this.save.mapActions.push(bellKey);
        if (!this.save.mapActions.includes(routeKey)) this.save.mapActions.push(routeKey);
        if (route === 'risky') {
            gainExperience(18);
            unlockMilestone('forest-silent-bell-route');
        }
        this.saveProgress();
        this.updateQuestHud();
        document.dispatchEvent(new CustomEvent('datang:story-map-mark-complete', { detail: { map: 'forest', action: 'bell-rope', message: route === 'risky' ? '大牛踏过三根响绳，落地时连一片枯叶都没有惊动。' : '大牛沿树根绕到后方，稳稳剪断了示警响绳。' } }));
        this.toast(route === 'risky' ? '无声穿阵 · 阅历 +18' : '响绳已断', route === 'risky' ? '冒险路线成功，黑衣人没有察觉。' : '安全路线完成，林中警戒已经解除。');
    }

    private playForestDetected(): void {
        if (this.save.phase !== 'forest' || (this.cinematic && !this.cinematic.hidden)) return;
        if (!this.save.mapActions.includes('forest:scout-camp')) {
            this.playSequence([
                { kicker: '密林警戒', title: '铜铃骤响', body: '细绳牵动树梢上的铜铃。黑暗中立刻亮起两点火光，守在总绳旁的黑衣暗哨一前一后封住退路。', tone: 'danger' },
                { kicker: '遭遇战', title: '暗哨截路', body: '赵震被更远处的追兵缠住，只来得及把短刀掷到大牛脚边：“先打掉传讯哨，别让他们继续叫人！”', speaker: '赵震', tone: 'night', action: '迎战黑衣暗哨' },
            ], () => {
                this.setPhase('patrol', '洛阳道·警戒遭遇');
                document.dispatchEvent(new CustomEvent('datang:start-patrol-battle'));
            });
            return;
        }
        this.playSequence([
            { kicker: '密林警戒', title: '铜铃骤响', body: '细绳牵动树梢上的铜铃。黑暗中立刻亮起两点火光，数名黑衣人循声包抄而来。', tone: 'danger' },
            { kicker: '赵震掩护', title: '退回检查点', body: '赵震掷出一枚石子引开追兵，拉着大牛退回受伤捕快身边：“再急一步，花丫就真救不回来了。”', speaker: '赵震', tone: 'night', action: '重新潜入' },
        ], () => {
            this.toast('潜行失败', '警戒降至 35，已退回受伤捕快处。');
            this.updateQuestHud();
        });
    }

    private stopStealthTimer(): void {
        if (this.stealthTimer !== null) window.clearInterval(this.stealthTimer);
        this.stealthTimer = null;
    }

    private stealthQaPerfect(): boolean {
        if (typeof window === 'undefined') return false;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        return localHosts.has(window.location.hostname) && new URLSearchParams(window.location.search).get('stealthTest') === 'perfect';
    }

    private playDream(): void {
        this.playSequence([
            { kicker: '深夜', title: '高热', body: '后脑的伤让大牛浑身滚烫。火光、铁链和家人的低语被拉得越来越远，最后只剩一阵仿佛从十五年前吹来的风。', tone: 'night', shot: 'close' },
            { kicker: '梦境边缘', title: '火星变成了雪', body: '眼前最后一点篝火升到半空，忽然化作漫天白雪。脚下不再是太行黄土，而是一层从未被人踩过的冰面。', tone: 'dream', shot: 'wide' },
            { kicker: '无名雪山', title: '雪山无路', body: '风雪尽头，一个看不清面容的老和尚背对山崖而立。大牛想走近，却发现雪地里已经有一串孩子的脚印，比自己的脚小得多。', tone: 'dream', shot: 'push' },
            { kicker: '八岁的旧影', title: '你已经走过一次', body: '一个模糊的孩子沿脚印跑向老僧，灰衣、布鞋、右腕缠着旧伤布。大牛追不上他，也看不清那张脸，只听见老僧说：“忘了人，不要忘了为何出掌。”', tone: 'dream', shot: 'pan-right' },
            { kicker: '无名老僧', title: '大悲无相', body: '“心无所住，掌无定形。掌不是为胜人，是为让该活的人活下来。记住——大悲，无相。”', speaker: '老和尚', tone: 'dream', shot: 'close' },
            { kicker: '掌法自动演示 · 起势', title: '沉肩，收肘，守住中门', body: '老僧左脚踏进雪里，肩背先松，右掌贴肋而藏。大牛不能移动，也不能选择，只能看着自己的身体与那道身影同时摆出起势。', tone: 'dream', beat: 'approach', shot: 'hold', action: '自动演示 · 不可操作' },
            { kicker: '掌法自动演示 · 行势', title: '转腰，换步，力从足起', body: '雪面上的脚印连成半弧。腰胯带动肩臂，掌心始终不抢在身体之前；每转过一次，丹田的热流便沿脊背向右掌推进一寸。', tone: 'dream', beat: 'story', shot: 'pan-left', action: '自动演示 · 不可操作' },
            { kicker: '掌法自动演示 · 第一式', title: '无相推山', body: '老僧并未触碰山石，只将右掌平平推出。风雪先停了一瞬，随后整片雪幕从掌前向两侧分开。大牛的手也随之推出，掌根旧茧灼热如火。', tone: 'dream', beat: 'impact', shot: 'push', action: '自动演示 · 第一式' },
            { kicker: '梦醒之前', title: '别回头看我的脸', body: '山崖、孩子与老僧同时被风雪吞没。最后传来的声音近得像在耳边：“等你想起这一掌救过谁，自会想起自己是谁。”', speaker: '老和尚', tone: 'dream', shot: 'close' },
            { kicker: '领悟', title: '大悲掌（残）', body: '大牛在出掌的姿势里惊醒。记忆已经散去，起势、换步与第一式却刻进筋骨；丹田那团陌生热流仍未消退。', tone: 'night', action: '领悟第一式' },
        ], () => {
            const key = 'story:dream-first-form';
            if (!this.save.skills.includes('大悲掌（残）')) this.save.skills.push('大悲掌（残）');
            learnSkill('great-compassion-palm');
            if (!this.save.mapActions.includes(key)) {
                this.save.mapActions.push(key);
                unlockMilestone('dream-first-form');
                gainExperience(10);
                this.saveProgress();
            }
            this.setPhase('morning', '太行驿道·破晓');
            this.playMorningDeparture();
        });
    }

    private playMorningDeparture(): void {
        const key = 'story:morning-departure';
        this.playSequence([
            { kicker: '太行驿道 · 破晓', title: '雪停在睁眼以前', body: '大牛猛地坐起，眼前仍是昨夜的火堆。王婶守在旁边，手里攥着已经换过三次的湿布；花丫趴在包袱上睡着，怀里还压着藏给哥哥的半块饼。', speaker: '王婶', tone: 'rest', shot: 'close' },
            { kicker: '赵震验伤', title: '先站稳，再赶路', body: '赵震让大牛看着自己的手指，确认他没有重影，又按住后脑伤处：“热退了，路上仍不能逞强。眼花就坐下，吐了就叫我，别拿十六岁的命同车程赌。”', speaker: '赵震', tone: 'road', shot: 'hold' },
            { kicker: '昨夜', title: '你在梦里出过一掌', body: '二虎学着大牛睡梦中的样子，先收肘再推出右掌。牛伯说那不是胡乱挥手：脚、腰、肩像练过千百遍。大牛低头看向掌根，雪山里的灼热再次轻轻跳动。', speaker: '二虎', tone: 'dream', shot: 'pan-left' },
            { kicker: '铁皮囚车', title: '少了一声铁链响', body: '众人收拾铺盖时，囚车里安静得反常。那名犯人背对晨光坐着，右腕铁链不知何时被挪到不会碰栏的位置，仿佛昨夜每一句梦话他都听得清清楚楚。', speaker: '无名囚犯', tone: 'danger', shot: 'close' },
            { kicker: '洛阳道', title: '把火埋进土里', body: '牛伯用黄土盖住余烬，王婶把最后一碗热水装进水囊。四名捕快重新各守一角，赵震抬手示意启程。牛家跟在囚车左后方，第一次作为队伍的一部分走上洛阳道。', speaker: '赵震', tone: 'road', shot: 'wide', action: '开始押送同行' },
        ], () => {
            if (!this.save.mapActions.includes(key)) {
                this.save.mapActions.push(key);
                unlockMilestone('escort-morning-departure');
                gainExperience(6);
                this.saveProgress();
            }
            this.setPhase('escort', '洛阳道·押送同行');
            this.showStoryMap('escort');
        });
    }

    private playCampNightPrelude(): void {
        const key = 'story:camp-night-prelude';
        if (this.save.mapActions.includes(key)) {
            this.playDream();
            return;
        }
        const sharedMeal = this.save.choices['camp-family'] === 'parents';
        const familyStep: StoryStep = sharedMeal
            ? { kicker: '牛家篝火', title: '谁也不许再省', body: '大牛把饼重新掰匀。牛伯沉默着接过自己的那份，王婶没有再推让，只把最热的一碗稀粥放到大牛面前。', speaker: '王婶', tone: 'night' }
            : { kicker: '牛家篝火', title: '藏起来的半块饼', body: '花丫吃得很慢，趁王婶低头收碗，把半块饼藏进大牛包袱。二虎看见了，却难得没有拆穿妹妹。', speaker: '花丫', tone: 'night' };
        this.playSequence([
            { kicker: '押送营地 · 二更', title: '最后一圈火', body: '四项杂务做完，浅泉水已经烧开，驿马安静下来，囚车木轴也不再作响。赵震沿营地走了一圈，把后半夜的守位重新排好。', speaker: '赵震', tone: 'night' },
            familyStep,
            { kicker: '赵震巡营', title: '伤员与囚车', body: '一名捕快的伤臂重新渗血，另一人把仅剩的盐撒进马料。赵震将自己的水分给伤员，却把囚车钥匙重新缠到腕上：“今夜谁都能睡，守车的人不能。”', speaker: '赵震', tone: 'night', shot: 'pan-right' },
            { kicker: '囚车旁', title: '他在看你的右手', body: '大牛起身添柴时，囚车里的犯人忽然睁眼。他没有看火，也没有看钥匙，只盯着大牛掌根那层与农活不同的旧茧。', tone: 'night', beat: 'threat' },
            { kicker: '三更以后', title: '半夜有人添过火', body: '大牛迷迷糊糊听见王婶把柴枝压进余烬，又听见牛伯起身替赵震牵回受惊的马。逃荒路上没有真正的客人，每个人都在用自己还能动的手守住这个夜晚。', speaker: '王婶', tone: 'rest', shot: 'hold' },
            { kicker: '夜深', title: '旧伤发热', body: '山风从车轮间穿过。后脑伤口一阵阵跳痛，大牛裹紧衣襟，仍觉得雪一样的寒意正从骨头深处漫上来。', tone: 'night', action: '靠着火堆合眼' },
        ], () => {
            if (!this.save.mapActions.includes(key)) this.save.mapActions.push(key);
            unlockMilestone('camp-night-watch');
            this.saveProgress();
            this.playDream();
        });
    }

    private playForestAttack(): void {
        const key = 'story:forest-attack';
        this.playSequence([
            { kicker: '洛阳道 · 申时', title: '林影吞掉了官道', body: '押送队走进密林时，太阳还挂在山脊上，树冠却把天光压成了薄薄一线。赵震让四名捕快收紧队形，牛家五口全部跟在囚车左后方。', speaker: '赵震', tone: 'road', shot: 'wide' },
            { kicker: '密林入口', title: '鸟鸣停了', body: '先是蝉声断掉，接着连马蹄落地都显得太响。赵震忽然抬拳示停；同一瞬间，囚车里的犯人睁开眼，像是比所有人都早一步知道前面有什么。', speaker: '赵震', tone: 'danger', beat: 'threat', shot: 'push' },
            { kicker: '第一支弩箭', title: '不是冲着粮来的', body: '弩箭从右侧树隙射出，钉断领马缰绳。第二箭擦过年轻捕快肩头，第三箭却直取赵震腕上的囚车钥匙。黑衣人没有看牛家的粮袋一眼。', tone: 'ambush', beat: 'impact', shot: 'pan-right' },
            { kicker: '伏击', title: '前轮陷进了坑里', body: '囚车前轮猛地陷入铺着枯叶的浅坑，车身横堵官道。两名黑衣客缠住赵震，另几人从树后扑向车门；受伤捕快抱住钥匙滚下斜坡，在泥地里留出一串血迹。', tone: 'ambush', beat: 'approach', shot: 'close' },
            { kicker: '牛家', title: '花丫被冲散', body: '受惊的驿马撞翻行囊。牛伯护住王婶，二虎被倒下的车辕隔在另一侧；花丫想绕回大牛身边，却被一名黑衣客捂住嘴拖进林间。她只来得及扯下一截红布系在低枝上。', speaker: '花丫', tone: 'ambush', beat: 'threat', shot: 'pan-left' },
            { kicker: '赵震', title: '沿血迹找人', body: '赵震用刀背逼退面前两人，高声让牛伯带家人守住囚车：“大牛，跟着血迹进去！先找到受伤捕快，再找花丫。看见细绳和铜铃，千万别碰！”', speaker: '赵震', tone: 'danger', beat: 'approach', shot: 'close' },
            { kicker: '密林深处', title: '每一片叶子都像有人', body: '黑衣人主动退入林中，显然早已布好第二道包围。大牛捡起捕快掉落的小刀，沿泥地血迹追去；身后的刀兵声很快被层层树木吞没。', tone: 'night', shot: 'wide', action: '进入密林追踪' },
        ], () => {
            if (!this.save.mapActions.includes(key)) {
                this.save.mapActions.push(key);
                unlockMilestone('forest-attack-begins');
                gainExperience(8);
                this.saveProgress();
            }
            this.setPhase('forest', '洛阳道·密林追踪');
            this.showStoryMap('forest');
        });
    }

    private playAmbush(): void {
        this.playSequence([
            { kicker: '首领败退', title: '刀势已穷', body: '黑衣首领被大牛逼退到老树下，肩头与腿侧都已见血。他忽然弃刀后撤，一把扣住花丫咽喉，把她挡在自己与赵震之间。', tone: 'ambush', beat: 'aftermath', shot: 'hold' },
            { kicker: '最后的要挟', title: '花丫被擒', body: '他逼赵震交出囚车钥匙，又命大牛退后三步。花丫不敢挣扎，只在看见哥哥时喊出一声：“大牛哥！”', speaker: '花丫', tone: 'ambush', beat: 'threat', shot: 'close' },
            { kicker: '生死一瞬', title: '大悲无相', body: '丹田骤然滚烫。踏步、转腰、出掌——在意识反应之前，身体已经穿过火光与刀影。', tone: 'ambush', beat: 'qte', action: '出掌　SPACE', qte: true },
            { kicker: '一掌', title: '全场俱寂', body: '掌力正中黑衣人后心。林间只剩囚车木轮缓慢转动的吱呀声。他七窍溢血，死死盯着大牛：“少……少林……大悲掌？！”', tone: 'ambush', beat: 'impact' },
            { kicker: '囚车', title: '无声注视', body: '囚车里的犯人第一次抬起头。将熄的火光照亮他半张脸；他看向大牛的目光不像惊讶，更像十五年来终于等到一个答案。', tone: 'ambush', beat: 'aftermath' },
            { kicker: '赵震', title: '先把手上的血擦掉', body: '赵震确认花丫没有受伤，才蹲下查看尸体。他没有追问掌法，只把一块干净布递给大牛：“今晚听见那四个字的人，不止我们。”', speaker: '赵震', tone: 'night', beat: 'aftermath' },
            { kicker: '花丫', title: '我知道那是哥哥', body: '花丫抱住大牛仍在发抖的右臂，小声说自己不怕。远处天色已经泛白，牛家必须赶在下一批追兵到来前继续往洛阳走。', speaker: '花丫', tone: 'night', action: '护送家人上路' },
        ], () => {
            if (!this.save.pickups.includes('ambush-black-tassel')) {
                this.save.pickups.push('ambush-black-tassel');
                ensureItem('black-tassel');
                gainExperience(96);
                unlockMilestone('black-tassel-clue');
            }
            unlockMilestone('after-palm-silence');
            this.setPhase('luoyang', '洛阳城门外·清晨');
            this.showStoryMap('luoyang');
        });
    }

    private replayPalmFinisher(): void {
        const panel = document.getElementById('chapter-complete-panel');
        if (panel) panel.hidden = true;
        this.playSequence([
            { kicker: '密林回想', title: '花丫被擒', body: '黑衣高手扣住花丫咽喉。那一声“大牛哥”，再次穿过十五年的空白记忆。', tone: 'ambush', beat: 'threat' },
            { kicker: '生死一瞬', title: '大悲无相', body: '丹田骤然滚烫。踏步、转腰、出掌——让身体替记忆作出回答。', tone: 'ambush', beat: 'qte', action: '出掌　SPACE', qte: true },
            { kicker: '一掌', title: '全场俱寂', body: '掌力贯入后心。黑衣人七窍溢血，临死前只挤出四个字：“少林……大悲掌？”', tone: 'ambush', beat: 'impact' },
            { kicker: '回想结束', title: '掌势仍在', body: '大牛收回手掌。那一招不是偶然，失去的过去仍藏在他的筋骨之中。', tone: 'dream', action: '返回结算' },
        ], () => {
            this.player?.setInputActive(false);
            if (panel) panel.hidden = false;
        });
    }

    private playArrival(): void {
        this.playSequence([
            { kicker: '东都洛阳', title: '城门如山', body: '城门洞吞吐着车马与行旅。二虎仰头看了半晌，花丫紧紧攥着大牛的衣角。', tone: 'city' },
            { kicker: '南市长街', title: '人间烟火', body: '胡商、脚夫、药贩和木材商的吆喝声层层叠叠。对逃荒而来的牛家而言，这里像另一个世界。', tone: 'city' },
            { kicker: '周记木行', title: '故人重逢', body: '牛婉娘从铺中快步迎出。她认出牛伯后愣了片刻，随后红着眼把王婶和孩子们拉进院里。', speaker: '牛婉娘', tone: 'city' },
            { kicker: '新的线索', title: '嵩山采购', body: '表兄周青明日将往嵩山采买寺院修缮用木。大牛第一次听见那个既陌生又熟悉的名字——少林。', speaker: '周青', tone: 'city', action: '探索洛阳南市' },
        ], () => {
            this.setPhase('luoyang-city', '洛阳南市·周记木行');
            this.showStoryMap('luoyang-city');
        });
    }

    private showStoryMap(map: 'camp' | 'escort' | 'forest' | 'luoyang' | 'luoyang-city' | 'wharf' | 'prison'): void {
        const completed = this.save.mapActions.filter((entry) => entry.startsWith(`${map}:`));
        document.dispatchEvent(new CustomEvent('datang:show-story-map', { detail: { map, completed } }));
    }

    private onStoryMapAction(event: CustomEvent): void {
        const detail = event.detail as { map?: string; action?: string };
        if (!detail.map || !detail.action) return;
        if (detail.map === 'camp' && CHORE_IDS.includes(detail.action)) {
            this.startChoreGame(detail.action);
            return;
        }
        if (detail.map === 'forest' && detail.action === 'bell-rope') {
            this.startStealthRouteChoice();
            return;
        }
        if (detail.map === 'forest' && detail.action === 'scout-camp') {
            this.setPhase('patrol', '洛阳道·黑衣暗哨');
            document.dispatchEvent(new CustomEvent('datang:start-patrol-battle'));
            return;
        }
        if (detail.map === 'luoyang-city' && detail.action === 'guest-room') {
            this.startGuestRoomRest(true);
            return;
        }
        if (detail.map === 'luoyang-city' && detail.action === 'gambling-den') {
            this.startGamblingGame();
            return;
        }
        if (detail.map === 'luoyang-city' && detail.action === 'black-market') {
            this.startBlackMarketChoice();
            return;
        }
        if (detail.map === 'prison' && detail.action === 'wall-message') {
            this.revealPrisonMessage();
            return;
        }
        const key = `${detail.map}:${detail.action}`;
        const firstCompletion = !this.save.mapActions.includes(key);
        const startsWharfInvestigation = key === 'luoyang-city:bounty-board';
        if (firstCompletion && !startsWharfInvestigation) this.save.mapActions.push(key);
        if (detail.map === 'wharf' && detail.action === 'return-city') {
            this.saveProgress();
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            this.setPhase('luoyang-city', '洛阳南市·缉盗暂缓');
            this.showStoryMap('luoyang-city');
            return;
        }
        if (firstCompletion && key === 'camp:herb-pouch') {
            addItem('healing-herb');
            addItem('wild-mugwort', 2);
            unlockMilestone('camp-lost-pouch');
            this.toast('支线完成 · 遗落药囊', '获得金疮草 ×1、山艾草 ×2，并领会药作配方。');
        }
        if (firstCompletion && key === 'camp:worn-prayer-bead') {
            ensureItem('worn-prayer-bead');
            gainExperience(10);
            unlockMilestone('hidden-worn-prayer-bead');
            this.toast('细察发现 · 磨损檀珠', '囚车附近留下了一粒带冷香的旧檀木珠，阅历 +10。');
        }
        if (firstCompletion && key === 'escort:zhaozhen') {
            gainBond('zhao-zhen', 1);
            unlockMilestone('met-zhao-zhen');
        }
        if (firstCompletion && key === 'escort:siblings') {
            gainBond('er-hu', 1);
            gainBond('hua-ya', 1);
            unlockMilestone('family-road-promise');
            this.toast('同行小事 · 谁也不落下', '二虎、花丫羁绊提升。');
        }
        if (firstCompletion && key === 'escort:wheel-ruts') {
            ensureItem('wheel-track-rubbing');
            unlockMilestone('escort-strange-ruts');
            this.toast('支线完成 · 尾随车辙', '获得异样车辙拓记。');
        }
        if (firstCompletion && key === 'forest:black-feather') {
            ensureItem('black-feather-token');
            unlockMilestone('forest-black-feather');
            this.toast('隐藏发现 · 墨羽暗记', '黑衣客并非临时聚集的流寇。');
        }
        if (firstCompletion && key === 'forest:grey-cloth-thread') {
            ensureItem('grey-cloth-thread');
            gainExperience(12);
            unlockMilestone('hidden-grey-cloth-thread');
            this.toast('细察发现 · 灰衣线头', '另一个没有穿黑衣的人曾在劫囚现场停留，阅历 +12。');
        }
        if (firstCompletion && key === 'luoyang:refugees') {
            ensureItem('relief-wood-token');
            gainExperience(18);
            unlockMilestone('luoyang-relief-token');
            this.toast('支线完成 · 官仓无粮', '获得赈粮木牌，阅历 +18。');
        }
        if (firstCompletion && key === 'luoyang-city:wine-shop') {
            gainExperience(12);
            unlockMilestone('luoyang-river-warehouse-rumor');
            this.toast('见闻 · 河阴换签', '听到赈粮船在河阴仓更换封签的传闻，阅历 +12。再次互动可买酒。');
        }
        if (firstCompletion && key === 'luoyang-city:escort-bureau') {
            gainExperience(10);
            unlockMilestone('market-missing-escort');
            this.toast('支线开启 · 南市失镖', '威远镖局的救命药没有出城。去赌坊找目击者，并请铁匠检验断铆。');
        }
        if (firstCompletion && key === 'luoyang-city:smithy') {
            ensureItem('broken-wagon-rivet');
            addItem('tempering-iron-sand', 2);
            gainExperience(16);
            unlockMilestone('market-rivet-evidence');
            this.toast('关键物证 · 断裂车铆', '断口沾着槐巷青灰焊砂；获得淬火铁砂 ×2。再次拜访可精炼装备。阅历 +16。');
        }
        if (firstCompletion && key === 'luoyang-city:wan-niang') unlockMilestone('luoyang-wan-niang');
        if (firstCompletion && key === 'luoyang-city:south-market') {
            gainExperience(6);
            unlockMilestone('luoyang-south-market-first-impression');
        }
        if (firstCompletion && key === 'luoyang-city:timber-shop') {
            ensureItem('wooden-staff');
            addItem('hardwood-offcut', 2);
            unlockMilestone('timber-workshop');
            this.toast('周掌柜的照应', '获得榆木短棍、硬木边角料 ×2，并领会木作配方。');
        }
        if (firstCompletion && key === 'luoyang-city:zhou-qing') {
            unlockMilestone('zhou-qing-shaolin-route');
            gainBond('zhou-qing', 1);
        }
        if (firstCompletion && key === 'luoyang-city:clinic') {
            addItem('healing-herb');
            unlockMilestone('luoyang-clinic');
            unlockMilestone('clinic-remedy-requested');
            this.toast('支线开启 · 一包救命药', '获得金疮草 ×1。制作山行止血散后返回济生堂。');
        }
        if (firstCompletion && key === 'luoyang-city:family-courtyard') {
            ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].forEach((id) => gainBond(id, 1));
            unlockMilestone('family-arrived-together');
            this.toast('同行小事 · 一家团圆', '牛家四人羁绊提升。');
        }
        if (firstCompletion && key === 'wharf:zhaozhen') {
            gainBond('zhao-zhen', 1);
            gainExperience(8);
            unlockMilestone('wharf-zhaozhen-plan');
        }
        if (firstCompletion && key === 'wharf:boatman') {
            gainExperience(10);
            unlockMilestone('wharf-boatman-testimony');
            this.toast('码头证言 · 消失的七十石', '老船工确认官船卸粮数目与西仓账目不符，阅历 +10。');
        }
        if (firstCompletion && key === 'wharf:broken-seal') {
            gainExperience(12);
            unlockMilestone('wharf-seal-evidence');
            this.toast('关键物证 · 双层封签', '泽州官仓封签被河阴仓新印覆盖，阅历 +12。');
        }
        if (firstCompletion && key === 'wharf:cargo-tally') {
            gainExperience(14);
            unlockMilestone('wharf-cargo-tally');
            this.toast('隐藏发现 · 子夜牙牌', '发现脚夫换运赈粮的时辰与队号，阅历 +14。');
        }
        if (firstCompletion && key === 'wharf:cart-tracks') {
            gainExperience(12);
            unlockMilestone('wharf-cart-route');
            this.toast('关键物证 · 湿泥车辙', '赈粮车没有进入明仓，而是去了废弃盐栈，阅历 +12。');
        }
        if (firstCompletion && key === 'prison:zhaozhen') {
            gainBond('zhao-zhen', 1);
            gainExperience(8);
            unlockMilestone('prison-zhaozhen-briefing');
        }
        if (firstCompletion && key === 'prison:guard-roster') {
            gainExperience(12);
            unlockMilestone('prison-duty-roster');
            this.toast('隐藏发现 · 换值空档', '有人伪造值夜名簿，为囚犯留下了无人看守的一刻钟。');
        }
        if (firstCompletion && key === 'prison:iron-lock') {
            gainExperience(10);
            unlockMilestone('prison-lock-intact');
            this.toast('关键矛盾 · 铁锁未开', '囚犯不是被人从车门放走的。');
        }
        if (firstCompletion && key === 'prison:cart-floor') {
            gainExperience(12);
            unlockMilestone('prison-hidden-wire');
            this.toast('关键物证 · 暗槽钢丝', '囚犯一直有能力脱缚，却选择等到抵达洛阳。');
        }
        if (firstCompletion && key === 'prison:cold-incense-ash') {
            ensureItem('cold-incense-ash');
            gainExperience(16);
            unlockMilestone('hidden-cold-incense-ash');
            this.toast('伏笔串联 · 三处冷香', '营地檀珠、密林衣线与囚车香灰属于同一人，阅历 +16。');
        }
        if (firstCompletion && key === 'prison:roof-scratch') {
            gainExperience(14);
            unlockMilestone('prison-roof-route');
            this.toast('身法痕迹 · 借梁越墙', '院中没有足印，因为他根本没有落地。');
        }
        if (firstCompletion && startsWharfInvestigation) {
            this.saveProgress();
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            this.setPhase('wharf', '洛水码头·旧栈桥');
            this.showStoryMap('wharf');
            return;
        }
        this.saveProgress();
        this.updateQuestHud();
        if (firstCompletion && key !== 'wharf:warehouse') this.playActionVignette(key);
    }

    private onStoryMapInteraction(event: CustomEvent): void {
        const detail = event.detail as { map?: string; action?: string; firstCompletion?: boolean };
        if (detail.map === 'luoyang-city' && detail.action === 'guest-room' && !detail.firstCompletion) {
            this.startGuestRoomRest(false);
            return;
        }
        if (detail.map === 'camp' && detail.action === 'family-fire' && !detail.firstCompletion && !this.save.choices['camp-family']) {
            this.startFamilyChoice();
            return;
        }
        if (detail.map === 'camp' && detail.action === 'family-fire' && !detail.firstCompletion && this.save.choices['camp-family']) {
            this.playSequence([
                { kicker: '牛家篝火 · 再歇片刻', title: '火还没有熄', body: '王婶把水囊递给大牛，牛伯往火里添了两截枯枝。赶路的酸痛在火光与家人的低语里慢慢散去。', speaker: '王婶', tone: 'night', action: '起身归队' },
            ], () => {
                this.restoreAtRest();
                this.player?.setInputActive(true);
                this.toast('篝火休整', '体力与真气已经完全恢复，当前状态已保存。');
            });
            return;
        }
        if (detail.map === 'luoyang-city' && detail.action === 'clinic' && !detail.firstCompletion) {
            const profile = loadRpgProfile();
            if (profile.milestones.includes('clinic-remedy-requested') && !profile.milestones.includes('clinic-remedy-resolved') && (profile.inventory['field-salve'] ?? 0) > 0) {
                const cinematicOpen = this.cinematic && !this.cinematic.hidden;
                const choiceOpen = !document.getElementById('story-choice-panel')?.hidden;
                if (!cinematicOpen && !choiceOpen) this.startClinicRemedyChoice();
            }
            return;
        }
        if (detail.map === 'luoyang-city' && detail.action === 'wine-shop' && !detail.firstCompletion) {
            if (this.save.choices['luoyang-relief'] && !this.save.mapActions.includes('side:relief-followup')) {
                const cinematicOpen = this.cinematic && !this.cinematic.hidden;
                const choiceOpen = !document.getElementById('story-choice-panel')?.hidden;
                if (!cinematicOpen && !choiceOpen) this.playReliefFollowUp();
            }
            return;
        }
        if (!detail.firstCompletion && detail.map && detail.action && this.playReturnVisitDialogue(detail.map, detail.action)) return;
        if (detail.map !== 'luoyang-city' || detail.action !== 'south-market' || detail.firstCompletion) return;
        const cinematicOpen = this.cinematic && !this.cinematic.hidden;
        const choiceOpen = !document.getElementById('story-choice-panel')?.hidden;
        if (cinematicOpen || choiceOpen) return;
        this.playMarketEvent();
    }

    private playReturnVisitDialogue(map: string, action: string): boolean {
        const locationKey = `${map}:${action}`;
        const definitions: Record<string, { actionKey: string; milestone: string; title: string; steps: () => StoryStep[]; reward: () => void; toast: string }> = {
            'escort:prisoner': {
                actionKey: 'conversation:prisoner-hands', milestone: 'prisoner-hand-memory', title: '这双手以前握过什么',
                steps: () => this.save.mapActions.includes('escort:wheel-ruts') ? [
                    { kicker: '囚车旁 · 再访', title: '车辙不是冲着囚车来的', body: '大牛提起岔路旁始终尾随的窄轮印。囚犯看了一眼他的炭拓：“车里坐的是望风人。他们想看的不是我在哪，是你什么时候出手。”', speaker: '无名囚犯', tone: 'road' },
                    { kicker: '无名囚犯', title: '这双手以前握过什么', body: '他的目光落在大牛掌心厚茧上：“种地留下的茧盖不住旧茧。你忘了招式，手却没有忘。”赵震脚步靠近，他便重新闭上眼。', speaker: '无名囚犯', tone: 'road', action: '记住这句话' },
                ] : [
                    { kicker: '囚车旁 · 再访', title: '这双手以前握过什么', body: '囚犯盯着大牛掌心：“种地留下的茧盖不住旧茧。你忘了招式，手却没有忘。”赵震脚步靠近，他便重新闭上眼。', speaker: '无名囚犯', tone: 'road', action: '离开囚车' },
                ],
                reward: () => gainExperience(10), toast: '阅历 +10；无名囚犯似乎知道大牛失忆前的武学。',
            },
            'luoyang-city:zhou-qing': {
                actionKey: 'conversation:zhou-palm', milestone: 'zhou-palm-observation', title: '木纹与掌纹',
                steps: () => loadRpgProfile().milestones.includes('forest-patrol-defeated') ? [
                    { kicker: '周记木行 · 再访', title: '三道斜纹', body: '周青把黑竹传讯哨、墨羽和乌纹刀穗并排放在木案上：“斜纹相同，做工却分粗细。林中那些人有斥候、有暗哨、有能认出少林武学的首领，不是临时凑来的流寇。”', speaker: '周青', tone: 'city' },
                    { kicker: '周青', title: '木纹与掌纹', body: '他又让大牛把手按在榆木板上：“掌根旧茧比指节厚。你以前练的不是兵器，是一门靠整条腰背发力的掌法。”', speaker: '周青', tone: 'city', action: '收回手掌' },
                ] : [
                    { kicker: '周记木行 · 再访', title: '木纹与掌纹', body: '周青让大牛把手按在榆木板上：“掌根旧茧比指节厚。你以前练的不是兵器，是一门靠整条腰背发力的掌法。”', speaker: '周青', tone: 'city', action: '听他讲完' },
                ],
                reward: () => { gainBond('zhou-qing', 2); gainExperience(12); }, toast: '周青羁绊 +2；阅历 +12。',
            },
            'luoyang-city:wan-niang': {
                actionKey: 'conversation:wan-settlement', milestone: 'wan-niang-family-roof', title: '这不是白住的地方',
                steps: () => [
                    { kicker: '周记木行 · 再访', title: '工账不是人情账', body: '婉娘把一册新工账摊在柜上：牛伯帮着验木，王婶替脚夫缝补麻袋，大牛按日搬料，都照南市行情记工钱。她用指节敲了敲账页：“住处是亲戚情分，工钱是你们自己挣的，别混在一起。”', speaker: '牛婉娘', tone: 'city' },
                    { kicker: '牛婉娘', title: '这不是白住的地方', body: this.save.choices['camp-family'] === 'children' ? '她把花丫藏回来的半块硬饼换成一小包新烙胡饼：“一路护着弟妹，不等于往后还得一个人硬撑。到了这里，谁有力气谁就搭一把手。”' : '她看见王婶又想把粥留给孩子，索性把五只碗都添满：“既然进了我家门，就按你们营地那晚说的——谁也不许再省自己。”', speaker: '牛婉娘', tone: 'rest', action: '记下今日的工' },
                ],
                reward: () => { ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].forEach((id) => gainBond(id, 1)); gainExperience(8); }, toast: '牛家四人羁绊 +1；阅历 +8。',
            },
            'luoyang-city:timber-shop': {
                actionKey: 'conversation:timber-origin', milestone: 'timber-origin-mark', title: '木头也有籍贯',
                steps: () => (loadRpgProfile().inventory['warehouse-notice-draft'] ?? 0) > 0 ? [
                    { kicker: '周记木行 · 旧料场', title: '被刮过的端面', body: '周掌柜让大牛摸一根旧梁端面。刀痕看似在修平裂口，实则刚好刮掉了产地烙记：“官寺修缮的木料都有山场、木行和交割号。号没了，来路就能换。”', tone: 'city' },
                    { kicker: '河阴仓榜底稿', title: '木头也有籍贯', body: '大牛把仓榜底稿压在烙记拓片旁。两种货物用的字号格式完全相同，连被重描的位置都落在转运号末两位。赈粮不是半路被抢，而是在账面上先被换了身份。', tone: 'city', action: '收好产记拓片' },
                ] : [
                    { kicker: '周记木行 · 旧料场', title: '被刮过的端面', body: '周掌柜让大牛摸一根旧梁端面。刀痕看似在修平裂口，实则刚好刮掉了产地烙记：“官寺修缮的木料都有山场、木行和交割号。号没了，来路就能换。”', tone: 'city' },
                    { kicker: '周掌柜', title: '木头也有籍贯', body: '“人会改口，货不会自己改来路。查不清是谁搬的，就先查它本来该在哪。”大牛用薄纸拓下半枚旧烙记，想起赵震一路查看车辙时也是同样耐心。', tone: 'city', action: '收好产记拓片' },
                ],
                reward: () => { ensureItem('timber-origin-rubbing'); gainExperience(10); }, toast: '获得木料产记拓片；阅历 +10。',
            },
            'luoyang-city:family-courtyard': {
                actionKey: 'conversation:family-first-night', milestone: 'family-first-night-talk', title: '今晚门不会被风吹开',
                steps: () => this.save.choices['camp-family'] === 'children' ? [
                    { kicker: '木行后院 · 再访', title: '藏回来的半块饼', body: '花丫从包袱底摸出营地那晚藏下的半块硬饼，认真塞回大牛手里：“到了洛阳就该还给哥哥。这里已经有粥了。”', speaker: '花丫', tone: 'city' },
                    { kicker: '牛家', title: '今晚门不会被风吹开', body: '王婶把木门闩紧。二虎已经在新铺的草席上睡熟，牛伯靠着门框低声说：“这一路，你把弟妹护到了。”', speaker: '牛伯', tone: 'rest', action: '收好半块饼' },
                ] : [
                    { kicker: '木行后院 · 再访', title: '谁也没有少吃一口', body: '王婶端来五碗一样满的粥。牛伯看着大牛笑了一下：“营地那晚你说得对。到了洛阳，也不能总靠一个人饿着撑住全家。”', speaker: '牛伯', tone: 'city' },
                    { kicker: '牛家', title: '今晚门不会被风吹开', body: '木门落闩，二虎和花丫在草席上争谁睡靠墙。逃荒以来第一次，天亮并不意味着必须马上离开。', speaker: '王婶', tone: 'rest', action: '陪家人坐一会儿' },
                ],
                reward: () => { ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].forEach((id) => gainBond(id, 1)); gainExperience(10); }, toast: '牛家四人羁绊 +1；阅历 +10。',
            },
            'wharf:zhaozhen': {
                actionKey: 'conversation:zhao-casecraft', milestone: 'zhao-casecraft-talk', title: '先问不会说谎的东西',
                steps: () => [
                    { kicker: '洛水旧栈桥 · 再访', title: '先问不会说谎的东西', body: '赵震用刀鞘点了点湿泥：“人会串供，账会重抄。封签怎么叠、车轮压多深、船卸货后吃水多浅，这些东西不知道该替谁说谎。”', speaker: '赵震', tone: 'wharf' },
                    { kicker: '赵震', title: this.save.choices['luoyang-relief'] === 'official' ? '证物要让三处都看见' : '暗查也要留下回头路', body: this.save.choices['luoyang-relief'] === 'official' ? '“你把木牌交给我，接下来每一件物证都留三份拓记。官场里有人能压住一张纸，却很难同时压住三处对不上的文号。”' : '“你留下木牌继续查没有错。但每走一步都要留拓记，别让唯一的证物跟你一起消失。”', speaker: '赵震', tone: 'wharf', action: '继续勘查' },
                ],
                reward: () => { gainBond('zhao-zhen', 1); gainExperience(12); }, toast: '赵震羁绊 +1；阅历 +12。',
            },
            'prison:zhaozhen': {
                actionKey: 'conversation:zhao-empty-cart', milestone: 'zhao-empty-cart-talk', title: '别先相信最像答案的答案',
                steps: () => [
                    { kicker: '河南府狱 · 再访', title: '别先相信最像答案的答案', body: '赵震望着完好的铁锁：“锁没开，不等于人凭空消失；囚犯逃了，也不等于值夜狱卒就是同党。先把每一件不可能拆开，再看谁最希望我们急着定案。”', speaker: '赵震', tone: 'prison' },
                    { kicker: '赵震', title: '他是在等你', body: this.save.mapActions.includes('prison:cart-floor') ? '“车底钢丝证明他一路都能脱缚，却偏偏等到洛阳才走。劫囚的人想救他，他却只想确认你还会不会那一掌。”' : '“从泽州到洛阳，他有太多机会逃。他没有走，说明囚车里也有他想等的东西。”', speaker: '赵震', tone: 'danger', action: '重新检查囚车' },
                ],
                reward: () => { gainBond('zhao-zhen', 1); gainExperience(14); }, toast: '赵震羁绊 +1；阅历 +14。',
            },
        };
        const definition = definitions[locationKey];
        if (!definition) return false;
        const firstConversation = !this.save.mapActions.includes(definition.actionKey);
        if (!firstConversation) {
            // The timber yard becomes a normal shop after its one-off clue
            // conversation. Returning false lets ShopController own later
            // visits instead of opening an ambient cinematic underneath it.
            if (locationKey === 'luoyang-city:timber-shop') return false;
            const ambient: Record<string, StoryStep> = {
                'escort:prisoner': { kicker: '囚车旁', title: '他不再开口', body: '无名囚犯靠回木栏，仿佛刚才那几句话从未说过。只有他的目光仍偶尔落在大牛右掌上。', speaker: '无名囚犯', tone: 'road', action: '离开' },
                'luoyang-city:wan-niang': { kicker: '周记木行', title: '灶上一直留着热水', body: '婉娘一边拨算盘一边说：“做完手里的活就回后院，别让王婶又站在门口等人。”', speaker: '牛婉娘', tone: 'city', action: '回后院看看' },
                'luoyang-city:zhou-qing': { kicker: '周记木行', title: '明早走嵩山木路', body: '周青正在核对木料清单：“睡足些。出了洛阳，往嵩山的路比太行官道更陡。”', speaker: '周青', tone: 'city', action: '准备行装' },
                'luoyang-city:family-courtyard': { kicker: '木行后院', title: '一家人的声音', body: '王婶在补衣，牛伯帮周掌柜整理木料，二虎和花丫为了靠墙的位置又吵了起来。大牛站在门外听了一会儿。', tone: 'rest', action: '回到南市' },
                'wharf:zhaozhen': { kicker: '洛水旧栈桥', title: '先查完眼前的痕迹', body: '赵震已经蹲回泥地边，用刀尖沿车辙一点点划出货车转向的位置。', speaker: '赵震', tone: 'wharf', action: '继续调查' },
                'prison:zhaozhen': { kicker: '河南府狱', title: '答案还在车上', body: '赵震没有催促，只把灯笼往囚车方向抬高了一些。', speaker: '赵震', tone: 'prison', action: '继续调查' },
            };
            const step = ambient[locationKey];
            if (step) this.playSequence([step], () => this.player?.setInputActive(true));
            return true;
        }
        this.playSequence(definition.steps(), () => {
            if (!this.save.mapActions.includes(definition.actionKey)) this.save.mapActions.push(definition.actionKey);
            unlockMilestone(definition.milestone);
            definition.reward();
            this.saveProgress();
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(`同行对话 · ${definition.title}`, definition.toast);
        });
        return true;
    }

    private playMarketEvent(): void {
        const activeToast = document.getElementById('chapter-toast');
        if (activeToast) activeToast.hidden = true;
        const events = [
            { id: 'porter', kicker: '南市日常 · 木行脚夫', title: '替人搭一把肩', body: '一车湿木在石板坡上打滑。大牛顶住车辕，和三个脚夫一起把木车推上坡顶。脚夫塞来四枚铜钱，又指了条避开巡街车马的近路。', reward: '阅历 +5 · 铜钱 +4', experience: 5, money: 4, item: '' },
            { id: 'lost-child', kicker: '南市日常 · 走失孩童', title: '记住家人的声音', body: '一个泽州口音的孩子在人群里哭喊。大牛把他扛到肩上，循着同样的乡音找到母亲。那女人没有钱，只把一枚缝着平安结的旧布扣塞给他。', reward: '阅历 +6 · 平安结旧布扣', experience: 6, money: 0, item: 'market-cloth-button' },
            { id: 'warehouse-notice', kicker: '南市日常 · 仓榜抄手', title: '被改过的漕仓告示', body: '官榜上的河阴仓号被墨重新描过。大牛替眼花的抄手搬完纸卷，换来一张废弃底稿：旧仓号与赈粮木牌上的刻痕完全一致。', reward: '阅历 +7 · 铜钱 +6 · 河阴仓榜底稿', experience: 7, money: 6, item: 'warehouse-notice-draft' },
        ];
        const next = events.find((entry) => !this.save.mapActions.includes(`market-event:${entry.id}`));
        if (!next) {
            const ambient = [
                '胡商牵着骆驼穿过牌楼，铜铃声被酒肆的叫卖淹没。',
                '木行脚夫已经换过一班，河阴仓的漕船却仍没有靠岸。',
                '暮鼓将近，南市铺面陆续点灯，暗巷里的黑市才刚刚醒来。',
            ];
            const copy = ambient[this.marketAmbientIndex % ambient.length];
            this.marketAmbientIndex += 1;
            this.playSequence([{ kicker: '南市日常 · 再访', title: '人潮没有停下', body: copy, tone: 'city', action: '继续逛市' }], () => this.player?.setInputActive(true));
            return;
        }
        this.save.mapActions.push(`market-event:${next.id}`);
        gainExperience(next.experience);
        if (next.money) gainMoney(next.money);
        if (next.item) ensureItem(next.item);
        if (events.every((entry) => this.save.mapActions.includes(`market-event:${entry.id}`))) unlockMilestone('luoyang-market-life');
        this.saveProgress();
        this.playSequence([{ kicker: next.kicker, title: next.title, body: next.body, tone: 'city', action: '收下见闻' }], () => {
            this.player?.setInputActive(true);
            this.toast('南市见闻', next.reward);
            this.updateQuestHud();
        });
    }

    private playReliefFollowUp(): void {
        if (this.save.mapActions.includes('side:relief-followup')) return;
        const official = this.save.choices['luoyang-relief'] === 'official';
        if (!official && this.save.choices['luoyang-relief'] !== 'investigate') return;
        const steps: StoryStep[] = official ? [
            { kicker: '胡姬酒肆 · 后院', title: '木牌没有沉下去', body: '赵震把三张盖着不同印记的收文凭据铺在矮桌上。泽州木牌已经录入河南府、洛阳县与赈济署三处官档，任何一处删改都会留下对不上的文号。', speaker: '赵震', tone: 'city' },
            { kicker: '城外流民', title: '今夜有粥，也有名字', body: '交出木牌的妇人和孩子被安排进天津桥下的赈济棚。胡姬端来一碗热粥：“官文能不能扳倒大人物我不知道，至少这回，他们先把人的名字写进去了。”', tone: 'drought', action: '收下呈文凭据' },
        ] : [
            { kicker: '胡姬酒肆 · 漕工暗桌', title: '同一个仓号', body: '大牛把赈粮木牌压在桌边。老漕工只看了一眼背面的焦印，便从袖中抽出一张转运抄号：两件东西都写着河阴西仓丁字栈，却差了整整七十石粮。', tone: 'city', beat: 'threat' },
            { kicker: '酒胡姬', title: '纸可以烧，号记烧不掉', body: '“漕船、脚夫、仓门，各记一遍数。三处若对不上，就说明有人在中途换了货。”胡姬替大牛抄下船号，让原纸重新回到漕工袖中。', speaker: '酒胡姬', tone: 'city', action: '收下转运抄号' },
        ];
        this.playSequence(steps, () => {
            if (!this.save.mapActions.includes('side:relief-followup')) this.save.mapActions.push('side:relief-followup');
            if (official) {
                ensureItem('relief-filing-receipt');
                unlockMilestone('relief-followup-official');
                gainBond('zhao-zhen', 2);
                gainExperience(20);
            } else {
                ensureItem('heyin-transfer-copy');
                unlockMilestone('relief-followup-investigate');
                gainExperience(28);
            }
            this.saveProgress();
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(official ? '支线完成 · 木牌入档' : '支线完成 · 木牌追粮', official ? '获得三司呈文凭据；赵震羁绊 +2；阅历 +20。' : '获得河阴转运抄号；阅历 +28。');
        });
    }

    private startGamblingGame(): void {
        if (this.save.mapActions.includes('luoyang-city:gambling-den')) return;
        const panel = document.getElementById('market-gambling-panel');
        if (!panel) return;
        this.gamblingRound = 0;
        this.gamblingWins = 0;
        panel.hidden = false;
        this.player?.setInputActive(false);
        this.renderGamblingGame('庄家扣住骰盅：“三局两胜。赢了，我让昨夜看车的人开口。”');
    }

    private playGamblingRound(bet: string): void {
        if (this.gamblingRound >= 3 || (bet !== 'odd' && bet !== 'even')) return;
        const first = Math.floor(Math.random() * 6) + 1;
        const second = Math.floor(Math.random() * 6) + 1;
        const sum = first + second;
        const result = sum % 2 === 0 ? 'even' : 'odd';
        const won = bet === result;
        this.gamblingRound += 1;
        if (won) this.gamblingWins += 1;
        this.renderGamblingGame(`${first}、${second}，合计 ${sum} 点——${result === 'odd' ? '单' : '双'}。${won ? '这一局你赢。' : '庄家收走筹码。'}`, first, second);
    }

    private renderGamblingGame(message: string, first = 0, second = 0): void {
        const round = document.getElementById('market-gambling-round');
        const score = document.getElementById('market-gambling-score');
        const feedback = document.getElementById('market-gambling-feedback');
        const dice = document.getElementById('market-gambling-dice');
        const action = document.getElementById('market-gambling-action') as HTMLButtonElement | null;
        if (round) round.textContent = `第 ${Math.min(this.gamblingRound + 1, 3)} 局 / 共 3 局`;
        if (score) score.textContent = `胜 ${this.gamblingWins}　负 ${this.gamblingRound - this.gamblingWins}`;
        if (feedback) feedback.textContent = message;
        if (dice) dice.innerHTML = `<i>${first || '？'}</i><i>${second || '？'}</i>`;
        document.querySelectorAll<HTMLButtonElement>('[data-market-bet]').forEach((button) => { button.hidden = this.gamblingRound >= 3; });
        if (action) {
            action.hidden = this.gamblingRound < 3;
            action.textContent = this.gamblingWins >= 2 ? '请目击者开口' : '重新来过';
            action.dataset.marketAction = this.gamblingWins >= 2 ? 'claim' : 'retry';
        }
    }

    private handleGamblingAction(): void {
        const action = (document.getElementById('market-gambling-action') as HTMLElement | null)?.dataset.marketAction;
        if (action === 'retry') {
            this.gamblingRound = 0;
            this.gamblingWins = 0;
            this.renderGamblingGame('庄家重新摇动骰盅。看清桌面，再押单双。');
            return;
        }
        if (action !== 'claim' || this.gamblingWins < 2) return;
        const panel = document.getElementById('market-gambling-panel');
        if (panel) panel.hidden = true;
        const key = 'luoyang-city:gambling-den';
        if (!this.save.mapActions.includes(key)) this.save.mapActions.push(key);
        ensureItem('gambling-witness-note');
        gainExperience(22);
        gainMoney(10);
        unlockMilestone('market-gambling-witness');
        this.saveProgress();
        document.dispatchEvent(new CustomEvent('datang:story-map-mark-complete', { detail: { map: 'luoyang-city', action: 'gambling-den', message: '目击者确认药车在暮鼓后转进槐巷。再查明断铆来源，就能找到黑市。' } }));
        this.playSequence([
            { kicker: '永乐赌坊 · 三局两胜', title: '赌桌下的车路', body: '杂役收起赢来的铜钱，在桌下摊开一张皱纸：“我没见药车出城。暮鼓后，有人换了车夫，沿后巷去了槐树胡同。”', speaker: '赌坊杂役', tone: 'city' },
            { kicker: '关键证言', title: '槐巷就在南市', body: '纸上画的车路绕开城门与巡铺。失踪的药没有走远，而是在洛阳最热闹的街市里被藏了起来。', tone: 'danger', action: '收下赌坊证言' },
        ], () => {
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast('赌局胜出 · 目击证言', '获得赌坊证言、铜钱 +10、阅历 +22。');
        });
    }

    private startBlackMarketChoice(): void {
        if (this.save.mapActions.includes('luoyang-city:black-market')) return;
        this.activeStoryChoice = 'market';
        this.configureStoryChoice(
            '槐巷黑市 · 失踪药箱',
            '追回药以后怎么办？',
            '药箱和销赃账册都在眼前。赵震可以借此拘捕黑市掮客；城外灾民棚也正等着这批退热药。',
            [
                { id: 'market-report', title: '封存证物，交给赵震', copy: '保全账册与药箱火漆，依法追查销赃链；提高赵震羁绊并获得镖局酬金。', meta: '缉查路线 · 铜钱与羁绊' },
                { id: 'market-rescue', title: '先把药送去灾民棚', copy: '带走急需药材，只拓下账目交差；获得更多阅历与两包止血散。', meta: '救急路线 · 药品与阅历' },
            ],
            '两条路线都会完成“南市失镖”，但回报与江湖评价不同',
        );
    }

    private resolveBlackMarketChoice(choice: string): void {
        if (this.save.mapActions.includes('luoyang-city:black-market')) return;
        const report = choice === 'market-report';
        if (!report && choice !== 'market-rescue') return;
        this.save.choices['market-missing-escort'] = report ? 'report' : 'rescue';
        const choiceAction = report ? 'choice:market-report' : 'choice:market-rescue';
        if (!this.save.mapActions.includes(choiceAction)) this.save.mapActions.push(choiceAction);
        if (!this.save.mapActions.includes('luoyang-city:black-market')) this.save.mapActions.push('luoyang-city:black-market');
        if (!this.save.mapActions.includes('side:missing-escort')) this.save.mapActions.push('side:missing-escort');
        ensureItem('medicine-crate-seal');
        unlockExclusiveMilestone(report ? 'choice-market-report' : 'choice-market-rescue', ['choice-market-report', 'choice-market-rescue']);
        unlockMilestone('market-missing-escort-resolved');
        if (report) {
            gainMoney(36);
            gainExperience(30);
            gainBond('zhao-zhen', 2);
        } else {
            addItem('field-salve', 2);
            gainExperience(42);
            gainBond('zhou-qing', 1);
        }
        this.saveProgress();
        const panel = document.getElementById('story-choice-panel');
        if (panel) panel.hidden = true;
        this.activeStoryChoice = null;
        document.dispatchEvent(new CustomEvent('datang:story-map-mark-complete', { detail: { map: 'luoyang-city', action: 'black-market', message: report ? '黑市掮客与账册已交赵震封存，失镖案正式立案。' : '失踪药材已送往灾民棚，销赃账目拓本交给赵震。' } }));
        const followUp: StoryStep[] = report ? [
            { kicker: '你的选择 · 缉查', title: '让整条链上的人留下名字', body: '赵震封住前后巷口，把药箱、账册与掮客一并带走：“救回一箱药能解今日之急，扯出后面的人，才能少丢下一箱。”', speaker: '赵震', tone: 'city' },
            { kicker: '威远镖局', title: '失镖有了交代', body: '镖头按约付清三十六枚铜钱。药箱火漆被大牛留下，成为洛阳黑市插手灾货的第一件实证。', tone: 'city', action: '完成南市失镖' },
        ] : [
            { kicker: '你的选择 · 救急', title: '药先过天津桥', body: '大牛与周青把药箱装上木行板车，连夜送往城外。账册逐页拓下，原件则压在药箱底，让每一包药都有来路可查。', speaker: '周青', tone: 'city' },
            { kicker: '灾民棚', title: '今夜少烧死两个人', body: '医者留下两包止血散给大牛：“你没有放过坏人，只是让药先赶上了病。”远处，第一锅退热汤已经煎开。', speaker: '医者', tone: 'drought', action: '完成南市失镖' },
        ];
        this.playSequence(followUp, () => {
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(report ? '支线完成 · 封存追查' : '支线完成 · 药先救人', report ? '铜钱 +36、阅历 +30、赵震羁绊 +2。' : '山行止血散 ×2、阅历 +42、周青羁绊 +1。');
        });
    }

    private startGuestRoomRest(firstCompletion: boolean): void {
        const profile = loadRpgProfile();
        const alreadyRested = profile.hp >= profile.maxHp && profile.qi >= profile.maxQi;
        const steps: StoryStep[] = firstCompletion ? [
            { kicker: '周记木行 · 客房', title: '终于有一张床', body: '花丫沾枕便睡着了。二虎还想逞强说自己不累，话没说完，已经抱着包袱打起轻鼾。窗外的南市仍有车轮声，屋里却第一次真正安静下来。', tone: 'rest' },
            { kicker: '牛大牛', title: '明日去嵩山', body: '大牛把乌纹刀穗与赈粮残账并排放在窗边。一个指向劫囚黑手，一个指向官仓内应，而梦中那句“大悲无相”仍在耳边回响。明日，他要随周青亲自去少林问个明白。', tone: 'rest', action: '合眼休息' },
        ] : [
            { kicker: '周家客房 · 休整', title: alreadyRested ? '夜色正静' : '卸下刀伤与疲惫', body: alreadyRested ? '大牛在窗边调匀呼吸，把明日要带的路引与干粮重新检查一遍。' : '王婶重新包扎伤口，婉娘端来热粥。大牛睡过一觉，丹田躁动的热流也渐渐平复。', tone: 'rest', action: '休息完毕' },
        ];
        this.playSequence(steps, () => {
            this.restoreAtRest();
            if (firstCompletion) {
                const key = 'luoyang-city:guest-room';
                if (!this.save.mapActions.includes(key)) this.save.mapActions.push(key);
                unlockMilestone('rested-at-zhou-house');
                this.save.checkpoint = '洛阳南市·周家客房';
                this.saveProgress();
                document.dispatchEvent(new CustomEvent('datang:story-map-mark-complete', { detail: { map: 'luoyang-city', action: 'guest-room', message: '一家人在周家客房安顿下来。体力与真气已完全恢复。' } }));
            } else {
                this.saveProgress();
                this.player?.setInputActive(true);
                this.toast('客房休整', '体力与真气已经完全恢复，当前状态已保存。');
            }
            this.updateQuestHud();
        });
    }

    private restoreAtRest(): void {
        const profile = loadRpgProfile();
        profile.hp = profile.maxHp;
        profile.qi = profile.maxQi;
        saveRpgProfile(profile);
    }

    private revealPrisonMessage(): void {
        const key = 'prison:wall-message';
        if (this.save.mapActions.includes(key)) return;
        this.playSequence([
            { kicker: '河南府狱 · 空囚车', title: '灯影下的四个字', body: '大牛把灯笼压低。原本像木纹的刮痕在斜光里连成四个字：嵩山等你。每一笔都只用指尖刻成，深浅却分毫不差。', tone: 'prison' },
            { kicker: '赵震', title: '他从一开始就认得你', body: '“劫囚的人想带他走，他却借那场乱局看你出掌。到了洛阳才自行脱身，又把去处留给你——这个人不是在逃命，是在等你追上去。”', speaker: '赵震', tone: 'prison', action: '拓下留字' },
        ], () => {
            this.save.mapActions.push(key);
            ensureItem('prisoner-message-rubbing');
            gainExperience(20);
            unlockMilestone('prisoner-escaped');
            this.saveProgress();
            document.dispatchEvent(new CustomEvent('datang:story-map-mark-complete', { detail: { map: 'prison', action: 'wall-message', message: '囚车留字已经拓下。所有线索都指向嵩山。' } }));
            this.toast('疑案更新 · 空囚车', '获得囚车留字拓片，阅历 +20。线索推演新增结论。');
        });
    }

    private playActionVignette(key: string): void {
        const scenes: Record<string, StoryStep[]> = {
            'luoyang-city:south-market': [
                { kicker: '东都南市', title: '一条街，两种人', body: '胡商驼队披着彩毡从牌楼下经过，铜铃声里却挤着刚从泽州逃来的流民。酒楼正往外倒剩汤，街角的孩子仍在舔空碗。', tone: 'city' },
                { kicker: '花丫', title: '洛阳也有人饿肚子', body: '花丫原以为进了高城便不会再挨饿。大牛牵住她的手，第一次明白：城门把繁华围在里面，却没有把饥荒挡在外面。', speaker: '花丫', tone: 'drought', action: '走进南市' },
            ],
            'camp:family-fire': [
                { kicker: '夜宿山道', title: '最后几块杂粮饼', body: '王婶把杂粮饼掰成六份，自己那份却薄得透光。牛伯低头拨火，二虎和花丫谁也没有先伸手。', speaker: '王婶', tone: 'night' },
                { kicker: '牛家篝火', title: '一家人的吃法', body: '大牛忽然明白，真正难分的不是几块饼，而是谁来承认大家已经没有退路。', tone: 'drought', action: '坐到火边' },
            ],
            'camp:worn-prayer-bead': [
                { kicker: '细察 · 营地', title: '泥尘里的一粒旧珠', body: '火光扫过囚车旁的泥地，一点暗褐色微光从车辙里闪过。大牛拨开浮土，捡起一粒磨得发亮的檀木珠。', tone: 'night' },
                { kicker: '无名囚犯', title: '他刚才还在这里', body: '木珠带着极淡的冷香。大牛抬头时，囚车里的男人已经背过身去，腕上的铁链却少见地没有发出一点声响。', speaker: '无名囚犯', tone: 'dream', action: '收好檀珠' },
            ],
            'escort:prisoner': [
                { kicker: '押送囚车', title: '无声的目光', body: '囚车里的男人戴着重镣，却坐得笔直。大牛送水时，他的目光一直停在大牛的右掌上。', tone: 'road' },
                { kicker: '囚车', title: '似曾相识', body: '“你这双手……不该只会挑水。”男人第一次开口，赵震走近时，他又闭上了眼。', speaker: '无名囚犯', tone: 'night', action: '记住这句话' },
            ],
            'escort:wheel-ruts': [
                { kicker: '官道岔口', title: '窄轮印', body: '车辙比官府囚车窄了两指，深浅却始终一致。有辆轻车不远不近地跟了整整一日。', tone: 'road' },
                { kicker: '赵震', title: '行踪已泄', body: '“不是路上偶遇。对方知道我们何时出发，也知道我们要走哪条路。”', speaker: '赵震', tone: 'danger', action: '收好拓记' },
            ],
            'escort:siblings': [
                { kicker: '洛阳道', title: '谁也不落下', body: '花丫的草鞋磨破了底。二虎蹲下来让她趴到背上，嘴里还逞强：“我只是嫌你走得太慢。”', speaker: '二虎', tone: 'road' },
                { kicker: '兄妹约定', title: '到了洛阳以后', body: '花丫趴在二虎背上，小声说到了洛阳要先给哥哥买一双鞋。大牛走在旁边，答应他们一家人谁也不会落下。', speaker: '花丫', tone: 'road', action: '一起赶路' },
            ],
            'forest:catcher': [
                { kicker: '密林深处', title: '倒下的捕快', body: '年轻捕快肩头中刀，手里还死死攀着一截黑布。他说对方根本不在意金银，只问囚车密钥在谁身上。', tone: 'danger' },
                { kicker: '伤者警告', title: '不是普通山匪', body: '“他们的刀法齐整得像军阵。小心树上的响绳……别让他们知道你到了。”', speaker: '受伤捕快', tone: 'night', action: '继续潜行' },
            ],
            'forest:black-feather': [
                { kicker: '枝头暗记', title: '黑羽红线', body: '羽根缠着细如发丝的红线，每隔三十步就有一枚。这不是信物，而是在夜色中引路的标记。', tone: 'night' },
                { kicker: '江湖线索', title: '墨羽暗记', body: '大牛说不出为什么，却本能地避开了红线指向的所有暗哨位置。', tone: 'dream', action: '收起黑羽' },
            ],
            'forest:grey-cloth-thread': [
                { kicker: '细察 · 密林', title: '黑衣之外的颜色', body: '荆棘被人从内侧压弯，尖刺上只挂着一缕灰线。劫囚者人人黑衣，这块布不属于他们。', tone: 'night' },
                { kicker: '冷香再现', title: '有人旁观了整场伏击', body: '线头上的香气与营地檀珠一模一样。那人越过响绳、暗哨和黑羽，却没有留下脚印，也没有出手救任何一方。', tone: 'dream', action: '收起线头' },
            ],
            'luoyang:traveler': [
                { kicker: '洛阳城外', title: '天下的车马', body: '络绎不绝的商队驶入城门，车上有盐、铁、丝帛和新木，唯独看不见运往泽州的赈粮。', tone: 'city' },
                { kicker: '过路行商', title: '河阴仓', body: '“粮船都经河阴转运。账上有粮，船上有没有，那就只有管仓的人知道了。”', speaker: '行商', tone: 'city', action: '记下河阴仓' },
            ],
            'luoyang:refugees': [
                { kicker: '城根流民', title: '没有粮的官仓', body: '老人拿出赈粮木牌。牌上有泽州官仓的火印，发粮日期却比牛家离村还早了半月。', tone: 'drought' },
                { kicker: '灾民证言', title: '粮只在账上', body: '“官上说已经发过。可我们全村，连一粒米都没见着。”', speaker: '泽州老人', tone: 'drought', action: '接过木牌' },
            ],
            'luoyang-city:wan-niang': [
                { kicker: '周记木行', title: '婉娘相认', body: '牛婉娘一眼认出牛伯年轻时常系的旧腰带。她骂他为什么不早来，话说到一半却先红了眼。', tone: 'city' },
                { kicker: '牛婉娘', title: '先把门关上', body: '“到了我这里，就不会再让孩子们挨饿。周家地方不大，但总有你们一口热饭。”', speaker: '牛婉娘', tone: 'city', action: '进门说话' },
            ],
            'luoyang-city:wine-shop': [
                { kicker: '胡姬酒肆', title: '酒后失言', body: '两名船工争论河阴仓的封签。其中一人说，每月都有几条漕船入仓时满载，出仓后吃水却浅了许多。', tone: 'city' },
                { kicker: '漕运传闻', title: '河阴换签', body: '大牛花了两枚铜钱添酒，才听清那个被压低的名字：河阴西仓。', tone: 'danger', action: '记入见闻' },
            ],
            'luoyang-city:escort-bureau': [
                { kicker: '威远镖局 · 空车', title: '没有送到的救命药', body: '镖车停在院里，车锁未坏，十二只药箱却全数不见。车轮沾着南市黄泥，根本没有走过城外湿路。', tone: 'city' },
                { kicker: '威远镖头', title: '两个能开口的地方', body: '“赶车人昨夜去过永乐赌坊，空车上还掉了枚断铆。你若肯查，赌坊问人、铁铺问物，镖局认这份人情。”', tone: 'danger', action: '接下南市失镖' },
            ],
            'luoyang-city:timber-shop': [
                { kicker: '周记木行', title: '一根榆木短棍', body: '周掌柜见大牛肩背宽阔，从库里挑出一根阴干榆木，现场削成顺手的短棍。', tone: 'city' },
                { kicker: '周掌柜', title: '木头也要识纹路', body: '“硬木不是越重越好。懂得顺纹发力，才不会震伤自己的手。”', speaker: '周掌柜', tone: 'road', action: '获得榆木短棍' },
            ],
            'luoyang-city:smithy': [
                { kicker: '陈记铁铺', title: '断口里的青灰', body: '老铁匠把铆钉放进火光里转了半圈。断口并非路上震裂，而是先被錾松，再用槐巷特有的青灰焊砂草草补过。', tone: 'city' },
                { kicker: '陈铁匠', title: '车没出城', body: '“正经车马行不用这种砂。槐树胡同里拆赃车的人才图快——先卸货，再把车送回来装成半路遇劫。”', tone: 'danger', action: '收好断裂车铆' },
            ],
            'luoyang-city:zhou-qing': [
                { kicker: '木行后院', title: '嵩山木路', body: '周青摊开采买单，上面列着少林寺山门、经阁和禅房所需的木料尺寸。', tone: 'city' },
                { kicker: '周青', title: '一同上山', body: '“你要问大悲掌，在洛阳打听一百个人也没用。明日跟我走木路，亲自去问少林和尚。”', speaker: '周青', tone: 'dream', action: '约定同行' },
            ],
            'luoyang-city:clinic': [
                { kicker: '济生堂', title: '灾民热病', body: '医堂里躺着七八名泽州灾民。饥饿、脱水与长途跋涉让他们连最常见的风寒也熬不过去。', tone: 'drought' },
                { kicker: '济生堂医者', title: '先救眼前的人', body: '“天下的大事自有大人物去说。我们能做的，是别让今夜又少一个活人。”', speaker: '医者', tone: 'city', action: '获得金疮草' },
                { kicker: '支线委托 · 一包救命药', title: '山艾草还能救人', body: '医者认出大牛行囊里的太行山艾：“若能焙干捣成止血散，堂里便能少耗几味贵药。制好一包，再拿来给我。”', speaker: '医者', tone: 'city', action: '制作山行止血散' },
            ],
            'luoyang-city:family-courtyard': [
                { kicker: '周记木行 · 后院', title: '新住处', body: '牛伯用木板垫平床脚，王婶把仅剩的衣物叠进柜中。二虎和花丫为谁睡靠窗的位置争得面红耳赤。', tone: 'city' },
                { kicker: '一家团圆', title: '今夜不用赶路', body: '大牛站在门口看了很久。直到王婶喊他进屋吃饭，他才确信这一路真的把所有人都带到了洛阳。', speaker: '王婶', tone: 'city', action: '进屋吃饭' },
            ],
            'wharf:zhaozhen': [
                { kicker: '洛水码头 · 暮色', title: '不要惊动仓丁', body: '赵震换下官服，只带一柄旧刀等在栈桥阴影里。码头上的巡仓差役看似散漫，目光却总绕着西侧盐栈打转。', tone: 'wharf' },
                { kicker: '赵震', title: '先找粮，再抓人', body: '“告示上的两个盗粮贼只是搬货的手。先把船、封签和车辙对起来，才知道谁在替他们开仓门。”', speaker: '赵震', tone: 'wharf', action: '分头搜证' },
            ],
            'wharf:boatman': [
                { kicker: '旧栈桥', title: '船不会说谎', body: '老船工拿竹篙比着昨夜官船留下的水痕。满船与空船相差三寸，少掉的绝不只是西仓账上那几十袋霉粮。', tone: 'wharf' },
                { kicker: '老船工', title: '七十石粮去了哪里', body: '“船在这儿卸得干干净净。若仓里没有，就得问问夜里那些不挂灯的车。”', speaker: '老船工', tone: 'wharf', action: '记下证言' },
            ],
            'wharf:broken-seal': [
                { kicker: '码头货垛', title: '一只箱子，两道官印', body: '大牛用指甲揭起受潮的封纸。河阴仓朱印之下，泽州官仓的黑色旧印仍清晰可辨。', tone: 'wharf' },
                { kicker: '赵震', title: '不是丢粮，是换粮', body: '“入仓前换签，账上便能写成河阴存粮。真正的赈粮再从暗门运走，沿途每一册账都看不出错。”', speaker: '赵震', tone: 'wharf', action: '收好封签' },
            ],
            'wharf:cargo-tally': [
                { kicker: '废绳堆', title: '子夜六队', body: '牙牌上的刻痕还沾着新鲜桐油。牌主不属于白日当值的任何一队脚夫，却能在子夜进入西仓。', tone: 'wharf' },
                { kicker: '隐藏线索', title: '有人专门搬运账外之粮', body: '赵震把牙牌拓在纸上：“抓到人以后，这枚牌能让他说清楚是谁给他开的门。”', speaker: '赵震', tone: 'wharf', action: '拓下牙牌' },
            ],
            'wharf:cart-tracks': [
                { kicker: '西仓背巷', title: '车辙绕过了明仓', body: '湿泥里的车辙先在西仓门前停过，随后又折向封存多年的盐栈。车上重物始终没有卸下。', tone: 'wharf' },
                { kicker: '废弃盐栈', title: '刀就在门后', body: '仓板缝里漏出灯火，一辆没有官号的粮车停在中央。有人压低声音催促：“六爷说今晚必须换完。”', tone: 'wharf', action: '与赵震会合' },
            ],
            'prison:zhaozhen': [
                { kicker: '河南府狱 · 子夜', title: '铁锁还在，人却没了', body: '赵震让所有狱卒退到外院，只留下原封不动的囚车。车门铁锁垂在原处，木栏与车底也看不见破损。', tone: 'prison' },
                { kicker: '赵震', title: '只信痕迹', body: '“他说过什么、别人看见什么，都可能是假。锁、灰、木头和脚印不会说谎。你从车门开始，我查值夜的人。”', speaker: '赵震', tone: 'prison', action: '分头复查' },
            ],
            'prison:guard-roster': [
                { kicker: '府狱值房', title: '多出来的名字', body: '名簿末尾临时添了一名顶班狱卒，字迹尚新，印泥却来自码头仓房常用的油朱。', tone: 'prison' },
                { kicker: '赵震', title: '有人替他留了空档', body: '“伪造名簿的人未必帮他开锁，却确保换值时没人盯着院墙。府衙里有人在替江湖人做事。”', speaker: '赵震', tone: 'danger', action: '收起名簿拓记' },
            ],
            'prison:iron-lock': [
                { kicker: '囚车门前', title: '从未打开的锁', body: '大牛用灯芯照进钥匙孔。细灰仍平整地贴在锁舌内侧，连昨夜押车时留下的泥点都没有移动。', tone: 'prison' },
                { kicker: '案件矛盾', title: '他不是从门出去的', body: '若有人用钥匙开过锁，灰痕必断；若强行撬锁，铜簧必伤。眼前两样都没有发生。', tone: 'prison', action: '检查车底' },
            ],
            'prison:cart-floor': [
                { kicker: '囚车底板', title: '藏在木缝里的钢丝', body: '一截比头发稍粗的钢丝卡在暗槽里，旁边积着极淡的冷香灰。它足以解开手铐，却无法从外面拨动铁锁。', tone: 'prison' },
                { kicker: '牛大牛', title: '他一直能走', body: '囚犯在山道、营地与夜袭中都有脱身机会，却始终留在车里。他真正等待的，也许不是洛阳，而是大牛那一掌。', tone: 'dream', action: '寻找越墙痕迹' },
            ],
            'prison:cold-incense-ash': [
                { kicker: '细察 · 囚车暗槽', title: '灰里的四道弧痕', body: '大牛没有立刻起身。他把灯芯压低，终于看见香灰中四道首尾相接的浅痕，大小恰与营地拾到的檀木珠相同。', tone: 'prison' },
                { kicker: '三处冷香', title: '他一路都在留下答案', body: '营地的木珠、密林的灰线、囚车的香灰终于连成一线。无名囚犯不但能随时脱身，还曾独自穿过黑衣人的埋伏。', speaker: '赵震', tone: 'dream', action: '封存灰样' },
            ],
            'prison:roof-scratch': [
                { kicker: '府狱后院 · 檐下', title: '没有落地的脚印', body: '横梁尘土被擦去一掌宽，瓦角留下新鲜刮痕。那人从车顶借力，一跃抓住屋檐，再从墙头消失。', tone: 'prison' },
                { kicker: '赵震', title: '轻功远在劫囚者之上', body: '“黑衣客若有这种身手，林中根本不必挟持花丫。劫囚是他们的局，脱身却是囚犯自己的局。”', speaker: '赵震', tone: 'danger', action: '回到囚车' },
            ],
        };
        const steps = scenes[key];
        if (steps) this.playSequence(steps, () => {
            if (key === 'camp:family-fire' && !this.save.choices['camp-family']) this.startFamilyChoice();
            else if (key === 'forest:catcher' && !this.save.choices['forest-catcher']) this.startCatcherChoice();
            else if (key === 'luoyang:refugees' && !this.save.choices['luoyang-relief']) this.startReliefChoice();
            else this.updateQuestHud();
        });
    }

    private configureStoryChoice(
        kicker: string,
        title: string,
        instruction: string,
        options: Array<{ id: string; title: string; copy: string; meta: string; disabled?: boolean }>,
        footer: string,
    ): HTMLElement | null {
        const panel = document.getElementById('story-choice-panel');
        if (!panel) return null;
        const kickerElement = document.getElementById('story-choice-kicker'); if (kickerElement) kickerElement.textContent = kicker;
        const titleElement = document.getElementById('story-choice-title'); if (titleElement) titleElement.textContent = title;
        const instructionElement = document.getElementById('story-choice-instruction'); if (instructionElement) instructionElement.textContent = instruction;
        const footerElement = document.getElementById('story-choice-footer'); if (footerElement) footerElement.textContent = footer;
        options.forEach((option, index) => {
            const button = document.getElementById(`story-choice-option-${index + 1}`) as HTMLButtonElement | null;
            if (!button) return;
            button.dataset.storyChoice = option.id;
            button.disabled = Boolean(option.disabled);
            const heading = button.querySelector('b'); if (heading) heading.textContent = option.title;
            const copy = button.querySelector('span'); if (copy) copy.textContent = option.copy;
            const meta = button.querySelector('small'); if (meta) meta.textContent = option.meta;
        });
        panel.hidden = false;
        this.player?.setInputActive(false);
        return panel;
    }

    private startCatcherChoice(): void {
        if (this.save.choices['forest-catcher']) return;
        const herbCount = loadRpgProfile().inventory['healing-herb'] ?? 0;
        this.activeStoryChoice = 'catcher';
        this.configureStoryChoice(
            '密林深处 · 受伤捕快',
            '药该留给谁？',
            '捕快失血不止，而花丫仍在黑衣人手中。你的选择会被记录，并影响物资、阅历与后续评价。',
            [
                { id: 'catcher-medicine', title: '用金疮草救治', copy: '消耗金疮草 ×1；获得更多阅历，并提前得知首领征兆。', meta: `持有金疮草 ${herbCount} 株`, disabled: herbCount < 1 },
                { id: 'catcher-bandage', title: '撕衣包扎伤口', copy: '保留药物给家人；获得少量阅历，体现谨慎取舍。', meta: '不消耗物品' },
            ],
            '本章关键抉择将写入结算',
        );
    }

    private startFamilyChoice(): void {
        if (this.save.choices['camp-family']) return;
        this.activeStoryChoice = 'family';
        this.configureStoryChoice(
            '夜宿山道 · 牛家篝火',
            '最后两块饼怎么分？',
            '旱路还长，每个人都说自己不饿。大牛必须先开口，决定这一晚一家人如何面对所剩无几的口粮。',
            [
                { id: 'family-children', title: '掰给二虎和花丫', copy: '让两个孩子吃饱；弟妹羁绊大幅提升。', meta: '护住年幼者' },
                { id: 'family-parents', title: '陪父母一起分食', copy: '不让牛伯、王婶再把自己的份省下；父母羁绊大幅提升。', meta: '共同承担' },
            ],
            '亲情抉择会写入同行羁绊与章节结算',
        );
    }

    private startReliefChoice(): void {
        if (this.save.choices['luoyang-relief']) return;
        this.activeStoryChoice = 'relief';
        this.configureStoryChoice(
            '洛阳城外 · 赈粮木牌',
            '这块木牌交给谁？',
            '木牌能证明泽州官仓账实不符。赵震可以立即按官府程序呈报，但大牛也可以亲自沿着河阴仓继续追查。',
            [
                { id: 'relief-official', title: '交给赵震呈报', copy: '失去赈粮木牌；提高官府信任，完成洛水缉盗后获得更多铜钱。', meta: '官府路线 · 稳妥' },
                { id: 'relief-investigate', title: '留下木牌追查', copy: '保留关键物品；继续调查河阴仓，完成洛水缉盗后获得更多阅历。', meta: '调查路线 · 深入' },
            ],
            '选择将改变悬赏战奖励与章节结算',
        );
    }

    private startClinicRemedyChoice(): void {
        const profile = loadRpgProfile();
        if (profile.milestones.includes('clinic-remedy-resolved') || (profile.inventory['field-salve'] ?? 0) < 1) return;
        this.activeStoryChoice = 'clinic';
        this.configureStoryChoice(
            '济生堂 · 一包救命药',
            '这包止血散先给谁？',
            '医堂药材见底。医者可以把止血散调入公药救治多人，角落里高热惊厥的孩子却等不了太久。',
            [
                { id: 'clinic-common', title: '调入公药，救治众人', copy: '消耗山行止血散 ×1；帮助更多灾民，医者赠予辟瘟香囊。', meta: '兼济路线 · 装备回报' },
                { id: 'clinic-child', title: '先救高热的孩子', copy: '消耗山行止血散 ×1；立即稳定孩子伤势，获得更多阅历与两株金疮草。', meta: '急救路线 · 药品回报' },
            ],
            '选择会写入任务日志与第一章存档',
        );
    }

    private resolveStoryChoice(choice: string): void {
        if (choice === 'family-children' || choice === 'family-parents') {
            this.resolveFamilyChoice(choice);
            return;
        }
        if (choice === 'relief-official' || choice === 'relief-investigate') {
            this.resolveReliefChoice(choice);
            return;
        }
        if (choice === 'clinic-common' || choice === 'clinic-child') {
            this.resolveClinicRemedyChoice(choice);
            return;
        }
        if (choice === 'market-report' || choice === 'market-rescue') {
            this.resolveBlackMarketChoice(choice);
            return;
        }
        if (this.save.choices['forest-catcher']) return;
        if (choice !== 'catcher-medicine' && choice !== 'catcher-bandage') return;
        if (choice === 'catcher-medicine' && !consumeItem('healing-herb')) {
            this.toast('药草不足', '行囊里已经没有金疮草，只能先替伤者包扎。');
            return;
        }
        const compassionate = choice === 'catcher-medicine';
        this.save.choices['forest-catcher'] = compassionate ? 'medicine' : 'bandage';
        const actionKey = compassionate ? 'choice:catcher-medicine' : 'choice:catcher-bandage';
        if (!this.save.mapActions.includes(actionKey)) this.save.mapActions.push(actionKey);
        unlockExclusiveMilestone(compassionate ? 'choice-catcher-medicine' : 'choice-catcher-bandage', ['choice-catcher-medicine', 'choice-catcher-bandage']);
        gainExperience(compassionate ? 12 : 6);
        this.saveProgress();
        const panel = document.getElementById('story-choice-panel');
        if (panel) panel.hidden = true;
        this.activeStoryChoice = null;
        const followUp: StoryStep[] = compassionate ? [
            { kicker: '你的选择 · 援手', title: '先救眼前的人', body: '大牛把仅有的金疮草碾碎敷在伤口上。捕快的呼吸渐渐平稳，随后攥住大牛的手腕：“黑衣首领出重刀前会先沉肩，别硬接——破掉他的架势。”', speaker: '受伤捕快', tone: 'night', action: '记住首领征兆' },
        ] : [
            { kicker: '你的选择 · 克制', title: '把药留给家人', body: '大牛撕下衣摆替捕快压紧伤口，把金疮草留给尚未脱险的花丫。赵震点了点头：“会救人，也得知道手里还剩什么。走，我来守着他。”', speaker: '赵震', tone: 'night', action: '继续潜行' },
        ];
        this.playSequence(followUp, () => {
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(compassionate ? '侠义抉择 · 救治伤者' : '谨慎抉择 · 保全药物', compassionate ? '消耗金疮草 ×1，阅历 +12，获得首领战提示。' : '保留金疮草，阅历 +6。');
        });
    }

    private resolveClinicRemedyChoice(choice: string): void {
        const profile = loadRpgProfile();
        if (profile.milestones.includes('clinic-remedy-resolved')) return;
        const common = choice === 'clinic-common';
        if (!common && choice !== 'clinic-child') return;
        if (!consumeItem('field-salve')) {
            this.toast('止血散不在行囊', '需要先在“造物”中制成一包山行止血散。');
            return;
        }
        this.save.choices['clinic-remedy'] = common ? 'common' : 'child';
        const choiceAction = common ? 'choice:clinic-common' : 'choice:clinic-child';
        if (!this.save.mapActions.includes(choiceAction)) this.save.mapActions.push(choiceAction);
        if (!this.save.mapActions.includes('side:clinic-remedy')) this.save.mapActions.push('side:clinic-remedy');
        unlockExclusiveMilestone(common ? 'clinic-remedy-common' : 'clinic-remedy-child', ['clinic-remedy-common', 'clinic-remedy-child']);
        unlockMilestone('clinic-remedy-resolved');
        if (common) ensureItem('herbal-sachet');
        else addItem('healing-herb', 2);
        gainExperience(common ? 32 : 38);
        this.saveProgress();
        const panel = document.getElementById('story-choice-panel'); if (panel) panel.hidden = true;
        this.activeStoryChoice = null;
        const followUp: StoryStep[] = common ? [
            { kicker: '你的选择 · 兼济', title: '一包药分成七碗', body: '医者把止血散调进煎好的药汤，按病势轻重分成七碗。药力虽薄，却让每个今夜可能恶化的人都多了一线生机。', speaker: '济生堂医者', tone: 'city' },
            { kicker: '济生堂回礼', title: '辟瘟香囊', body: '“药不只要会做，也要知道怎样让它救更多人。”医者把一枚新缝的药囊交给大牛，叮嘱他进山后贴身佩戴。', speaker: '济生堂医者', tone: 'city', action: '获得辟瘟香囊' },
        ] : [
            { kicker: '你的选择 · 急救', title: '先让孩子退热', body: '大牛扶住孩子，医者以止血散配合针刺稳住惊厥。半刻钟后，孩子终于松开紧攥的手指，重新哭出了声。', tone: 'city' },
            { kicker: '泽州灾民', title: '带着药上路', body: '孩子的母亲认出大牛也是泽州口音，把仅剩的两株金疮草塞进他手里：“你还要走更远的路，别也倒在路上。”', speaker: '灾民母亲', tone: 'drought', action: '获得金疮草 ×2' },
        ];
        this.playSequence(followUp, () => {
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(common ? '支线完成 · 药济众人' : '支线完成 · 先救幼童', common ? '获得辟瘟香囊，阅历 +32。' : '获得金疮草 ×2，阅历 +38。');
        });
    }

    private resolveFamilyChoice(choice: string): void {
        if (this.save.choices['camp-family']) return;
        const children = choice === 'family-children';
        if (!children && choice !== 'family-parents') return;
        this.save.choices['camp-family'] = children ? 'children' : 'parents';
        const actionKey = children ? 'choice:family-children' : 'choice:family-parents';
        if (!this.save.mapActions.includes(actionKey)) this.save.mapActions.push(actionKey);
        unlockExclusiveMilestone(children ? 'choice-family-children' : 'choice-family-parents', ['choice-family-children', 'choice-family-parents']);
        (children ? ['er-hu', 'hua-ya'] : ['niu-bo', 'wang-shen']).forEach((id) => gainBond(id, 2));
        gainExperience(8);
        this.saveProgress();
        const panel = document.getElementById('story-choice-panel'); if (panel) panel.hidden = true;
        this.activeStoryChoice = null;
        const followUp: StoryStep[] = children ? [
            { kicker: '你的选择 · 庇护', title: '哥哥不饿', body: '大牛把两块饼塞进二虎和花丫手里。花丫只咬了一小口，又趁他不注意把剩下半块藏进大牛包袱。', speaker: '花丫', tone: 'night', action: '收好半块饼' },
        ] : [
            { kicker: '你的选择 · 分担', title: '谁也不许再省', body: '大牛把饼重新掰成四份，先递给牛伯和王婶。牛伯沉默很久，终于接过那份：“到了洛阳，我再还你一顿饱饭。”', speaker: '牛伯', tone: 'night', action: '一起吃完' },
        ];
        this.playSequence(followUp, () => {
            this.restoreAtRest();
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(children ? '亲情抉择 · 护住弟妹' : '亲情抉择 · 共同承担', `${children ? '二虎、花丫羁绊 +2，阅历 +8。' : '牛伯、王婶羁绊 +2，阅历 +8。'} 休息后体力与真气完全恢复。`);
        });
    }

    private resolveReliefChoice(choice: string): void {
        if (this.save.choices['luoyang-relief']) return;
        const official = choice === 'relief-official';
        if (!official && choice !== 'relief-investigate') return;
        if (official && !consumeItem('relief-wood-token')) {
            this.toast('木牌不在行囊', '赈粮木牌已经不在手中，无法交给赵震。');
            return;
        }
        this.save.choices['luoyang-relief'] = official ? 'official' : 'investigate';
        const actionKey = official ? 'choice:relief-official' : 'choice:relief-investigate';
        if (!this.save.mapActions.includes(actionKey)) this.save.mapActions.push(actionKey);
        unlockExclusiveMilestone(official ? 'choice-relief-official' : 'choice-relief-investigate', ['choice-relief-official', 'choice-relief-investigate']);
        gainExperience(official ? 14 : 10);
        this.saveProgress();
        const panel = document.getElementById('story-choice-panel'); if (panel) panel.hidden = true;
        this.activeStoryChoice = null;
        const followUp: StoryStep[] = official ? [
            { kicker: '你的选择 · 官府呈报', title: '让证物走在前面', body: '赵震用油纸包好木牌，在封口处按下自己的捕头印：“我会让洛阳府留下收文凭据。有人若想把它压下去，也得先抹掉三份官档。”', speaker: '赵震', tone: 'city', action: '获得官府信任' },
        ] : [
            { kicker: '你的选择 · 暗中追查', title: '账上的粮去了哪里', body: '大牛把木牌重新收进贴身衣袋。木牌背面的仓号与酒肆传闻指向同一处——河阴西仓。若账与船对不上，答案只能藏在漕运路上。', tone: 'danger', action: '保留赈粮木牌' },
        ];
        this.playSequence(followUp, () => {
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.toast(official ? '官府路线 · 信任' : '调查路线 · 深入', official ? '阅历 +14；洛水缉盗的铜钱奖励提高。' : '阅历 +10；保留木牌，洛水缉盗的阅历奖励提高。');
        });
    }

    private onStoryMapComplete(event: CustomEvent): void {
        const map = (event.detail as { map?: string }).map;
        if (map === 'camp' && this.save.phase === 'camp') {
            this.restoreAtRest();
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            this.setPhase('dream', '无名雪山·梦境');
            this.playCampNightPrelude();
        }
        if (map === 'escort' && this.save.phase === 'escort') {
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            this.setPhase('forest-attack', '洛阳道·密林遇袭');
            this.playForestAttack();
        }
        if (map === 'forest' && this.save.phase === 'forest') {
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            this.setPhase('ambush', '洛阳道·黑衣客首领战');
            document.dispatchEvent(new CustomEvent('datang:start-ambush-battle'));
        }
        if (map === 'luoyang' && this.save.phase === 'luoyang') {
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            if (!this.save.pickups.includes('chapter-one-river-pebble')) {
                this.save.pickups.push('chapter-one-river-pebble');
                // Loading the profile also migrates chapter key items, so this
                // reward must be idempotent instead of incrementing twice.
                ensureItem('river-pebble');
            }
            unlockMilestone('luoyang-arrival');
            this.setPhase('arrival', '洛阳南市·入城');
            this.playArrival();
        }
        if (map === 'wharf' && this.save.phase === 'wharf') {
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            this.setPhase('wharf', '洛水码头·废弃盐栈');
            this.playSequence([
                { kicker: '废弃盐栈', title: '赈粮就在里面', body: '破门前的最后一刻，大牛从木板缝里看见成排粮袋。袋角火印属于泽州官仓，地上却散着准备替换的河阴仓封签。', tone: 'wharf' },
                { kicker: '赵震', title: '人赃并获', body: '赵震抽刀压低身体：“我截住后门。你盯住刀疤脸，别让他点火烧账。”仓内已经有人听见脚步，刀锋接连出鞘。', speaker: '赵震', tone: 'wharf', action: '闯入盐栈' },
            ], () => document.dispatchEvent(new CustomEvent('datang:start-bounty-battle')));
        }
        if (map === 'luoyang-city' && this.save.phase === 'luoyang-city') {
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            unlockMilestone('chapter-one-settled');
            this.setPhase('prison', '洛阳府狱·空囚车');
            this.playSequence([
                { kicker: '周记木行 · 子夜', title: '急促的叩门声', body: '大牛刚收起掌势，赵震便提灯站在院门外。他没有穿官服，右手却始终按着刀柄：“囚车空了。锁还好好的。”', speaker: '赵震', tone: 'prison' },
                { kicker: '河南府狱', title: '人不可能凭空消失', body: '一家人已经安顿，大牛却无法对那个一路注视自己的囚犯置之不理。他随赵震穿过沉睡的洛阳，来到府狱后院。', tone: 'prison', action: '查验囚车' },
            ], () => this.showStoryMap('prison'));
        }
        if (map === 'prison' && this.save.phase === 'prison') {
            document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
            unlockMilestone('chapter-one-settled');
            unlockMilestone('prisoner-escaped');
            this.setPhase('epilogue', '洛阳·周记木行破晓');
            this.playChapterEpilogue();
        }
    }

    private playChapterEpilogue(): void {
        const key = 'story:chapter-one-epilogue';
        this.playSequence([
            { kicker: '河南府狱外 · 将明', title: '更鼓后的洛阳', body: '赵震把留字拓片封进案袋，又将副本还给大牛：“官府查他为何逃，你去查他为何等你。若嵩山真有答案，别让答案先落进劫囚人的手里。”', speaker: '赵震', tone: 'prison', shot: 'wide' },
            { kicker: '周记木行', title: '第一顿饱饭', body: '木行后院摆下两张旧桌。二虎吃到第三张胡饼时才相信，今夜真的不用再省下半块粮；花丫却把最好的一张留在大牛碗边。', speaker: '牛婉娘', tone: 'city', shot: 'pan-right' },
            { kicker: '牛家', title: '嵩山等你', body: '大牛把囚车留字、乌纹刀穗和梦中老僧一并说给家人。王婶听见“少林”时攥紧衣角：“才刚找到一处屋檐，你又要往不知道底细的地方去？”', speaker: '王婶', tone: 'rest', shot: 'close' },
            { kicker: '牛伯', title: '人不能只守着屋檐活', body: '牛伯把一路背来的扁担放到大牛手边：“我们来洛阳，是为了让一家人都能活下去，不是为了把你拴在院里。弄明白自己是谁，再回来吃饭。”', speaker: '牛伯', tone: 'rest', shot: 'hold' },
            { kicker: '周青', title: '我正好走嵩山木路', body: '周青摊开木行路引：寺院修缮要更换几根旧梁，他明早押车经偃师、登封入山。“你替我照看货车，我带你走到少林山门。这不是白帮忙，工钱照算。”', speaker: '周青', tone: 'city', shot: 'push' },
            { kicker: '牛大牛', title: '去少林，不是去寻仇', body: '大牛收好路引与留字拓片。他要问清大悲掌从何而来，梦中的孩子是谁，也要在劫囚黑手找到无名囚犯之前追上那个人。答案或许危险，但不能再让家人替自己的过去受险。', tone: 'dream', shot: 'close' },
            { kicker: '洛阳城北 · 晨钟', title: '夜风里的邀约', body: '远处屋脊上，一道披着囚衣的身影望向嵩山方向。晨钟响起时，瓦面已经空无一人；只留下一粒与营地檀珠相同的冷香灰，被东方第一线日光吹散。', speaker: '无名囚犯', tone: 'prison', shot: 'wide' },
            { kicker: '第一章 · 青石村', title: '山门之前', body: '牛家终于在洛阳有了落脚处，青石村的赈粮疑案却只揭开一角。明日，大牛将随周青离开东都，沿嵩山木路寻找少林与失去的八年。', tone: 'city', shot: 'hold', action: '完成第一章' },
        ], () => {
            if (!this.save.mapActions.includes(key)) {
                this.save.mapActions.push(key);
                unlockMilestone('chapter-one-road-to-songshan');
                gainBond('zhou-qing', 1);
                gainExperience(12);
                this.saveProgress();
            }
            this.setPhase('complete', '洛阳·周记木行');
            this.showChapterComplete();
        });
    }

    private showChapterComplete(): void {
        const completePanel = document.getElementById('chapter-complete-panel');
        if (completePanel) completePanel.hidden = true;
        const completedOptional = OPTIONAL_ACTIONS.filter((key) => this.save.mapActions.includes(key)).length;
        const choreAverage = Math.round(CHORE_IDS.reduce((sum, id) => sum + (this.save.choreScores[id] ?? 75), 0) / CHORE_IDS.length);
        const profileBeforeReward = loadRpgProfile();
        const deductionCount = ['relief-route-deduced', 'prisoner-ambush-deduced', 'market-missing-escort-resolved'].filter((id) => profileBeforeReward.milestones.includes(id)).length;
        const perfect = completedOptional === OPTIONAL_ACTIONS.length && choreAverage >= 85 && deductionCount === 3;
        const rank = perfect ? '甲' : completedOptional >= 5 && choreAverage >= 75 ? '乙' : completedOptional >= 3 || choreAverage >= 70 ? '丙' : '丁';
        const reward = grantChapterOneCompletion(perfect);
        const rewardCopy = perfect ? '周家路引、阅历 +160、铜钱 +80、金疮草 ×2' : '周家路引、阅历 +120、铜钱 +50';
        const catcherChoiceCopy = this.save.choices['forest-catcher'] === 'medicine' ? '救治受伤捕快' : this.save.choices['forest-catcher'] === 'bandage' ? '保全药物并包扎' : '未作记录';
        const reliefChoiceCopy = this.save.choices['luoyang-relief'] === 'official' ? '木牌交由赵震呈报' : this.save.choices['luoyang-relief'] === 'investigate' ? '保留木牌追查河阴仓' : '未取得赈粮证物';
        const familyChoiceCopy = this.save.choices['camp-family'] === 'children' ? '护住二虎与花丫' : this.save.choices['camp-family'] === 'parents' ? '与父母共同分食' : '未在篝火旁谈心';
        const clinicChoiceCopy = this.save.choices['clinic-remedy'] === 'common' ? '一包药分济众人' : this.save.choices['clinic-remedy'] === 'child' ? '先救高热幼童' : '未完成医堂委托';
        const marketChoiceCopy = this.save.choices['market-missing-escort'] === 'report' ? '封存证物追查到底' : this.save.choices['market-missing-escort'] === 'rescue' ? '先送药救治灾民' : '未查清南市失镖';
        this.playSequence([
            { kicker: '第一章结算', title: `青石村 · 评级 ${rank}`, body: `主线已完成　旅途见闻 ${completedOptional} / ${OPTIONAL_ACTIONS.length}　营地劳作 ${choreAverage} 分\n案件结论：${deductionCount} / 3　亲情抉择：${familyChoiceCopy}\n密林：${catcherChoiceCopy}　赈粮：${reliefChoiceCopy}\n医堂：${clinicChoiceCopy}　失镖：${marketChoiceCopy}\n当前等级 ${reward.level}　通关奖励：${rewardCopy}`, tone: 'city', action: '查看完整结算' },
        ], () => {
            this.player?.setInputActive(true);
            this.updateQuestHud();
            this.renderChapterCompletePanel({
                rank,
                completedOptional,
                choreAverage,
                deductionCount,
                level: reward.level,
                rewardCopy,
                familyChoiceCopy,
                catcherChoiceCopy,
                reliefChoiceCopy,
                clinicChoiceCopy,
                marketChoiceCopy,
            });
            this.toast(`第一章完成 · 评级 ${rank}`, '已自动存档并领取周家路引。第二章目标：随周青前往嵩山。');
        });
    }

    private renderChapterCompletePanel(result: {
        rank: string;
        completedOptional: number;
        choreAverage: number;
        deductionCount: number;
        level: number;
        rewardCopy: string;
        familyChoiceCopy: string;
        catcherChoiceCopy: string;
        reliefChoiceCopy: string;
        clinicChoiceCopy: string;
        marketChoiceCopy: string;
    }): void {
        const panel = document.getElementById('chapter-complete-panel');
        if (!panel) return;
        const write = (id: string, value: string): void => {
            const element = document.getElementById(id);
            if (element) element.textContent = value;
        };
        const gradeCopy: Record<string, string> = { 甲: '侠义无缺', 乙: '行路有方', 丙: '初涉江湖', 丁: '劫后余生' };
        write('chapter-complete-grade', result.rank);
        write('chapter-complete-grade-copy', gradeCopy[result.rank] ?? '侠路初成');
        write('chapter-complete-optional', `${result.completedOptional} / ${OPTIONAL_ACTIONS.length}`);
        write('chapter-complete-chores', `${result.choreAverage} 分`);
        write('chapter-complete-deductions', `${result.deductionCount} / 3`);
        write('chapter-complete-level', `Lv. ${result.level}`);
        write('chapter-complete-family', result.familyChoiceCopy);
        write('chapter-complete-catcher', result.catcherChoiceCopy);
        write('chapter-complete-relief', result.reliefChoiceCopy);
        write('chapter-complete-clinic', result.clinicChoiceCopy);
        write('chapter-complete-market', result.marketChoiceCopy);
        write('chapter-complete-reward', result.rewardCopy);
        write('chapter-complete-wharf', this.save.mapActions.includes('wharf:warehouse') ? '洛水缉盗' : '洛水暗线');
        document.dispatchEvent(new CustomEvent('datang:hide-story-map'));
        this.player?.setInputActive(false);
        panel.hidden = false;
    }

    private playSequence(steps: StoryStep[], done: () => void): void {
        this.sequence = steps;
        this.sequenceIndex = 0;
        this.sequenceDone = done;
        this.player?.setInputActive(false);
        if (this.cinematic) this.cinematic.hidden = false;
        this.renderStep();
    }

    private advanceSequence(): void {
        if (!this.cinematic || this.cinematic.hidden) return;
        if (this.cinematicLogOpen) return;
        this.stopCinematicAutoTimer();
        const step = this.sequence[this.sequenceIndex];
        if (step?.qte) {
            this.handleQteInput();
            return;
        }
        this.sequenceIndex += 1;
        if (this.sequenceIndex >= this.sequence.length) {
            this.finishSequence();
            return;
        }
        this.renderStep();
    }

    private finishSequence(): void {
        this.stopCinematicAutoTimer();
        this.closeCinematicLog(false);
        this.resetQteUi();
        if (this.cinematic) this.cinematic.hidden = true;
        document.dispatchEvent(new CustomEvent('datang:cinematic-ended'));
        const done = this.sequenceDone;
        this.sequence = [];
        this.sequenceIndex = 0;
        this.sequenceDone = null;
        done?.();
    }

    private renderStep(): void {
        const step = this.sequence[this.sequenceIndex];
        if (!step || !this.cinematic) return;
        this.cinematic.dataset.tone = step.tone ?? 'road';
        document.dispatchEvent(new CustomEvent('datang:cinematic-tone', { detail: { tone: step.tone ?? 'road', title: step.title } }));
        this.cinematic.dataset.beat = step.beat ?? (step.qte ? 'qte' : step.title === '全场俱寂' ? 'impact' : step.title === '花丫被擒' ? 'threat' : 'story');
        this.cinematic.dataset.shot = step.shot ?? this.inferCinematicShot(step);
        this.cinematic.classList.toggle('qte', Boolean(step.qte));
        const matte = this.cinematic.querySelector<HTMLElement>('.cinematic-matte');
        if (matte) { matte.style.animation = 'none'; void matte.offsetWidth; matte.style.animation = ''; }
        const card = this.cinematic.querySelector<HTMLElement>('article');
        if (card) { card.style.animation = 'none'; void card.offsetWidth; card.style.animation = ''; }
        const kicker = document.getElementById('cinematic-kicker'); if (kicker) kicker.textContent = step.kicker;
        const title = document.getElementById('cinematic-title'); if (title) title.textContent = step.title;
        const body = document.getElementById('cinematic-copy'); if (body) body.textContent = step.body;
        const speaker = document.getElementById('cinematic-speaker');
        if (speaker) { speaker.textContent = step.speaker ?? ''; speaker.hidden = !step.speaker; }
        const portrait = document.getElementById('cinematic-portrait');
        const portraitDefinition = step.speaker ? CINEMATIC_PORTRAITS[step.speaker] : undefined;
        if (portrait) {
            portrait.hidden = !portraitDefinition;
            if (portraitDefinition) {
                portrait.dataset.kind = portraitDefinition.kind;
                portrait.style.setProperty('--portrait-image', `url("${portraitDefinition.src}")`);
                const label = portrait.querySelector('span'); if (label) label.textContent = step.speaker ?? '';
                portrait.style.animation = 'none'; void portrait.offsetWidth; portrait.style.animation = '';
            } else {
                portrait.removeAttribute('data-kind');
                portrait.style.removeProperty('--portrait-image');
            }
        }
        const next = document.getElementById('cinematic-next');
        if (next) next.textContent = step.action ?? (this.sequenceIndex === this.sequence.length - 1 ? '继续' : '下一幕');
        const progress = document.getElementById('cinematic-progress');
        if (progress) progress.textContent = `${String(this.sequenceIndex + 1).padStart(2, '0')} / ${String(this.sequence.length).padStart(2, '0')}`;
        this.recordCinematicStep(step);
        if (step.qte) this.startQte();
        else {
            this.resetQteUi();
            this.scheduleCinematicAuto(step);
        }
    }

    private inferCinematicShot(step: StoryStep): NonNullable<StoryStep['shot']> {
        const beat = step.beat ?? (step.qte ? 'qte' : 'story');
        if (beat === 'impact' || beat === 'qte' || beat === 'threat') return 'push';
        if (beat === 'aftermath') return 'hold';
        if (step.speaker) return 'close';
        if (this.sequenceIndex === 0) return 'wide';
        if (this.sequenceIndex === this.sequence.length - 1) return 'hold';
        return this.sequenceIndex % 2 === 0 ? 'pan-left' : 'pan-right';
    }

    private startQte(): void {
        this.stopCinematicAutoTimer();
        this.stopQteTimers();
        this.qteState = 'active';
        this.qteStartedAt = performance.now();
        const panel = document.getElementById('cinematic-qte');
        const marker = document.getElementById('cinematic-qte-marker');
        const label = document.getElementById('cinematic-qte-label');
        const status = document.getElementById('cinematic-qte-status');
        if (panel) {
            panel.hidden = false;
            panel.dataset.state = 'ready';
            panel.style.removeProperty('--qte-stop');
            void panel.offsetWidth;
            panel.dataset.state = 'active';
        }
        if (marker) { marker.style.animation = 'none'; void marker.offsetWidth; marker.style.animation = ''; }
        if (label) label.textContent = '稳住心神，掌势合一';
        if (status) status.textContent = '光标进入金色区域时出掌';
        const next = document.getElementById('cinematic-next');
        if (next) { next.textContent = '出掌　SPACE'; (next as HTMLButtonElement).disabled = false; }
        const log = document.getElementById('cinematic-log') as HTMLButtonElement | null;
        if (log) log.disabled = true;
        this.updateCinematicAutoButton(true);
        this.qteTimeout = window.setTimeout(() => this.failQte(97, '迟了一步，花丫仍在敌人手中！'), 2400);
    }

    private handleQteInput(): void {
        if (this.qteState === 'failed') {
            this.startQte();
            return;
        }
        if (this.qteState !== 'active') return;
        const progress = Math.max(3, Math.min(97, 3 + ((performance.now() - this.qteStartedAt) / 2400) * 94));
        if (progress < 38) {
            this.failQte(progress, '出掌太急，掌势未成。重新凝神！');
            return;
        }
        if (progress > 62) {
            this.failQte(progress, '出掌稍迟，敌人已经察觉。再试一次！');
            return;
        }
        this.succeedQte(progress);
    }

    private failQte(progress: number, copy: string): void {
        if (this.qteState !== 'active') return;
        this.stopQteTimers();
        this.qteState = 'failed';
        const panel = document.getElementById('cinematic-qte');
        if (panel) { panel.dataset.state = 'failed'; panel.style.setProperty('--qte-stop', `${progress}%`); }
        const label = document.getElementById('cinematic-qte-label'); if (label) label.textContent = '掌势散了';
        const status = document.getElementById('cinematic-qte-status'); if (status) status.textContent = copy;
        const next = document.getElementById('cinematic-next'); if (next) next.textContent = '重新凝神';
        document.dispatchEvent(new CustomEvent('datang:qte-result', { detail: { result: 'failed', progress } }));
    }

    private succeedQte(progress: number): void {
        this.stopQteTimers();
        this.qteState = 'success';
        const panel = document.getElementById('cinematic-qte');
        if (panel) { panel.dataset.state = 'success'; panel.style.setProperty('--qte-stop', `${progress}%`); }
        const label = document.getElementById('cinematic-qte-label'); if (label) label.textContent = '大悲无相';
        const status = document.getElementById('cinematic-qte-status'); if (status) status.textContent = '掌势贯通——救下花丫！';
        const next = document.getElementById('cinematic-next');
        if (next) { next.textContent = '掌力迸发'; (next as HTMLButtonElement).disabled = true; }
        document.dispatchEvent(new CustomEvent('datang:qte-result', { detail: { result: 'success', progress } }));
        this.qteAdvanceTimeout = window.setTimeout(() => {
            this.qteAdvanceTimeout = null;
            if (!this.cinematic || this.cinematic.hidden || this.qteState !== 'success') return;
            this.qteState = 'idle';
            this.sequenceIndex += 1;
            if (this.sequenceIndex >= this.sequence.length) this.finishSequence();
            else this.renderStep();
        }, 620);
    }

    private resetQteUi(): void {
        this.stopQteTimers();
        this.qteState = 'idle';
        const panel = document.getElementById('cinematic-qte');
        if (panel) { panel.hidden = true; panel.dataset.state = 'ready'; panel.style.removeProperty('--qte-stop'); }
        const next = document.getElementById('cinematic-next') as HTMLButtonElement | null;
        if (next) next.disabled = false;
        const log = document.getElementById('cinematic-log') as HTMLButtonElement | null;
        if (log) log.disabled = false;
        this.updateCinematicAutoButton(false);
    }

    private stopQteTimers(): void {
        if (this.qteTimeout !== null) window.clearTimeout(this.qteTimeout);
        if (this.qteAdvanceTimeout !== null) window.clearTimeout(this.qteAdvanceTimeout);
        this.qteTimeout = null;
        this.qteAdvanceTimeout = null;
    }

    private toggleCinematicAuto(): void {
        this.cinematicAuto = !this.cinematicAuto;
        window.localStorage.setItem(CINEMATIC_AUTO_KEY, this.cinematicAuto ? '1' : '0');
        const step = this.sequence[this.sequenceIndex];
        this.updateCinematicAutoButton(Boolean(step?.qte));
        this.stopCinematicAutoTimer();
        if (this.cinematicAuto && step && !step.qte) this.scheduleCinematicAuto(step);
    }

    private updateCinematicAutoButton(pausedForQte = false): void {
        const button = document.getElementById('cinematic-auto');
        if (!button) return;
        button.dataset.active = String(this.cinematicAuto);
        button.dataset.paused = String(this.cinematicAuto && pausedForQte);
        button.textContent = this.cinematicAuto ? pausedForQte ? '自动 · 等待出掌' : '自动播放中' : '自动播放';
    }

    private scheduleCinematicAuto(step: StoryStep): void {
        this.stopCinematicAutoTimer();
        if (!this.cinematicAuto || this.cinematicLogOpen || step.qte || !this.cinematic || this.cinematic.hidden) return;
        const delay = Math.max(1800, Math.min(5200, 1400 + step.body.length * 52));
        this.cinematicAutoTimer = window.setTimeout(() => {
            this.cinematicAutoTimer = null;
            if (document.getElementById('title-screen')?.hidden === false || document.getElementById('system-menu')?.hidden === false) { this.scheduleCinematicAuto(step); return; }
            this.advanceSequence();
        }, delay);
    }

    private stopCinematicAutoTimer(): void {
        if (this.cinematicAutoTimer !== null) window.clearTimeout(this.cinematicAutoTimer);
        this.cinematicAutoTimer = null;
    }

    private recordCinematicStep(step: StoryStep): void {
        this.cinematicHistory.push({ ...step });
        if (this.cinematicHistory.length > 60) this.cinematicHistory.splice(0, this.cinematicHistory.length - 60);
        if (this.cinematicLogOpen) this.renderCinematicLog();
    }

    private openCinematicLog(): void {
        if (!this.cinematic || this.cinematic.hidden || this.sequence[this.sequenceIndex]?.qte) return;
        this.stopCinematicAutoTimer();
        this.cinematicLogOpen = true;
        this.renderCinematicLog();
        const panel = document.getElementById('cinematic-log-panel');
        if (panel) panel.hidden = false;
    }

    private closeCinematicLog(resumeAuto = true): void {
        this.cinematicLogOpen = false;
        const panel = document.getElementById('cinematic-log-panel');
        if (panel) panel.hidden = true;
        if (!resumeAuto) return;
        const step = this.sequence[this.sequenceIndex];
        if (step && !step.qte) this.scheduleCinematicAuto(step);
    }

    private renderCinematicLog(): void {
        const list = document.getElementById('cinematic-log-list');
        if (!list) return;
        list.replaceChildren(...this.cinematicHistory.map((step) => {
            const item = document.createElement('li');
            const kicker = document.createElement('span');
            kicker.textContent = step.kicker;
            const content = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = step.title;
            const speaker = document.createElement('small');
            speaker.textContent = step.speaker ? `说话人：${step.speaker}` : '旁白';
            const body = document.createElement('p');
            body.textContent = step.body;
            content.append(title, speaker, body);
            item.append(kicker, content);
            return item;
        }));
        list.scrollTop = list.scrollHeight;
    }

    private updateQuestHud(): void {
        if (!this.questHud) return;
        this.unlockBattleEntry();
        const title = document.getElementById('quest-title');
        const detail = document.getElementById('quest-detail');
        const phaseCopy: Record<ChapterPhase, [string, string]> = {
            intro: ['天下未乱', '观看青石村开场'],
            village: ['临行之前', `家人 ${FAMILY_IDS.filter((id) => this.save.talked.includes(id)).length}/4　行装 ${PICKUP_IDS.filter((id) => this.save.pickups.includes(id)).length}/2　村中见闻 ${VILLAGE_MEMORY_IDS.filter((id) => this.save.mapActions.includes(id.replace('village-', 'village:'))).length}/3`],
            departure: ['离开青石村', '跟随家人前往太行山道'],
            battle: ['流民劫粮', '保护家人与粮食'],
            rescue: ['官差驰援', '确认家人是否平安'],
            camp: ['夜宿山道', `营地杂务 ${this.save.chores.length}/4`],
            dream: ['雪山旧梦', '追随老僧掌势'],
            morning: ['破晓启程', '确认伤势并协助押送队整装'],
            escort: ['押送同行', '巡视队伍并穿过密林'],
            'forest-attack': ['林中伏击', '守住囚车并确认花丫去向'],
            forest: ['密林追踪', '避开示警机关并寻找花丫'],
            patrol: ['清除暗哨', '夺下铜铃总绳旁的黑竹传讯哨'],
            ambush: ['密林夜袭', '保护花丫与囚车'],
            finisher: ['大悲无相', '抓住机会救下花丫'],
            luoyang: ['前往洛阳', '跟随赵震的队伍'],
            arrival: ['初入东都', '前往南市周记木行'],
            'luoyang-city': ['安顿家人', '探索南市并寻找嵩山线索'],
            wharf: ['洛水缉盗', '搜集码头物证并找出赈粮暗仓'],
            prison: ['空囚车疑案', '复查铁锁、车底与越墙痕迹'],
            epilogue: ['嵩山之约', '向家人说明去意并准备随周青启程'],
            complete: ['新的线索', '随周青前往嵩山'],
        };
        const copy = phaseCopy[this.save.phase];
        if (title) title.textContent = copy[0];
        if (detail) detail.textContent = copy[1];
        const skill = document.getElementById('skill-list');
        const learnedSkills = loadRpgProfile().skills.filter((entry) => entry.unlocked).map((entry) => entry.name);
        if (skill) skill.textContent = learnedSkills.length ? learnedSkills.join(' · ') : '尚未领悟武学';
    }

    private setPhase(phase: ChapterPhase, checkpoint: string): void {
        this.save.phase = phase;
        this.save.checkpoint = checkpoint;
        this.saveProgress();
        this.updateQuestHud();
        if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('datang:chapter-phase', { detail: { phase, checkpoint } }));
    }

    private chapterAction(action: string): void {
        if (action === 'save') {
            this.saveProgress();
            document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'save' } }));
        }
        if (action === 'load') {
            document.dispatchEvent(new CustomEvent('datang:open-rpg-menu', { detail: { tab: 'save' } }));
        }
        if (action === 'reset' && window.confirm('重新开始第一章？当前章节进度将被清除。')) {
            window.localStorage.removeItem(SAVE_KEY);
            window.localStorage.removeItem('datang-rpg-qingshi-pickups-v1');
            window.location.reload();
        }
    }

    private saveProgress(): void {
        if (typeof window === 'undefined') return;
        window.localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    }

    private load(): void {
        if (typeof window === 'undefined') return;
        try {
            const stored = window.localStorage.getItem(SAVE_KEY);
            this.save = stored ? { ...this.freshSave(), ...(JSON.parse(stored) as ChapterSave) } : this.freshSave();
            if (!this.save.mapActions) this.save.mapActions = [];
            if (!this.save.choreScores) this.save.choreScores = {};
            if (!this.save.choices) this.save.choices = {};
            this.save.chores.forEach((id) => { if (this.save.choreScores[id] === undefined) this.save.choreScores[id] = 75; });
            const legacyPickups = window.localStorage.getItem('datang-rpg-qingshi-pickups-v1');
            if (legacyPickups) {
                const ids = JSON.parse(legacyPickups) as string[];
                ids.filter((id) => PICKUP_IDS.includes(id)).forEach((id) => {
                    if (!this.save.pickups.includes(id)) this.save.pickups.push(id);
                });
            }
            this.saveProgress();
        } catch {
            this.save = this.freshSave();
            window.localStorage.removeItem(SAVE_KEY);
        }
    }

    private toast(title: string, copy: string): void {
        const element = document.getElementById('chapter-toast');
        if (!element) return;
        element.innerHTML = `<strong>${title}</strong><span>${copy}</span>`;
        element.hidden = false;
        window.setTimeout(() => { element.hidden = true; }, 3200);
    }

    private onKeyDown(event: EventKeyboard): void {
        if (document.getElementById('title-screen')?.hidden === false) return;
        if (document.getElementById('system-menu')?.hidden === false) return;
        if (this.cinematicLogOpen) {
            if (event.keyCode === KeyCode.ESCAPE) this.closeCinematicLog();
            return;
        }
        const choicePanel = document.getElementById('story-choice-panel');
        if (choicePanel && !choicePanel.hidden) {
            const optionId = event.keyCode === KeyCode.DIGIT_1 ? 'story-choice-option-1' : event.keyCode === KeyCode.DIGIT_2 ? 'story-choice-option-2' : '';
            const option = optionId ? document.getElementById(optionId) as HTMLButtonElement | null : null;
            if (option?.dataset.storyChoice && !option.disabled) this.resolveStoryChoice(option.dataset.storyChoice);
            return;
        }
        const stealth = document.getElementById('stealth-panel');
        if (stealth && !stealth.hidden) {
            if (this.stealthRiskActive && (event.keyCode === KeyCode.SPACE || event.keyCode === KeyCode.ENTER)) this.handleStealthAction();
            return;
        }
        if (this.campPanel && !this.campPanel.hidden) {
            if (event.keyCode === KeyCode.SPACE || event.keyCode === KeyCode.ENTER) this.handleCampPrimary();
            return;
        }
        if (!this.cinematic || this.cinematic.hidden) return;
        if (event.keyCode === KeyCode.SPACE || event.keyCode === KeyCode.ENTER || event.keyCode === KeyCode.KEY_E) this.advanceSequence();
    }
}
