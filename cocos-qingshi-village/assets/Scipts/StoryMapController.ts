import { _decorator, Component, EventKeyboard, input, Input, KeyCode } from 'cc';
import { PlayerController } from './PlayerController';

const { ccclass } = _decorator;

type MapId = 'camp' | 'escort' | 'forest' | 'luoyang' | 'luoyang-city' | 'wharf' | 'prison';
type Hotspot = {
    id: string;
    x: number;
    label: string;
    description: string;
    icon: string;
    portrait?: string;
    requires?: string[];
    hidden?: boolean;
    scanRadius?: number;
};
type HotspotVisualKind = 'person' | 'child' | 'horse' | 'fire' | 'cart' | 'building' | 'clue' | 'gate' | 'danger' | 'nature';
type HotspotVisual = { kind: HotspotVisualKind; image?: string };
type MapDefinition = {
    id: MapId;
    location: string;
    title: string;
    objective: string;
    startX: number;
    required: string[];
    hotspots: Hotspot[];
};

const MAPS: Record<MapId, MapDefinition> = {
    camp: {
        id: 'camp', location: '太行山驿道 · 入夜', title: '押送营地', objective: '料理营地杂务，为明日上路做准备', startX: 8, required: ['water', 'horse', 'fire', 'cart'], hotspots: [
            { id: 'water', x: 15, label: '浅泉', description: '大牛找到石缝间的浅泉，挑回两桶清水。', icon: '水' },
            { id: 'horse', x: 38, label: '驿马', description: '添上草料，焦躁的驿马渐渐安静。', icon: '马' },
            { id: 'family-fire', x: 51, label: '牛家篝火', description: '王婶用挑回的清水煮好稀粥，又把最后几块杂粮饼放在火边烘热，一家人都在等大牛坐下。', icon: '家', requires: ['water', 'fire'] },
            { id: 'worn-prayer-bead', x: 57, label: '磨损檀珠', description: '火边泥尘里压着一粒磨损檀木珠。指腹摩挲处异常光滑，还留着一缕若有若无的冷香。', icon: '珠', requires: ['fire'], hidden: true, scanRadius: 8 },
            { id: 'fire', x: 62, label: '篝火', description: '火镰擦出星火，营地终于有了暖意。', icon: '火' },
            { id: 'herb-pouch', x: 73, label: '遗落药囊', description: '草丛里压着一只捕快药囊。大牛交还药囊，留下了一份金疮药。', icon: '药', requires: ['fire'] },
            { id: 'cart', x: 84, label: '囚车', description: '大牛重新楔紧车轴。囚犯隔着木栏，一直在看他。', icon: '车' },
        ],
    },
    escort: {
        id: 'escort', location: '洛阳道 · 翌日', title: '押送同行', objective: '巡视队伍，确认上路前没有遗漏', startX: 22, required: ['zhaozhen', 'prisoner', 'cart-check', 'forest-exit'], hotspots: [
            { id: 'siblings', x: 16, label: '二虎与花丫', description: '二虎背着花丫走过泥地，嘴上嫌她重，脚下却一步也没有停。', icon: '伴', requires: ['zhaozhen'] },
            { id: 'zhaozhen', x: 35, label: '赵震', description: '“前面是片密林。照看好弟妹，别离囚车太远。”', icon: '赵' },
            { id: 'prisoner', x: 57, label: '囚车犯人', description: '囚犯抬眼看向大牛的手掌，欲言又止，最终仍没有开口。', icon: '囚' },
            { id: 'cart-check', x: 73, label: '车轴', description: '车轮沾满黄泥，昨夜修好的木楔依旧牢固。', icon: '轴' },
            { id: 'wheel-ruts', x: 84, label: '岔路车辙', description: '官道旁多出一道窄轮车辙，始终与囚车保持距离。大牛用炭灰拓下了轮印。', icon: '辙', requires: ['cart-check'] },
            { id: 'forest-exit', x: 93, label: '密林入口', description: '林中太过安静，连鸟叫都听不见。', icon: '林', requires: ['zhaozhen', 'prisoner', 'cart-check'] },
        ],
    },
    forest: {
        id: 'forest', location: '洛阳道 · 伏击之后', title: '密林追踪', objective: '沿血迹救下捕快，避开示警机关并找到花丫', startX: 8, required: ['tracks', 'catcher', 'bell-rope', 'hua', 'assassin'], hotspots: [
            { id: 'tracks', x: 17, label: '血迹与足印', description: '泥地里有两行急促脚印，其中一行拖着血迹，通向林子深处。', icon: '迹' },
            { id: 'catcher', x: 36, label: '受伤捕快', description: '捕快肩头中刀，仍指向前方：“他们在树间系了响绳……当心。”', icon: '伤', requires: ['tracks'] },
            { id: 'scout-camp', x: 46, label: '暗哨火点', description: '两名黑衣暗哨守着铜铃总绳。若不先解决他们，任何响动都会招来包抄。', icon: '哨', requires: ['catcher'] },
            { id: 'bell-rope', x: 55, label: '示警响绳', description: '大牛伏低身体，用小刀割断连着铜铃的细绳。前方无人察觉。', icon: '铃', requires: ['catcher'] },
            { id: 'black-feather', x: 65, label: '黑羽暗记', description: '树枝背面绑着一根黑羽，红线结法与黑衣客的刀穗如出一辙。', icon: '羽', requires: ['bell-rope'] },
            { id: 'grey-cloth-thread', x: 69, label: '灰衣线头', description: '荆棘尖上挂着一缕灰色衣线，沾着与檀木珠相同的冷香。它不属于任何一个黑衣客。', icon: '线', requires: ['bell-rope'], hidden: true, scanRadius: 8 },
            { id: 'hua', x: 75, label: '花丫', description: '花丫被押在老树下。她看见大牛，却死死咬住嘴唇没有出声。', icon: '花', requires: ['bell-rope'] },
            { id: 'assassin', x: 93, label: '黑衣客', description: '黑衣客察觉身后的杀气，挟住花丫转身拔刀。退路已经被封死。', icon: '杀', requires: ['hua'] },
        ],
    },
    luoyang: {
        id: 'luoyang', location: '东都洛阳 · 城门外', title: '城门如山', objective: '打听城中情况，随后进入洛阳', startX: 12, required: ['city-stele', 'traveler', 'city-gate'], hotspots: [
            { id: 'city-stele', x: 32, label: '洛阳界碑', description: '石碑上“洛阳”二字遒劲如刀。城门比二虎想象的还要高。', icon: '洛' },
            { id: 'traveler', x: 57, label: '赶脚商人', description: '“木材行在南市。你们找周掌柜，进城后沿天津桥方向走。”', icon: '商' },
            { id: 'refugees', x: 74, label: '流民母子', description: '妇人说泽州官仓明明挂着发粮牌，却一粒米也没见着。她把领粮木牌交给了大牛。', icon: '民', requires: ['traveler'] },
            { id: 'city-gate', x: 90, label: '洛阳城门', description: '牛大牛回望来路。青石村已经很远，而江湖才刚刚开始。', icon: '门', requires: ['city-stele', 'traveler'] },
        ],
    },
    'luoyang-city': {
        id: 'luoyang-city', location: '东都洛阳 · 南市', title: '初入东都', objective: '投奔周家木材行，安顿家人并寻找嵩山线索', startX: 9,
        required: ['south-market', 'wan-niang', 'timber-shop', 'zhou-qing', 'guest-room'], hotspots: [
            { id: 'south-market', x: 7, label: '南市牌楼', description: '车马与商旅挤满长街。二虎仰着头，连路都忘了看。', icon: '市' },
            { id: 'escort-bureau', x: 15, label: '威远镖局', description: '一趟运往城外灾民棚的药镖失踪。镖头只找回空车和一枚断铆钉。', icon: '镖', requires: ['south-market'] },
            { id: 'gambling-den', x: 23, label: '永乐赌坊', description: '赶车人最后在赌坊出现。赢过坐庄的骰手，或许能让目击者开口。', icon: '骰', requires: ['escort-bureau'] },
            { id: 'wine-shop', x: 31, label: '胡姬酒肆', description: '酒客议论泽州赈粮船在河阴仓换过封签，随后便没了踪影。', icon: '酒', requires: ['south-market'] },
            { id: 'wan-niang', x: 39, label: '牛婉娘', description: '远房表姑牛婉娘认出牛伯，红着眼把一家人迎进铺中。', icon: '婉', requires: ['south-market'] },
            { id: 'timber-shop', x: 47, label: '周记木行', description: '院里堆满木料。周掌柜答应先让牛家住下，也愿意给大牛找份活计。', icon: '木', requires: ['wan-niang'] },
            { id: 'smithy', x: 55, label: '陈记铁铺', description: '老铁匠能从断裂纹路判断铆钉出自哪种货车，也认得黑市惯用的补车手法。', icon: '铁', requires: ['escort-bureau'] },
            { id: 'zhou-qing', x: 63, label: '周青', description: '周青明日要去嵩山采买寺院修缮用木：“你若想打听少林武学，可以跟我同去。”', icon: '青', requires: ['timber-shop'] },
            { id: 'clinic', x: 71, label: '济生堂', description: '医师替大牛重新包扎后脑伤口，并送了一包止血散。', icon: '医', requires: ['wan-niang'] },
            { id: 'bounty-board', x: 78, label: '缉盗告示', description: '告示悬赏捉拿一伙在洛水码头倒卖赈粮的盗匪。赵震正在召集人手。', icon: '榜', requires: ['zhou-qing'] },
            { id: 'black-market', x: 85, label: '槐巷黑市', description: '证言与铆钉都指向槐巷。失踪药箱今晚就会被转卖，必须决定如何处置。', icon: '暗', requires: ['gambling-den', 'smithy'] },
            { id: 'family-courtyard', x: 91, label: '木行后院', description: '牛伯与王婶在后院铺床，二虎和花丫争着把新住处讲成一座大宅。', icon: '家', requires: ['zhou-qing'] },
            { id: 'guest-room', x: 97, label: '周家客房', description: '花丫很快睡熟。大牛把乌纹刀穗放在窗边，第一次认真思考自己的过去。', icon: '宿', requires: ['zhou-qing'] },
        ],
    },
    wharf: {
        id: 'wharf', location: '东都洛阳 · 洛水码头', title: '暗仓疑云', objective: '与赵震会合，查清赈粮车藏进了哪座仓房', startX: 10,
        required: ['zhaozhen', 'boatman', 'broken-seal', 'cart-tracks', 'warehouse'], hotspots: [
            { id: 'return-city', x: 7, label: '返回南市', description: '码头调查尚可暂缓。先回南市整顿，再来寻找赵震。', icon: '返' },
            { id: 'zhaozhen', x: 20, label: '赵震', description: '赵震压低斗笠：“两辆赈粮车午后进了码头，车出来时却轻得压不出辙。”', icon: '赵' },
            { id: 'boatman', x: 36, label: '老船工', description: '老船工认得官船吃水：“昨夜卸下的粮足有百石，天亮后西仓却只报了三十石。”', icon: '舟', requires: ['zhaozhen'] },
            { id: 'broken-seal', x: 53, label: '破损封签', description: '木箱角落粘着两层封签。上层是河阴仓新印，下面露出的却是泽州官仓旧号。', icon: '签', requires: ['boatman'] },
            { id: 'cargo-tally', x: 65, label: '脚夫牙牌', description: '废绳堆里压着一枚脚夫牙牌，背面刻着“六队、子夜、西仓”。', icon: '牌', requires: ['broken-seal'] },
            { id: 'cart-tracks', x: 77, label: '湿泥车辙', description: '两道新辙绕过明仓，直通废弃盐栈。辙宽与告示上失踪的赈粮车完全吻合。', icon: '辙', requires: ['broken-seal'] },
            { id: 'warehouse', x: 93, label: '废弃盐栈', description: '仓门内传来刀鞘碰撞声。赵震拔刀示意：倒粮的贼就在里面。', icon: '仓', requires: ['zhaozhen', 'boatman', 'broken-seal', 'cart-tracks'] },
        ],
    },
    prison: {
        id: 'prison', location: '东都洛阳 · 河南府狱', title: '空囚车', objective: '与赵震复查囚车，找出犯人如何在铁锁完好的情况下消失', startX: 8,
        required: ['zhaozhen', 'iron-lock', 'cart-floor', 'roof-scratch', 'wall-message'], hotspots: [
            { id: 'zhaozhen', x: 17, label: '赵震', description: '赵震守在院门内：“人是在换值前后消失的。锁没开，车也没破，先别急着说是鬼。”', icon: '赵' },
            { id: 'guard-roster', x: 31, label: '值夜名簿', description: '换值时有一刻钟无人守车。名簿上那名临时顶班的狱卒，墨迹与其余名字并不相同。', icon: '簿', requires: ['zhaozhen'] },
            { id: 'iron-lock', x: 45, label: '囚车铁锁', description: '锁舌内侧积灰完整，钥匙孔也没有新划痕。昨夜到现在，这把锁从未被打开。', icon: '锁', requires: ['zhaozhen'] },
            { id: 'cart-floor', x: 60, label: '车底暗槽', description: '木板接缝藏着一截极细钢丝与冷香灰。囚犯早就备好了脱缚工具，却故意留在车里。', icon: '槽', requires: ['iron-lock'] },
            { id: 'cold-incense-ash', x: 67, label: '冷香灰样', description: '暗槽边缘还压着四枚弧形浅痕，恰似一串念珠留下的印子。灰香与营地檀珠、密林衣线完全相同。', icon: '香', requires: ['cart-floor'], hidden: true, scanRadius: 8 },
            { id: 'roof-scratch', x: 75, label: '檐下刮痕', description: '囚车顶栏与屋檐瓦角各有一道新痕。有人借横梁荡上院墙，脚下没有落地足印。', icon: '痕', requires: ['cart-floor'] },
            { id: 'wall-message', x: 91, label: '木板留字', description: '灯火斜照下，车板内侧显出四个用指力刻下的小字：嵩山等你。', icon: '字', requires: ['iron-lock', 'cart-floor', 'roof-scratch'] },
        ],
    },
};

