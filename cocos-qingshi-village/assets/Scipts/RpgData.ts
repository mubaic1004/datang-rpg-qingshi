export type ItemCategory = 'consumable' | 'equipment' | 'key' | 'material';
export type EquipmentSlot = 'weapon' | 'body' | 'legs' | 'accessory';
export type EquipmentTraitId = 'steady-strike' | 'padded-guard' | 'sure-footing' | 'swift-step' | 'medicine-sense' | 'herbal-ward' | 'brace-defense' | 'threaded-force';
export type BattleSpoilScenario = 'patrol' | 'bounty';
export type BattleSpoilChoice = 'investigate' | 'aid' | 'evidence' | 'relief';

export type ItemDefinition = {
    id: string;
    name: string;
    category: ItemCategory;
    description: string;
    slot?: EquipmentSlot;
    attack?: number;
    defense?: number;
    speed?: number;
    heal?: number;
    trait?: EquipmentTraitId;
};

export type SkillRecord = {
    id: string;
    name: string;
    level: number;
    mastery: number;
    unlocked: boolean;
    description: string;
};

export type JourneyRelicRecord = {
    level: number;
    mastery: number;
};

export type JourneyRelicDefinition = {
    id: string;
    itemId: string;
    name: string;
    mark: string;
    source: string;
    description: string;
    effect: string;
};

export type InnerArtRecord = {
    level: number;
    mastery: number;
};

export type InnerArtDefinition = {
    id: string;
    name: string;
    mark: string;
    source: string;
    description: string;
    effect: string;
};

export type BestiaryRecord = {
    seen: number;
    defeated: number;
};

export type CraftingRecipe = {
    id: string;
    name: string;
    discipline: string;
    description: string;
    output: { id: string; quantity: number };
    ingredients: Array<{ id: string; quantity: number }>;
    milestones: string[];
    hint: string;
};

export type RpgProfile = {
    version: 1;
    level: number;
    experience: number;
    nextExperience: number;
    hp: number;
    maxHp: number;
    qi: number;
    maxQi: number;
    baseAttack: number;
    baseDefense: number;
    baseSpeed: number;
    money: number;
    inventory: Record<string, number>;
    equipment: Record<EquipmentSlot, string | null>;
    refinement: Record<string, number>;
    skills: SkillRecord[];
    relics: Record<string, JourneyRelicRecord>;
    equippedRelic: string | null;
    innerArts: Record<string, InnerArtRecord>;
    equippedInnerArt: string | null;
    bonds: Record<string, number>;
    bestiary: Record<string, BestiaryRecord>;
    crafting: Record<string, number>;
    milestones: string[];
    playSeconds: number;
    updatedAt: string;
};

export type SaveSlot = {
    slot: number;
    savedAt: string;
    checkpoint: string;
    level: number;
    playSeconds: number;
    profile: string;
    chapter: string | null;
    pickups: string | null;
};

export const PROFILE_KEY = 'datang-rpg-profile-v1';
export const SAVE_SLOTS_KEY = 'datang-rpg-save-slots-v1';

export const JOURNEY_RELICS: JourneyRelicDefinition[] = [
    { id: 'flint-spark', itemId: 'flint-stone', name: '火镰照眼', mark: '火', source: '青石村 · 牛家行囊', description: '大牛把磨亮的火镰石扣在掌中，击出一蓬近身火星。', effect: '攻击敌方全体，削减行动值并造成一回合破势。' },
    { id: 'black-whistle', itemId: 'black-signal-whistle', name: '黑竹乱讯', mark: '哨', source: '洛阳道 · 黑衣暗哨', description: '反用暗哨传讯节拍，令林中同伙误判号令。', effect: '大幅推迟敌方全体行动，等级越高效果越强。' },
    { id: 'river-pebble', itemId: 'river-pebble', name: '归心石', mark: '心', source: '第一章终章 · 花丫所赠', description: '花丫一路攥在手心的河石，危急时能让大牛想起仍在等他的家人。', effect: '恢复体力并清除流血、迟滞；每场战斗一次。' },
];

export const INNER_ARTS: InnerArtDefinition[] = [
    { id: 'steadfast-breath', name: '守拙息', mark: '守', source: '青石村 · 牛伯所授', description: '牛伯教大牛挑担时稳住腰腹的土法吐纳，虽不精妙，却最能守住一口气。', effect: '每场战斗首次受伤时减轻伤害；境界越高，减伤越多。' },
    { id: 'catcher-rhythm', name: '缉风诀', mark: '疾', source: '山道演练 · 赵震点拨', description: '赵震把追凶时调匀步息的法门拆成几句口诀，讲究先看肩胯，再抢半步。', effect: '提高开场行动值；每次攻击额外压低目标行动值。' },
    { id: 'formless-heart', name: '无相心印', mark: '空', source: '雪山旧梦 · 大悲无相', description: '梦中那句“大悲无相”留下的一点心念。意先于掌，气不滞于形。', effect: '降低牛大牛所有武学的真气消耗，并增强大悲掌威力。' },
];

export const EQUIPMENT_TRAITS: Record<EquipmentTraitId, { name: string; description: string }> = {
    'steady-strike': { name: '顺手', description: '普通攻击额外造成 6 点伤害。' },
    'padded-guard': { name: '护心', description: '每场战斗首次受伤时再减轻 20% 伤害。' },
    'sure-footing': { name: '扎脚', description: '每场战斗首次受到迟滞时将其抵消。' },
    'swift-step': { name: '疾行', description: '进入战斗时行动值提高 12。' },
    'medicine-sense': { name: '识药', description: '战斗中使用恢复药品时药效提高 20%。' },
    'herbal-ward': { name: '辟秽', description: '每场战斗首次受到流血时将其抵消。' },
    'brace-defense': { name: '架臂', description: '防御时进一步降低所受伤害。' },
    'threaded-force': { name: '缠劲', description: '武学攻击额外造成 8 点伤害。' },
};

export const ITEM_DEFINITIONS: Record<string, ItemDefinition> = {
    'dried-rations': { id: 'dried-rations', name: '干粮包', category: 'key', description: '王婶包好的杂粮饼，是牛家前往洛阳的口粮。' },
    'flint-stone': { id: 'flint-stone', name: '火镰石', category: 'key', description: '边缘磨得发亮，露宿时可用于生火。' },
    'village-relief-register': { id: 'village-relief-register', name: '青石村赈籍抄页', category: 'key', description: '青石村赈济旧榜上快要脱落的一页。牛家五口都在名册中，领粮栏却始终空白，页角留着泽州官仓字号。' },
    'healing-herb': { id: 'healing-herb', name: '金疮草', category: 'consumable', description: '常见的外伤药，使用后恢复 64 点体力。', heal: 64 },
    'field-salve': { id: 'field-salve', name: '山行止血散', category: 'consumable', description: '将山艾草捣碎焙干制成的止血药，使用后恢复 96 点体力。', heal: 96 },
    'cloth-greaves': { id: 'cloth-greaves', name: '粗布绑腿', category: 'equipment', description: '山民常用的耐磨绑腿，略微提升防御和身法。', slot: 'legs', defense: 3, speed: 1, trait: 'sure-footing' },
    'wooden-staff': { id: 'wooden-staff', name: '榆木短棍', category: 'equipment', description: '硬木削成的短棍，胜在结实顺手。', slot: 'weapon', attack: 4, trait: 'steady-strike' },
    'padded-jacket': { id: 'padded-jacket', name: '夹絮短衣', category: 'equipment', description: '木行脚夫常穿的夹絮短衣，能抵御拳脚与擦伤。', slot: 'body', defense: 5, trait: 'padded-guard' },
    'wood-charm': { id: 'wood-charm', name: '枣木护符', category: 'equipment', description: '周记木行用边角料刻成的护符，轻便而坚实。', slot: 'accessory', defense: 2, speed: 1, trait: 'medicine-sense' },
    'herbal-sachet': { id: 'herbal-sachet', name: '辟瘟香囊', category: 'equipment', description: '济生堂调配的药香，可定神驱虫，便于赶路。', slot: 'accessory', defense: 1, speed: 2, trait: 'herbal-ward' },
    'wooden-armguard': { id: 'wooden-armguard', name: '硬木护臂', category: 'equipment', description: '木行边角料削薄后以麻绳扎成，能护住小臂要害。', slot: 'accessory', defense: 3, trait: 'brace-defense' },
    'black-thread-bracer': { id: 'black-thread-bracer', name: '乌纹护腕', category: 'equipment', description: '拆解刀穗的韧线，与薄木甲片交错编成的护腕。', slot: 'accessory', attack: 2, defense: 2, speed: 1, trait: 'threaded-force' },
    'traveler-boots': { id: 'traveler-boots', name: '千层底快靴', category: 'equipment', description: '南市脚夫偏爱的软底靴，走长路不易磨脚。', slot: 'legs', defense: 2, speed: 3, trait: 'swift-step' },
    'millet-wine': { id: 'millet-wine', name: '温黄酒', category: 'consumable', description: '胡姬酒肆的低度黄酒，使用后恢复 36 点体力。', heal: 36 },
    'river-pebble': { id: 'river-pebble', name: '花丫的石子', category: 'key', description: '花丫一路带着的漂亮石子。握在手里有一点温热。' },
    'black-tassel': { id: 'black-tassel', name: '乌纹刀穗', category: 'material', description: '从黑衣客短刀上落下的刀穗，暗纹像是某种组织记号。' },
    'wild-mugwort': { id: 'wild-mugwort', name: '山艾草', category: 'material', description: '太行山道常见药草，晒干捣碎后可以止血消肿。' },
    'hardwood-offcut': { id: 'hardwood-offcut', name: '硬木边角料', category: 'material', description: '周记木行裁料剩下的枣木与榆木薄片，仍可制成小件护具。' },
    'tempering-iron-sand': { id: 'tempering-iron-sand', name: '淬火铁砂', category: 'material', description: '陈记铁铺筛出的细铁砂。混入炉泥后能稳住火候，是精炼兵刃与护具的辅料。' },
    'wheel-track-rubbing': { id: 'wheel-track-rubbing', name: '异样车辙拓记', category: 'key', description: '押送路旁发现的窄轮车辙，尺寸不像官府囚车，似乎有人一路尾随。' },
    'black-feather-token': { id: 'black-feather-token', name: '墨羽暗记', category: 'material', description: '系在密林树枝上的黑羽，羽根缠着极细红线，是劫囚者留下的引路记号。' },
    'worn-prayer-bead': { id: 'worn-prayer-bead', name: '磨损檀木珠', category: 'key', description: '营地火边拾到的旧檀木珠，磨损位置像被人长年捻在指间，残留一缕清冷香气。' },
    'grey-cloth-thread': { id: 'grey-cloth-thread', name: '灰衣线头', category: 'key', description: '密林荆棘上挂下的灰色衣线，不属于黑衣客，却与旧檀木珠带着相同冷香。' },
    'cold-incense-ash': { id: 'cold-incense-ash', name: '冷香灰样', category: 'key', description: '从囚车暗槽取下的香灰样本，灰中留有念珠般的弧形压痕，可与营地和密林线索互相印证。' },
    'relief-wood-token': { id: 'relief-wood-token', name: '赈粮木牌', category: 'key', description: '洛阳城外流民交给大牛的木牌，背面刻着本应发粮的泽州官仓字号。' },
    'grain-ledger-scrap': { id: 'grain-ledger-scrap', name: '赈粮残账', category: 'key', description: '从洛水盗粮贼身上搜出的半页账册，记着河阴仓、漕船和几个被涂黑的官名。' },
    'prisoner-message-rubbing': { id: 'prisoner-message-rubbing', name: '囚车留字拓片', category: 'key', description: '从空囚车木板上拓下的“嵩山等你”四字。运笔生涩，指力却深透木纹。' },
    'zhou-travel-token': { id: 'zhou-travel-token', name: '周家路引', category: 'key', description: '周掌柜写给嵩山木场的商行路引。持此物可随周青出入河南府各处木行。' },
    'broken-wagon-rivet': { id: 'broken-wagon-rivet', name: '断裂车铆', category: 'key', description: '失踪药镖空车上掉落的铆钉。断口沾有槐巷黑市修车常用的青灰焊砂。' },
    'gambling-witness-note': { id: 'gambling-witness-note', name: '赌坊证言', category: 'key', description: '赌坊杂役画下的车路：药镖没有出城，而是在暮鼓后转进了槐巷。' },
    'medicine-crate-seal': { id: 'medicine-crate-seal', name: '药箱火漆', category: 'key', description: '从槐巷追回的药箱封漆，印记属于威远镖局，也证明黑市在倒卖赈灾药材。' },
    'market-cloth-button': { id: 'market-cloth-button', name: '平安结旧布扣', category: 'key', description: '南市走失孩童的母亲缝下的旧布扣。东西不值钱，却是逃荒路上仍愿意回报善意的人留下的谢礼。' },
    'warehouse-notice-draft': { id: 'warehouse-notice-draft', name: '河阴仓榜底稿', category: 'key', description: '南市抄手废弃的仓榜底稿。被涂改前的旧仓号与泽州赈粮木牌刻痕一致，说明河阴仓号曾被人为重描。' },
    'timber-origin-rubbing': { id: 'timber-origin-rubbing', name: '木料产记拓片', category: 'key', description: '从周记木行旧料端面拓下的产地烙记。官用木料与漕仓货物一样都有可追溯字号，刮掉烙记往往意味着有人想抹去来路。' },
    'relief-filing-receipt': { id: 'relief-filing-receipt', name: '三司呈文凭据', category: 'key', description: '河南府、洛阳县与赈济署分别留下的收文凭据。三处文号互相钩稽，让赈粮木牌难以被悄悄销毁。' },
    'heyin-transfer-copy': { id: 'heyin-transfer-copy', name: '河阴转运抄号', category: 'key', description: '酒胡姬从漕工原纸上抄下的船号、仓号与七十石亏空。它把泽州木牌与河阴西仓直接连在了一起。' },
    'black-signal-whistle': { id: 'black-signal-whistle', name: '黑竹传讯哨', category: 'key', description: '黑衣暗哨用来联络林中同伴的短哨。哨身刻着与墨羽红线相同的三道斜纹，证明劫囚者拥有严密的警戒分工。' },
};