const HOTSPOT_PORTRAITS: Record<string, string> = {
    'camp:family-fire': 'portraits/wang-shen.png',
    'escort:siblings': 'portraits/er-hu.png',
    'escort:zhaozhen': 'battle/zhao-zhen-combat-v1.png',
    'escort:prisoner': 'portraits/nameless-prisoner-v1.jpg',
    'forest:hua': 'portraits/hua-ya.png',
    'luoyang-city:wan-niang': 'portraits/niu-wanniang-v1.jpg',
    'luoyang-city:zhou-qing': 'portraits/zhou-qing-v1.jpg',
    'luoyang-city:clinic': 'portraits/jishengtang-healer-v1.jpg',
    'wharf:zhaozhen': 'battle/zhao-zhen-combat-v1.png',
    'prison:zhaozhen': 'battle/zhao-zhen-combat-v1.png',
};

const HOTSPOT_KINDS: Partial<Record<string, HotspotVisualKind>> = {
    water: 'nature', horse: 'horse', 'family-fire': 'fire', 'worn-prayer-bead': 'clue', fire: 'fire', 'herb-pouch': 'clue', cart: 'cart',
    siblings: 'child', zhaozhen: 'person', prisoner: 'person', 'cart-check': 'cart', 'wheel-ruts': 'clue', 'forest-exit': 'gate',
    tracks: 'clue', catcher: 'person', 'scout-camp': 'danger', 'bell-rope': 'clue', 'black-feather': 'clue', 'grey-cloth-thread': 'clue', hua: 'child', assassin: 'danger',
    'city-stele': 'clue', traveler: 'person', refugees: 'person', 'city-gate': 'gate',
    'south-market': 'gate', 'escort-bureau': 'building', 'gambling-den': 'building', 'wine-shop': 'building',
    'wan-niang': 'person', 'timber-shop': 'building', smithy: 'building', 'zhou-qing': 'person', clinic: 'person',
    'bounty-board': 'clue', 'black-market': 'building', 'family-courtyard': 'building', 'guest-room': 'building',
    'return-city': 'gate', boatman: 'person', 'broken-seal': 'clue', 'cargo-tally': 'clue', 'cart-tracks': 'clue', warehouse: 'building',
    'guard-roster': 'clue', 'iron-lock': 'clue', 'cart-floor': 'cart', 'cold-incense-ash': 'clue', 'roof-scratch': 'clue', 'wall-message': 'clue',
};