export const CRAFTING_RECIPES: CraftingRecipe[] = [
    { id: 'field-salve', name: '山行止血散', discipline: '药作', description: '将山艾草焙干捣末，制成一包便于战斗中使用的止血散。', output: { id: 'field-salve', quantity: 1 }, ingredients: [{ id: 'wild-mugwort', quantity: 2 }], milestones: ['camp-lost-pouch'], hint: '在押送营地找回捕快遗落的药囊。' },
    { id: 'wooden-armguard', name: '硬木护臂', discipline: '木作', description: '挑选顺纹薄木，以麻绳扎牢，制成朴素但可靠的护臂。', output: { id: 'wooden-armguard', quantity: 1 }, ingredients: [{ id: 'hardwood-offcut', quantity: 2 }], milestones: ['timber-workshop'], hint: '到洛阳南市拜访周记木行。' },
    { id: 'herbal-sachet', name: '辟瘟香囊', discipline: '药作', description: '把山艾草装入削空的木壳，药香醒神，也能避开林中毒虫。', output: { id: 'herbal-sachet', quantity: 1 }, ingredients: [{ id: 'wild-mugwort', quantity: 1 }, { id: 'hardwood-offcut', quantity: 1 }], milestones: ['luoyang-clinic', 'timber-workshop'], hint: '分别请教济生堂医者与周记木行。' },
    { id: 'black-thread-bracer', name: '乌纹护腕', discipline: '巧作', description: '先记下刀穗织法，再拆线缠住薄木甲片，兼顾发力与防护。', output: { id: 'black-thread-bracer', quantity: 1 }, ingredients: [{ id: 'black-tassel', quantity: 1 }, { id: 'hardwood-offcut', quantity: 1 }], milestones: ['black-tassel-clue', 'timber-workshop'], hint: '取得乌纹刀穗，并在木行找到合用薄木。' },
];