function hotspotVisual(map: MapId, hotspot: Hotspot): HotspotVisual {
    const image = HOTSPOT_PORTRAITS[`${map}:${hotspot.id}`];
    return { kind: HOTSPOT_KINDS[hotspot.id] ?? 'nature', image };
}

@ccclass('StoryMapController')
export class StoryMapController extends Component {
    private player: PlayerController | null = null;
    private root: HTMLElement | null = null;
    private stage: HTMLElement | null = null;
    private playerElement: HTMLElement | null = null;
    private activeMap: MapDefinition | null = null;
    private readonly completed = new Set<string>();
    private readonly pressed = new Set<KeyCode>();
    private playerX = 50;
    private nearest: Hotspot | null = null;
    private bound = false;
    private lastDirection: 'left' | 'right' = 'right';
    private forestAlert = 0;
    private forestAlertCooldown = 0;
    private scanCooldown = false;

    public configure(player: PlayerController): void {
        this.player = player;
        this.bindDom();
    }

    onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    update(deltaTime: number): void {
        if (document.getElementById('title-screen')?.hidden === false || document.getElementById('system-menu')?.hidden === false) { this.pressed.clear(); return; }
        if (!this.activeMap || !this.root || this.root.hidden) return;
        const cinematic = document.getElementById('chapter-cinematic');
        const shop = document.getElementById('shop-panel');
        const rpgMenu = document.getElementById('rpg-menu');
        const camp = document.getElementById('camp-panel');
        const stealth = document.getElementById('stealth-panel');
        const storyChoice = document.getElementById('story-choice-panel');
        const gambling = document.getElementById('market-gambling-panel');
        if ((cinematic && !cinematic.hidden) || (shop && !shop.hidden) || (rpgMenu && !rpgMenu.hidden) || (camp && !camp.hidden) || (stealth && !stealth.hidden) || (storyChoice && !storyChoice.hidden) || (gambling && !gambling.hidden)) { this.pressed.clear(); return; }
        let direction = 0;
        if (this.pressed.has(KeyCode.KEY_A) || this.pressed.has(KeyCode.ARROW_LEFT)) direction -= 1;
        if (this.pressed.has(KeyCode.KEY_D) || this.pressed.has(KeyCode.ARROW_RIGHT)) direction += 1;
        if (direction !== 0) {
            this.playerX = Math.max(5, Math.min(96, this.playerX + direction * deltaTime * 15));
            this.lastDirection = direction < 0 ? 'left' : 'right';
        }
        this.forestAlertCooldown = Math.max(0, this.forestAlertCooldown - deltaTime);
        if (this.activeMap.id === 'forest') {
            if (this.completed.has('bell-rope')) this.setForestAlert(0, false);
            else if (direction !== 0 && this.playerX >= 43 && this.playerX <= 72) this.setForestAlert(this.forestAlert + deltaTime * 19, true);
            else this.setForestAlert(this.forestAlert - deltaTime * 4, false);
        }
        this.renderPlayer(direction !== 0);
        this.updateNearest();
    }

    private bindDom(): void {
        if (this.bound || typeof document === 'undefined') return;
        this.bound = true;
        this.root = document.getElementById('story-map');
        this.stage = document.getElementById('story-map-stage');
        this.playerElement = document.getElementById('story-map-player');
        document.addEventListener('datang:show-story-map', (event) => {
            const detail = (event as CustomEvent).detail as { map?: MapId; completed?: string[] };
            if (detail.map) this.show(detail.map, detail.completed ?? []);
        });
        document.addEventListener('datang:hide-story-map', () => this.hide());
        document.addEventListener('datang:story-map-mark-complete', (event) => {
            const detail = (event as CustomEvent).detail as { map?: MapId; action?: string; message?: string };
            if (detail.map && detail.action) this.markComplete(detail.map, detail.action, detail.message);
        });
        document.addEventListener('datang:forest-raise-alert', (event) => {
            const detail = (event as CustomEvent).detail as { amount?: number };
            if (this.activeMap?.id === 'forest') this.setForestAlert(this.forestAlert + (detail.amount ?? 0), true);
        });
        document.getElementById('story-map-scan')?.addEventListener('click', () => this.scanNearby());
        this.stage?.addEventListener('click', (event) => {
            const cinematic = document.getElementById('chapter-cinematic');
            const shop = document.getElementById('shop-panel');
            const rpgMenu = document.getElementById('rpg-menu');
            const camp = document.getElementById('camp-panel');
            const stealth = document.getElementById('stealth-panel');
            const storyChoice = document.getElementById('story-choice-panel');
            const gambling = document.getElementById('market-gambling-panel');
            if ((cinematic && !cinematic.hidden) || (shop && !shop.hidden) || (rpgMenu && !rpgMenu.hidden) || (camp && !camp.hidden) || (stealth && !stealth.hidden) || (storyChoice && !storyChoice.hidden) || (gambling && !gambling.hidden)) return;
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-hotspot]');
            if (!target?.dataset.hotspot || !this.activeMap) return;
            const hotspot = this.activeMap.hotspots.find((entry) => entry.id === target.dataset.hotspot);
            if (hotspot) {
                if (this.activeMap.id === 'forest' && !this.completed.has('bell-rope') && hotspot.x >= 43) {
                    const detected = this.setForestAlert(this.forestAlert + Math.min(18, Math.abs(hotspot.x - this.playerX) * .45), true);
                    if (detected) return;
                }
                this.playerX = hotspot.x; this.renderPlayer(false); this.interact(hotspot);
            }
        });
    }

    private show(id: MapId, completed: string[]): void {
        if (!this.root || !this.stage) return;
        this.activeMap = MAPS[id];
        this.completed.clear();
        completed.forEach((entry) => this.completed.add(entry.replace(`${id}:`, '')));
        this.playerX = this.activeMap.startX;
        this.forestAlert = 0;
        this.forestAlertCooldown = 0;
        this.player?.setInputActive(false);
        this.root.hidden = false;
        this.root.dataset.map = id;
        const location = document.getElementById('story-map-location'); if (location) location.textContent = this.activeMap.location;
        const title = document.getElementById('story-map-title'); if (title) title.textContent = this.activeMap.title;
        const objective = document.getElementById('story-map-objective'); if (objective) objective.textContent = this.activeMap.objective;
        this.renderHotspots();
        this.renderPlayer(false);
        this.updateProgress();
        this.updateForestAlertHud();
        const openingLogs: Record<MapId, string> = {
            camp: '夜色降临。先把营地安顿下来。',
            escort: '队伍即将穿过密林。四处看看，再继续上路。',
            forest: '身后的伏击仍未结束。循着血迹前进，千万别惊动暗哨。',
            luoyang: '洛阳城门就在眼前，牛家终于走出了泽州。',
            'luoyang-city': '南市人声鼎沸。先找到牛婉娘与周家木材行。',
            wharf: '暮色压住洛水。码头脚夫陆续散去，赵震正在旧栈桥边等候。',
            prison: '子夜已过。府狱院中只剩灯笼摇晃，空囚车停在石墙下。',
        };
        this.setLog(openingLogs[id]);
    }

    private hide(): void {
        this.pressed.clear();
        this.activeMap = null;
        this.nearest = null;
        if (this.root) this.root.hidden = true;
        const prompt = document.getElementById('story-map-prompt'); if (prompt) prompt.hidden = true;
    }

    private renderHotspots(): void {
        if (!this.stage || !this.activeMap) return;
        this.stage.querySelectorAll('[data-hotspot]').forEach((element) => element.remove());
        this.activeMap.hotspots.forEach((hotspot) => {
            if (hotspot.hidden && !this.completed.has(hotspot.id)) return;
            const element = document.createElement('button');
            const visual = hotspotVisual(this.activeMap!.id, hotspot);
            element.type = 'button';
            element.className = `story-hotspot${this.completed.has(hotspot.id) ? ' done' : ''}`;
            element.dataset.hotspot = hotspot.id;
            element.dataset.visual = visual.kind;
            element.style.left = `${hotspot.x}%`;
            const sceneVisual = visual.image
                ? `<span class="hotspot-figure"><img src="${visual.image}" alt="" draggable="false"></span>`
                : '<span class="hotspot-prop" aria-hidden="true"><b></b></span>';
            element.innerHTML = `${sceneVisual}<span class="hotspot-caption"><i>${hotspot.icon}</i><strong>${hotspot.label}</strong><small>${this.completed.has(hotspot.id) ? '已完成' : '可互动'}</small></span>`;
            this.stage?.appendChild(element);
        });
    }

    private renderPlayer(walking: boolean): void {
        if (!this.playerElement) return;
        this.playerElement.style.left = `${this.playerX}%`;
        this.playerElement.classList.toggle('walking', walking);
        this.playerElement.classList.toggle('facing-left', this.lastDirection === 'left');
    }

    private updateNearest(): void {
        if (!this.activeMap) return;
        const nearest = this.activeMap.hotspots
            .filter((hotspot) => !hotspot.hidden || this.completed.has(hotspot.id))
            .map((hotspot) => ({ hotspot, distance: Math.abs(hotspot.x - this.playerX) }))
            .sort((a, b) => a.distance - b.distance)[0];
        this.nearest = nearest && nearest.distance <= 6 ? nearest.hotspot : null;
        const prompt = document.getElementById('story-map-prompt');
        const text = document.getElementById('story-map-prompt-text');
        if (prompt) prompt.hidden = !this.nearest;
        if (text && this.nearest) text.textContent = this.completed.has(this.nearest.id) ? `查看 ${this.nearest.label}` : `互动 ${this.nearest.label}`;
        this.stage?.querySelectorAll<HTMLElement>('[data-hotspot]').forEach((element) => element.classList.toggle('near', element.dataset.hotspot === this.nearest?.id));
    }

    private interact(hotspot: Hotspot): void {
        if (!this.activeMap) return;
        const mapId = this.activeMap.id;
        const unmet = hotspot.requires?.filter((id) => !this.completed.has(id)) ?? [];
        if (unmet.length) {
            this.setLog('还有事情没有确认，现在不能继续前进。');
            this.pulse(hotspot.id, true);
            return;
        }
        const firstCompletion = !this.completed.has(hotspot.id);
        const deferredAction = firstCompletion && (
            (this.activeMap.id === 'camp' && this.activeMap.required.includes(hotspot.id))
            || (this.activeMap.id === 'forest' && hotspot.id === 'bell-rope')
            || (this.activeMap.id === 'forest' && hotspot.id === 'scout-camp')
            || (this.activeMap.id === 'luoyang-city' && hotspot.id === 'guest-room')
            || (this.activeMap.id === 'luoyang-city' && hotspot.id === 'gambling-den')
            || (this.activeMap.id === 'luoyang-city' && hotspot.id === 'black-market')
            || (this.activeMap.id === 'prison' && hotspot.id === 'wall-message')
        );
        if (deferredAction) {
            this.setLog(`开始${hotspot.label}。完成操作后才会记录进度。`);
            this.pulse(hotspot.id, false);
            document.dispatchEvent(new CustomEvent('datang:story-map-action', { detail: { map: mapId, action: hotspot.id } }));
            document.dispatchEvent(new CustomEvent('datang:story-map-interaction', { detail: { map: mapId, action: hotspot.id, firstCompletion: true } }));
            return;
        }
        this.completed.add(hotspot.id);
        this.setLog(hotspot.description);
        this.pulse(hotspot.id, false);
        this.renderHotspots();
        this.updateProgress();
        if (firstCompletion) document.dispatchEvent(new CustomEvent('datang:story-map-action', { detail: { map: mapId, action: hotspot.id } }));
        document.dispatchEvent(new CustomEvent('datang:story-map-interaction', { detail: { map: mapId, action: hotspot.id, firstCompletion } }));
        if (!this.activeMap || this.activeMap.id !== mapId) return;
        // 只有首次完成最后一个必做目标才能切换地图。
        // 否则在读档后补做支线会重复派发 complete，打断当前剧情演出。
        if (firstCompletion && this.activeMap.required.includes(hotspot.id) && this.activeMap.required.every((id) => this.completed.has(id))) {
            const map = this.activeMap.id;
            window.setTimeout(() => document.dispatchEvent(new CustomEvent('datang:story-map-complete', { detail: { map } })), 700);
        }
    }

    private scanNearby(): void {
        if (!this.activeMap || !this.stage || this.scanCooldown) return;
        const hidden = this.activeMap.hotspots
            .filter((hotspot) => hotspot.hidden && !this.completed.has(hotspot.id))
            .filter((hotspot) => (hotspot.requires ?? []).every((id) => this.completed.has(id)))
            .map((hotspot) => ({ hotspot, distance: Math.abs(hotspot.x - this.playerX) }))
            .filter(({ hotspot, distance }) => distance <= (hotspot.scanRadius ?? 7))
            .sort((a, b) => a.distance - b.distance)[0]?.hotspot;

        this.scanCooldown = true;
        this.stage.style.setProperty('--scan-x', `${this.playerX}%`);
        this.stage.classList.remove('scanning');
        void this.stage.offsetWidth;
        this.stage.classList.add('scanning');
        document.getElementById('story-map-scan')?.classList.add('active');
        window.setTimeout(() => {
            this.scanCooldown = false;
            this.stage?.classList.remove('scanning');
            document.getElementById('story-map-scan')?.classList.remove('active');
        }, 720);

        if (!hidden) {
            const miss = this.activeMap.id === 'forest'
                ? '大牛屏息细看，附近只有风动枯叶，没有发现新的痕迹。'
                : '大牛俯身细察，附近暂时没有值得留意的东西。';
            this.setLog(`细察 · ${miss}`);
            return;
        }

        const mapId = this.activeMap.id;
        this.completed.add(hidden.id);
        this.setLog(`细察发现 · ${hidden.description}`);
        this.renderHotspots();
        this.updateNearest();
        this.pulse(hidden.id, false);
        document.dispatchEvent(new CustomEvent('datang:story-map-action', { detail: { map: mapId, action: hidden.id } }));
        document.dispatchEvent(new CustomEvent('datang:story-map-interaction', { detail: { map: mapId, action: hidden.id, firstCompletion: true } }));
    }

    private markComplete(map: MapId, action: string, message?: string): void {
        if (!this.activeMap || this.activeMap.id !== map || this.completed.has(action)) return;
        const hotspot = this.activeMap.hotspots.find((entry) => entry.id === action);
        if (!hotspot) return;
        this.completed.add(action);
        if (map === 'forest' && action === 'bell-rope') this.setForestAlert(0, false);
        this.updateForestAlertHud();
        this.setLog(message ?? hotspot.description);
        this.pulse(action, false);
        this.renderHotspots();
        this.updateProgress();
        if (this.activeMap.required.includes(action) && this.activeMap.required.every((id) => this.completed.has(id))) {
            const completedMap = this.activeMap.id;
            window.setTimeout(() => document.dispatchEvent(new CustomEvent('datang:story-map-complete', { detail: { map: completedMap } })), 700);
        }
    }

    private pulse(id: string, blocked: boolean): void {
        const target = this.stage?.querySelector<HTMLElement>(`[data-hotspot="${id}"]`);
        if (!target) return;
        target.classList.add(blocked ? 'blocked' : 'activated');
        window.setTimeout(() => target.classList.remove('blocked', 'activated'), 500);
    }

    private updateProgress(): void {
        if (!this.activeMap) return;
        const finished = this.activeMap.required.filter((id) => this.completed.has(id)).length;
        const progress = document.getElementById('story-map-progress'); if (progress) progress.textContent = `${finished} / ${this.activeMap.required.length}`;
    }

    private setForestAlert(value: number, allowFailure: boolean): boolean {
        const next = Math.max(0, Math.min(100, value));
        if (Math.abs(next - this.forestAlert) < .15) return false;
        this.forestAlert = next;
        this.updateForestAlertHud();
        if (!allowFailure || this.forestAlert < 100 || this.forestAlertCooldown > 0 || this.activeMap?.id !== 'forest') return false;
        this.forestAlert = 35;
        this.forestAlertCooldown = 4;
        this.playerX = 36;
        this.pressed.clear();
        this.renderPlayer(false);
        this.updateForestAlertHud();
        this.setLog('铜铃骤响！黑衣人循声逼近，赵震掩护大牛退回受伤捕快处。');
        document.dispatchEvent(new CustomEvent('datang:forest-alert', { detail: { alert: 100 } }));
        return true;
    }

    private updateForestAlertHud(): void {
        const root = document.getElementById('forest-alert');
        const bar = document.getElementById('forest-alert-bar');
        const copy = document.getElementById('forest-alert-copy');
        if (!root) return;
        const visible = this.activeMap?.id === 'forest';
        root.hidden = !visible;
        if (!visible) return;
        if (bar) bar.style.width = `${this.completed.has('bell-rope') ? 0 : this.forestAlert}%`;
        if (copy) copy.textContent = this.completed.has('bell-rope') ? '响绳已断' : this.forestAlert >= 75 ? '危险' : this.forestAlert >= 40 ? '警觉' : '隐蔽';
        root.dataset.level = this.completed.has('bell-rope') ? 'clear' : this.forestAlert >= 75 ? 'danger' : this.forestAlert >= 40 ? 'warn' : 'safe';
    }

    private setLog(message: string): void {
        const log = document.getElementById('story-map-log'); if (log) log.textContent = message;
    }

    private onKeyDown(event: EventKeyboard): void {
        if (document.getElementById('title-screen')?.hidden === false) return;
        if (document.getElementById('system-menu')?.hidden === false) return;
        if (!this.activeMap || !this.root || this.root.hidden) return;
        const cinematic = document.getElementById('chapter-cinematic');
        const shop = document.getElementById('shop-panel');
        const rpgMenu = document.getElementById('rpg-menu');
        const camp = document.getElementById('camp-panel');
        const stealth = document.getElementById('stealth-panel');
        const storyChoice = document.getElementById('story-choice-panel');
        if ((cinematic && !cinematic.hidden) || (shop && !shop.hidden) || (rpgMenu && !rpgMenu.hidden) || (camp && !camp.hidden) || (stealth && !stealth.hidden) || (storyChoice && !storyChoice.hidden)) return;
        if (event.keyCode === KeyCode.KEY_Q) {
            this.scanNearby();
            return;
        }
        this.pressed.add(event.keyCode);
        if ((event.keyCode === KeyCode.KEY_E || event.keyCode === KeyCode.SPACE || event.keyCode === KeyCode.ENTER) && this.nearest) this.interact(this.nearest);
    }

    private onKeyUp(event: EventKeyboard): void {
        this.pressed.delete(event.keyCode);
    }
}