const freshProfile = (): RpgProfile => ({
    version: 1,
    level: 1,
    experience: 0,
    nextExperience: 80,
    hp: 168,
    maxHp: 168,
    qi: 36,
    maxQi: 36,
    baseAttack: 36,
    baseDefense: 13,
    baseSpeed: 39,
    money: 12,
    inventory: { 'healing-herb': 2 },
    equipment: { weapon: null, body: null, legs: null, accessory: null },
    refinement: {},
    skills: [
        { id: 'farmers-fist', name: '庄稼把式', level: 1, mastery: 0, unlocked: true, description: '牛伯教的防身拳脚，招式朴实，重在腰腿发力。' },
        { id: 'shoulder-pole-sweep', name: '横担扫', level: 1, mastery: 0, unlocked: false, description: '从挑水、喂马与修车劳作中悟出的横扫架势。借长物发力，可同时压住数名敌人。' },
        { id: 'catcher-step', name: '捕风步', level: 1, mastery: 0, unlocked: false, description: '赵震在演练后传授的短促步法。贴身抢位，能明显推迟敌人的下一次行动。' },
        { id: 'great-compassion-palm', name: '大悲掌（残）', level: 1, mastery: 0, unlocked: false, description: '梦中老僧所授残式。掌无定形，心念先于招式。' },
    ],
    relics: {},
    equippedRelic: null,
    innerArts: { 'steadfast-breath': { level: 1, mastery: 0 } },
    equippedInnerArt: 'steadfast-breath',
    bonds: { 'niu-bo': 2, 'wang-shen': 2, 'er-hu': 2, 'hua-ya': 2, 'zhao-zhen': 0, 'zhou-qing': 0 },
    bestiary: {},
    crafting: {},
    milestones: [],
    playSeconds: 0,
    updatedAt: new Date().toISOString(),
});

const storage = (): Storage | null => typeof window === 'undefined' ? null : window.localStorage;

function syncJourneyRelics(profile: RpgProfile): void {
    JOURNEY_RELICS.forEach((definition) => {
        if ((profile.inventory[definition.itemId] ?? 0) <= 0 || profile.relics[definition.id]) return;
        profile.relics[definition.id] = { level: 1, mastery: 0 };
    });
    if (profile.equippedRelic && !profile.relics[profile.equippedRelic]) profile.equippedRelic = null;
    profile.equippedRelic ??= JOURNEY_RELICS.find((definition) => Boolean(profile.relics[definition.id]))?.id ?? null;
}

function syncInnerArts(profile: RpgProfile): void {
    profile.innerArts['steadfast-breath'] ??= { level: 1, mastery: 0 };
    if (profile.skills.some((skill) => skill.id === 'catcher-step' && skill.unlocked)) profile.innerArts['catcher-rhythm'] ??= { level: 1, mastery: 0 };
    if (profile.skills.some((skill) => skill.id === 'great-compassion-palm' && skill.unlocked)) profile.innerArts['formless-heart'] ??= { level: 1, mastery: 0 };
    if (profile.equippedInnerArt && !profile.innerArts[profile.equippedInnerArt]) profile.equippedInnerArt = null;
    profile.equippedInnerArt ??= INNER_ARTS.find((definition) => Boolean(profile.innerArts[definition.id]))?.id ?? null;
}

export function equipJourneyRelic(id: string): RpgProfile {
    const profile = loadRpgProfile();
    if (!JOURNEY_RELICS.some((definition) => definition.id === id) || !profile.relics[id]) return profile;
    profile.equippedRelic = id;
    saveRpgProfile(profile);
    return profile;
}

export function gainJourneyRelicMastery(id: string, amount: number): RpgProfile {
    const profile = loadRpgProfile();
    const record = profile.relics[id];
    if (!record) return profile;
    record.mastery += Math.max(0, amount);
    while (record.level < 5 && record.mastery >= record.level * 50) {
        record.mastery -= record.level * 50;
        record.level += 1;
    }
    if (record.level >= 5) record.mastery = Math.min(record.mastery, record.level * 50);
    saveRpgProfile(profile);
    return profile;
}

export function equipInnerArt(id: string): RpgProfile {
    const profile = loadRpgProfile();
    if (!INNER_ARTS.some((definition) => definition.id === id) || !profile.innerArts[id]) return profile;
    profile.equippedInnerArt = id;
    saveRpgProfile(profile);
    return profile;
}

export function gainInnerArtMastery(id: string, amount: number): RpgProfile {
    const profile = loadRpgProfile();
    const record = profile.innerArts[id];
    if (!record) return profile;
    record.mastery += Math.max(0, amount);
    while (record.level < 5 && record.mastery >= record.level * 60) {
        record.mastery -= record.level * 60;
        record.level += 1;
    }
    if (record.level >= 5) record.mastery = Math.min(record.mastery, record.level * 60);
    saveRpgProfile(profile);
    return profile;
}

export function loadRpgProfile(): RpgProfile {
    const base = freshProfile();
    const store = storage();
    if (!store) return base;
    try {
        const stored = store.getItem(PROFILE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored) as Partial<RpgProfile>;
            Object.assign(base, parsed);
            base.inventory = { ...freshProfile().inventory, ...(parsed.inventory ?? {}) };
            base.equipment = { ...freshProfile().equipment, ...(parsed.equipment ?? {}) };
            base.refinement = Object.fromEntries(Object.entries(parsed.refinement ?? {})
                .filter(([id]) => ITEM_DEFINITIONS[id]?.category === 'equipment')
                .map(([id, level]) => [id, Math.max(0, Math.min(3, Math.floor(Number(level) || 0)))])
                .filter(([, level]) => level > 0));
            base.skills = freshProfile().skills.map((skill) => ({ ...skill, ...(parsed.skills?.find((entry) => entry.id === skill.id) ?? {}) }));
            base.relics = Object.fromEntries(Object.entries(parsed.relics ?? {}).map(([id, record]) => [id, {
                level: Math.max(1, Math.min(5, Math.floor(Number(record?.level) || 1))),
                mastery: Math.max(0, Number(record?.mastery) || 0),
            }]));
            base.equippedRelic = typeof parsed.equippedRelic === 'string' ? parsed.equippedRelic : null;
            base.innerArts = Object.fromEntries(Object.entries(parsed.innerArts ?? {}).map(([id, record]) => [id, {
                level: Math.max(1, Math.min(5, Math.floor(Number(record?.level) || 1))),
                mastery: Math.max(0, Number(record?.mastery) || 0),
            }]));
            base.equippedInnerArt = typeof parsed.equippedInnerArt === 'string' ? parsed.equippedInnerArt : null;
            base.bonds = { ...freshProfile().bonds, ...(parsed.bonds ?? {}) };
            base.bestiary = Object.fromEntries(Object.entries(parsed.bestiary ?? {}).map(([id, record]) => [id, {
                seen: Math.max(0, Number(record?.seen) || 0),
                defeated: Math.max(0, Number(record?.defeated) || 0),
            }]));
            base.crafting = Object.fromEntries(Object.entries(parsed.crafting ?? {}).map(([id, count]) => [id, Math.max(0, Number(count) || 0)]));
        }
        const pickupIds = JSON.parse(store.getItem('datang-rpg-qingshi-pickups-v1') ?? '[]') as string[];
        if (pickupIds.includes('opening-ration-bundle')) base.inventory['dried-rations'] = Math.max(1, base.inventory['dried-rations'] ?? 0);
        if (pickupIds.includes('opening-flint')) base.inventory['flint-stone'] = Math.max(1, base.inventory['flint-stone'] ?? 0);
        const chapter = JSON.parse(store.getItem('datang-rpg-chapter-one-v1') ?? '{}') as { phase?: string; skills?: string[]; pickups?: string[]; chores?: string[] };
        if ((chapter.chores?.length ?? 0) >= 4) {
            const sweep = base.skills.find((skill) => skill.id === 'shoulder-pole-sweep');
            if (sweep) sweep.unlocked = true;
        }
        if (chapter.skills?.includes('大悲掌（残）') || ['escort', 'forest', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'complete'].includes(chapter.phase ?? '')) {
            const palm = base.skills.find((skill) => skill.id === 'great-compassion-palm');
            if (palm) palm.unlocked = true;
        }
        if (chapter.phase === 'complete' || chapter.pickups?.includes('chapter-one-river-pebble')) base.inventory['river-pebble'] = 1;
        syncJourneyRelics(base);
        syncInnerArts(base);
    } catch {
        store.removeItem(PROFILE_KEY);
    }
    return base;
}

export function saveRpgProfile(profile: RpgProfile, notify = true): void {
    const store = storage();
    if (!store) return;
    syncJourneyRelics(profile);
    syncInnerArts(profile);
    profile.updatedAt = new Date().toISOString();
    store.setItem(PROFILE_KEY, JSON.stringify(profile));
    if (notify && typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('datang:rpg-updated', { detail: profile }));
}

export function ensureItem(id: string, quantity = 1): RpgProfile {
    const profile = loadRpgProfile();
    profile.inventory[id] = Math.max(quantity, profile.inventory[id] ?? 0);
    saveRpgProfile(profile);
    return profile;
}

export function addItem(id: string, quantity = 1): RpgProfile {
    const profile = loadRpgProfile();
    profile.inventory[id] = (profile.inventory[id] ?? 0) + quantity;
    saveRpgProfile(profile);
    return profile;
}

export function consumeItem(id: string, quantity = 1): boolean {
    const profile = loadRpgProfile();
    if ((profile.inventory[id] ?? 0) < quantity) return false;
    profile.inventory[id] -= quantity;
    saveRpgProfile(profile);
    return true;
}

export function craftRecipe(id: string): { ok: boolean; reason: string; profile: RpgProfile } {
    const profile = loadRpgProfile();
    const recipe = CRAFTING_RECIPES.find((entry) => entry.id === id);
    if (!recipe) return { ok: false, reason: '配方不存在。', profile };
    if (!recipe.milestones.every((milestone) => profile.milestones.includes(milestone))) return { ok: false, reason: '尚未领会这张配方。', profile };
    const missing = recipe.ingredients.find(({ id: itemId, quantity }) => (profile.inventory[itemId] ?? 0) < quantity);
    if (missing) return { ok: false, reason: `${ITEM_DEFINITIONS[missing.id]?.name ?? '材料'}不足。`, profile };
    recipe.ingredients.forEach(({ id: itemId, quantity }) => {
        profile.inventory[itemId] -= quantity;
        if (profile.inventory[itemId] <= 0) delete profile.inventory[itemId];
    });
    profile.inventory[recipe.output.id] = (profile.inventory[recipe.output.id] ?? 0) + recipe.output.quantity;
    profile.crafting[recipe.id] = (profile.crafting[recipe.id] ?? 0) + 1;
    saveRpgProfile(profile);
    return { ok: true, reason: `制成${ITEM_DEFINITIONS[recipe.output.id].name}。`, profile };
}

export function learnSkill(id: string): RpgProfile {
    const profile = loadRpgProfile();
    const skill = profile.skills.find((entry) => entry.id === id);
    if (skill) skill.unlocked = true;
    saveRpgProfile(profile);
    return profile;
}

export function recordEnemyEncounter(ids: string[]): RpgProfile {
    const profile = loadRpgProfile();
    ids.forEach((id) => {
        const record = profile.bestiary[id] ?? { seen: 0, defeated: 0 };
        record.seen += 1;
        profile.bestiary[id] = record;
    });
    saveRpgProfile(profile);
    return profile;
}

export function recordEnemyDefeat(ids: string[]): RpgProfile {
    const profile = loadRpgProfile();
    ids.forEach((id) => {
        const record = profile.bestiary[id] ?? { seen: 1, defeated: 0 };
        record.seen = Math.max(1, record.seen);
        record.defeated += 1;
        profile.bestiary[id] = record;
    });
    saveRpgProfile(profile);
    return profile;
}

export function gainMastery(id: string, amount: number): RpgProfile {
    const profile = loadRpgProfile();
    const skill = profile.skills.find((entry) => entry.id === id);
    if (skill?.unlocked) {
        skill.mastery += amount;
        while (skill.mastery >= skill.level * 100 && skill.level < 9) {
            skill.mastery -= skill.level * 100;
            skill.level += 1;
        }
        if (skill.level >= 9) skill.mastery = Math.min(skill.mastery, skill.level * 100);
    }
    saveRpgProfile(profile);
    return profile;
}

export function gainExperience(amount: number): RpgProfile {
    const profile = loadRpgProfile();
    profile.experience += amount;
    while (profile.experience >= profile.nextExperience) {
        profile.experience -= profile.nextExperience;
        profile.level += 1;
        profile.nextExperience = Math.round(profile.nextExperience * 1.35);
        profile.maxHp += 22;
        profile.maxQi += 6;
        profile.baseAttack += 4;
        profile.baseDefense += 3;
        profile.baseSpeed += 1;
        profile.hp = profile.maxHp;
        profile.qi = profile.maxQi;
    }
    saveRpgProfile(profile);
    return profile;
}

export function gainMoney(amount: number): RpgProfile {
    const profile = loadRpgProfile();
    profile.money = Math.max(0, profile.money + amount);
    saveRpgProfile(profile);
    return profile;
}

export function gainBond(id: string, amount = 1): RpgProfile {
    const profile = loadRpgProfile();
    profile.bonds[id] = Math.max(0, Math.min(10, (profile.bonds[id] ?? 0) + amount));
    saveRpgProfile(profile);
    return profile;
}

export function unlockMilestone(id: string): RpgProfile {
    const profile = loadRpgProfile();
    if (!profile.milestones.includes(id)) profile.milestones.push(id);
    saveRpgProfile(profile);
    return profile;
}

export function unlockExclusiveMilestone(id: string, excluded: string[]): RpgProfile {
    const profile = loadRpgProfile();
    profile.milestones = profile.milestones.filter((entry) => !excluded.includes(entry));
    if (!profile.milestones.includes(id)) profile.milestones.push(id);
    saveRpgProfile(profile);
    return profile;
}

export function grantTrainingVictory(): RpgProfile {
    gainExperience(42);
    gainMastery('farmers-fist', 24);
    const profile = loadRpgProfile();
    const catcherStep = profile.skills.find((skill) => skill.id === 'catcher-step');
    if (catcherStep) catcherStep.unlocked = true;
    if (!profile.milestones.includes('zhao-catcher-step-learned')) profile.milestones.push('zhao-catcher-step-learned');
    profile.money += 18;
    profile.inventory['cloth-greaves'] = (profile.inventory['cloth-greaves'] ?? 0) + 1;
    saveRpgProfile(profile);
    return profile;
}

export function grantBountyVictory(): RpgProfile {
    let profile = loadRpgProfile();
    if (profile.milestones.includes('bounty-reward-granted')) return profile;
    profile.milestones.push('bounty-reward-granted');
    const officialRoute = profile.milestones.includes('choice-relief-official');
    const investigateRoute = profile.milestones.includes('choice-relief-investigate');
    saveRpgProfile(profile, false);
    gainExperience(investigateRoute ? 88 : 64);
    profile = loadRpgProfile();
    profile.money += officialRoute ? 46 : 28;
    profile.inventory['grain-ledger-scrap'] = Math.max(1, profile.inventory['grain-ledger-scrap'] ?? 0);
    saveRpgProfile(profile);
    return profile;
}

export function grantPatrolVictory(): RpgProfile {
    let profile = loadRpgProfile();
    if (profile.milestones.includes('forest-patrol-defeated')) return profile;
    profile.milestones.push('forest-patrol-defeated');
    saveRpgProfile(profile, false);
    gainExperience(38);
    profile = loadRpgProfile();
    profile.money += 12;
    profile.inventory['black-signal-whistle'] = Math.max(1, profile.inventory['black-signal-whistle'] ?? 0);
    saveRpgProfile(profile);
    return profile;
}

export function resolveBattleSpoils(scenario: BattleSpoilScenario, choice: BattleSpoilChoice): { ok: boolean; reason: string; rewards: string[]; profile: RpgProfile } {
    let profile = loadRpgProfile();
    const allowed = scenario === 'patrol' ? ['investigate', 'aid'] : ['evidence', 'relief'];
    if (!allowed.includes(choice)) return { ok: false, reason: '这项处置不适用于当前战场。', rewards: [], profile };
    const prefix = `battle-spoils-${scenario}-`;
    if (profile.milestones.some((id) => id.startsWith(prefix))) return { ok: false, reason: '这场战斗已经处置完毕。', rewards: [], profile };
    profile.milestones.push(`${prefix}${choice}`);
    saveRpgProfile(profile, false);

    const experience = scenario === 'patrol' ? choice === 'investigate' ? 18 : 14 : choice === 'evidence' ? 18 : 24;
    gainExperience(experience);
    profile = loadRpgProfile();
    const rewards = [`阅历 ＋${experience}`];
    if (scenario === 'patrol' && choice === 'investigate') {
        profile.inventory['black-feather-token'] = (profile.inventory['black-feather-token'] ?? 0) + 1;
        profile.inventory[REFINEMENT_MATERIAL_ID] = (profile.inventory[REFINEMENT_MATERIAL_ID] ?? 0) + 1;
        rewards.push('墨羽暗记 ×1', '淬火铁砂 ×1');
    } else if (scenario === 'patrol') {
        profile.inventory['healing-herb'] = (profile.inventory['healing-herb'] ?? 0) + 2;
        profile.bonds['zhao-zhen'] = Math.min(10, (profile.bonds['zhao-zhen'] ?? 0) + 1);
        rewards.push('金疮草 ×2', '赵震羁绊 ＋1');
    } else if (choice === 'evidence') {
        profile.inventory[REFINEMENT_MATERIAL_ID] = (profile.inventory[REFINEMENT_MATERIAL_ID] ?? 0) + 2;
        profile.money += 14;
        rewards.push('淬火铁砂 ×2', '铜钱 ＋14');
    } else {
        profile.inventory['healing-herb'] = (profile.inventory['healing-herb'] ?? 0) + 2;
        profile.bonds['zhao-zhen'] = Math.min(10, (profile.bonds['zhao-zhen'] ?? 0) + 2);
        rewards.push('金疮草 ×2', '赵震羁绊 ＋2');
    }
    saveRpgProfile(profile);
    const reason = scenario === 'patrol'
        ? choice === 'investigate' ? '你沿暗哨来路搜出墨羽与淬火铁砂。' : '你先替伤者包扎，赵震记下了这份担当。'
        : choice === 'evidence' ? '你与赵震清点车底夹层，留下铁砂与赃款凭记。' : '你先把伤药送往灾民棚，赵震亲自为你作证。';
    return { ok: true, reason, rewards, profile };
}

export function grantChapterOneCompletion(perfect = false): RpgProfile {
    let profile = loadRpgProfile();
    if (profile.milestones.includes('chapter-one-reward-granted')) return profile;
    profile.milestones.push('chapter-one-reward-granted');
    saveRpgProfile(profile, false);
    gainExperience(perfect ? 160 : 120);
    profile = loadRpgProfile();
    profile.money += perfect ? 80 : 50;
    profile.inventory['zhou-travel-token'] = Math.max(1, profile.inventory['zhou-travel-token'] ?? 0);
    if (perfect) profile.inventory['healing-herb'] = (profile.inventory['healing-herb'] ?? 0) + 2;
    saveRpgProfile(profile);
    return profile;
}

export function derivedStats(profile: RpgProfile): { attack: number; defense: number; speed: number } {
    let attack = profile.baseAttack;
    let defense = profile.baseDefense;
    let speed = profile.baseSpeed;
    Object.values(profile.equipment).forEach((id) => {
        if (!id) return;
        const item = ITEM_DEFINITIONS[id];
        attack += item?.attack ?? 0;
        defense += item?.defense ?? 0;
        speed += item?.speed ?? 0;
        const bonus = refinementBonus(item, refinementLevel(profile, id));
        attack += bonus.attack;
        defense += bonus.defense;
        speed += bonus.speed;
    });
    return { attack, defense, speed };
}

export const MAX_REFINEMENT_LEVEL = 3;
export const REFINEMENT_MATERIAL_ID = 'tempering-iron-sand';

export function refinementLevel(profile: RpgProfile, id: string): number {
    return Math.max(0, Math.min(MAX_REFINEMENT_LEVEL, Math.floor(profile.refinement?.[id] ?? 0)));
}

export function refinementBonus(item: ItemDefinition | undefined, level: number): { attack: number; defense: number; speed: number } {
    const safeLevel = Math.max(0, Math.min(MAX_REFINEMENT_LEVEL, Math.floor(level)));
    if (!item?.slot || safeLevel <= 0) return { attack: 0, defense: 0, speed: 0 };
    if (item.slot === 'weapon') return { attack: safeLevel * 2, defense: 0, speed: 0 };
    if (item.slot === 'body') return { attack: 0, defense: safeLevel * 2, speed: 0 };
    if (item.slot === 'legs') return { attack: 0, defense: safeLevel, speed: Math.ceil(safeLevel / 2) };
    return item.attack
        ? { attack: safeLevel, defense: safeLevel, speed: 0 }
        : { attack: 0, defense: safeLevel, speed: Math.ceil(safeLevel / 2) };
}

export function refinedItemStats(profile: RpgProfile, id: string): { attack: number; defense: number; speed: number } {
    const item = ITEM_DEFINITIONS[id];
    const bonus = refinementBonus(item, refinementLevel(profile, id));
    return {
        attack: (item?.attack ?? 0) + bonus.attack,
        defense: (item?.defense ?? 0) + bonus.defense,
        speed: (item?.speed ?? 0) + bonus.speed,
    };
}

export function refinementCost(profile: RpgProfile, id: string): { nextLevel: number; money: number; material: number } | null {
    const item = ITEM_DEFINITIONS[id];
    if (!item?.slot || item.category !== 'equipment') return null;
    const nextLevel = refinementLevel(profile, id) + 1;
    if (nextLevel > MAX_REFINEMENT_LEVEL) return null;
    return {
        nextLevel,
        money: [0, 14, 26, 42][nextLevel],
        material: [0, 1, 1, 2][nextLevel],
    };
}

export function refineEquipment(id: string): { ok: boolean; reason: string; profile: RpgProfile } {
    const profile = loadRpgProfile();
    const item = ITEM_DEFINITIONS[id];
    if (!item?.slot || item.category !== 'equipment') return { ok: false, reason: '这件物品不能精炼。', profile };
    if ((profile.inventory[id] ?? 0) <= 0) return { ok: false, reason: '行囊中没有这件装备。', profile };
    if (!profile.milestones.includes('market-rivet-evidence')) return { ok: false, reason: '尚未得到陈铁匠的指点。', profile };
    const cost = refinementCost(profile, id);
    if (!cost) return { ok: false, reason: `${item.name}已经精炼至本章上限。`, profile };
    if (profile.money < cost.money) return { ok: false, reason: `还差 ${cost.money - profile.money} 文铜钱。`, profile };
    const materialOwned = profile.inventory[REFINEMENT_MATERIAL_ID] ?? 0;
    if (materialOwned < cost.material) return { ok: false, reason: `还缺 ${cost.material - materialOwned} 份淬火铁砂。`, profile };
    profile.money -= cost.money;
    profile.inventory[REFINEMENT_MATERIAL_ID] = materialOwned - cost.material;
    if (profile.inventory[REFINEMENT_MATERIAL_ID] <= 0) delete profile.inventory[REFINEMENT_MATERIAL_ID];
    profile.refinement[id] = cost.nextLevel;
    saveRpgProfile(profile);
    return { ok: true, reason: `${item.name}精炼至 +${cost.nextLevel}。`, profile };
}

export function equipItem(id: string): RpgProfile {
    const profile = loadRpgProfile();
    const item = ITEM_DEFINITIONS[id];
    if (!item?.slot || (profile.inventory[id] ?? 0) <= 0) return profile;
    profile.equipment[item.slot] = id;
    saveRpgProfile(profile);
    return profile;
}

export function unequipSlot(slot: EquipmentSlot): RpgProfile {
    const profile = loadRpgProfile();
    if (!(slot in profile.equipment) || !profile.equipment[slot]) return profile;
    profile.equipment[slot] = null;
    saveRpgProfile(profile);
    return profile;
}

export function useExplorationItem(id: string): { used: boolean; healed: number } {
    const profile = loadRpgProfile();
    const item = ITEM_DEFINITIONS[id];
    if (!item?.heal || profile.hp >= profile.maxHp || (profile.inventory[id] ?? 0) <= 0) return { used: false, healed: 0 };
    const healed = Math.min(item.heal, profile.maxHp - profile.hp);
    profile.hp += healed;
    profile.inventory[id] -= 1;
    saveRpgProfile(profile);
    return { used: true, healed };
}

export function purchaseItem(id: string, price: number): { ok: boolean; reason: string; profile: RpgProfile } {
    const profile = loadRpgProfile();
    const item = ITEM_DEFINITIONS[id];
    if (!item || price < 0) return { ok: false, reason: '商品不存在。', profile };
    if (profile.money < price) return { ok: false, reason: '铜钱不足。', profile };
    profile.money -= price;
    profile.inventory[id] = (profile.inventory[id] ?? 0) + 1;
    saveRpgProfile(profile);
    return { ok: true, reason: `购得${item.name}。`, profile };
}

export function sellOwnedItem(id: string, price: number): { ok: boolean; reason: string; profile: RpgProfile } {
    const profile = loadRpgProfile();
    const item = ITEM_DEFINITIONS[id];
    if (!item || !['consumable', 'equipment'].includes(item.category)) return { ok: false, reason: '重要物品不能出售。', profile };
    if ((profile.inventory[id] ?? 0) <= 0) return { ok: false, reason: '行囊中没有该物品。', profile };
    profile.inventory[id] -= 1;
    if (profile.inventory[id] <= 0) {
        delete profile.inventory[id];
        delete profile.refinement[id];
        Object.entries(profile.equipment).forEach(([slot, equipped]) => {
            if (equipped === id) profile.equipment[slot as EquipmentSlot] = null;
        });
    }
    profile.money += Math.max(0, price);
    saveRpgProfile(profile);
    return { ok: true, reason: `售出${item.name}。`, profile };
}

export function readSaveSlots(): Array<SaveSlot | null> {
    const store = storage();
    if (!store) return [null, null, null];
    try {
        const slots = JSON.parse(store.getItem(SAVE_SLOTS_KEY) ?? '[]') as Array<SaveSlot | null>;
        return [slots[0] ?? null, slots[1] ?? null, slots[2] ?? null];
    } catch {
        return [null, null, null];
    }
}

export function writeSaveSlot(index: number): SaveSlot {
    const store = storage();
    const profile = loadRpgProfile();
    const chapter = store?.getItem('datang-rpg-chapter-one-v1') ?? null;
    let checkpoint = '青石村·开场';
    try { checkpoint = chapter ? (JSON.parse(chapter) as { checkpoint?: string }).checkpoint ?? checkpoint : checkpoint; } catch {}
    const slot: SaveSlot = { slot: index, savedAt: new Date().toISOString(), checkpoint, level: profile.level, playSeconds: profile.playSeconds, profile: JSON.stringify(profile), chapter, pickups: store?.getItem('datang-rpg-qingshi-pickups-v1') ?? null };
    const slots = readSaveSlots();
    slots[index] = slot;
    store?.setItem(SAVE_SLOTS_KEY, JSON.stringify(slots));
    return slot;
}

export function restoreSaveSlot(index: number): boolean {
    const store = storage();
    const slot = readSaveSlots()[index];
    if (!store || !slot) return false;
    store.setItem(PROFILE_KEY, slot.profile);
    if (slot.chapter) store.setItem('datang-rpg-chapter-one-v1', slot.chapter); else store.removeItem('datang-rpg-chapter-one-v1');
    if (slot.pickups) store.setItem('datang-rpg-qingshi-pickups-v1', slot.pickups); else store.removeItem('datang-rpg-qingshi-pickups-v1');
    return true;
}

export function removeSaveSlot(index: number): void {
    const store = storage();
    const slots = readSaveSlots();
    slots[index] = null;
    store?.setItem(SAVE_SLOTS_KEY, JSON.stringify(slots));
}
