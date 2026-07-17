import { _decorator, Component, EventKeyboard, input, Input, KeyCode } from 'cc';
import { PlayerController } from './PlayerController';
import {
    CRAFTING_RECIPES,
    craftRecipe,
    derivedStats,
    ensureItem,
    equipInnerArt,
    equipJourneyRelic,
    equipItem,
    EQUIPMENT_TRAITS,
    gainExperience,
    ITEM_DEFINITIONS,
    INNER_ARTS,
    JOURNEY_RELICS,
    loadRpgProfile,
    readSaveSlots,
    refinedItemStats,
    refinementLevel,
    removeSaveSlot,
    restoreSaveSlot,
    saveRpgProfile,
    unequipSlot,
    unlockMilestone,
    useExplorationItem,
    writeSaveSlot,
    type ItemCategory,
    type RpgProfile,
} from './RpgData';

const { ccclass } = _decorator;

type MenuTab = 'status' | 'inventory' | 'equipment' | 'inner-arts' | 'relics' | 'crafting' | 'skills' | 'bonds' | 'quests' | 'journey' | 'clues' | 'codex' | 'bestiary' | 'save';

const CODEX_ENTRIES: Array<{ id: string; group: string; title: string; copy: string; hint: string }> = [
    { id: 'zhao-escort-terms', group: '主线', title: '同行不是搭车', copy: '赵震押送重犯，人手、清水与车况都已捉襟见肘。他仍让牛家加入队伍，但把挑水、喂马、生火、修车和远离囚车五条规矩说在前面。对逃荒的一家人而言，这不是施舍，而是一份共同承担风险的约定。', hint: '在太行山道首战后接受赵震的同行条件。' },
    { id: 'camp-lost-pouch', group: '旅途', title: '捕快的旧药囊', copy: '药囊夹层绣着泽州府衙纹样。赵震带的捕快俸禄微薄，却仍自备药材救助同行百姓。', hint: '夜宿营地时仔细搜寻草丛。' },
    { id: 'hidden-worn-prayer-bead', group: '细察', title: '火边的磨损檀珠', copy: '檀珠被人长年捻在指间，残留的冷香与寻常香火不同。囚车停留后，它才出现在营地车辙旁。', hint: '营地生火后，在牛家篝火附近使用细察。' },
    { id: 'camp-night-watch', group: '人物', title: '他在看你的右手', copy: '夜营杂务结束后，无名囚犯始终盯着大牛掌根的旧茧。此时大牛尚未梦见掌法，对方却似乎已经认出了某种痕迹。', hint: '完成押送营地的四项劳作。' },
    { id: 'dream-first-form', group: '武学', title: '雪中第一式', copy: '雪山梦境里，老僧没有让大牛选择招式，而是让身体重新走过沉肩、收肘、转腰、换步与推掌。记忆仍是一片空白，第一式“无相推山”却已经回到筋骨之中。', hint: '在夜营高热后完整经历雪山旧梦。' },
    { id: 'escort-morning-departure', group: '主线', title: '把火埋进土里', copy: '高热退去后，赵震再次检查大牛伤势，牛家则与捕快共同收拾水囊、马匹和余火。直到这天破晓，他们才真正从受救的百姓变成押送队里共同承担路程的一员。', hint: '梦醒后随赵震整队启程。' },
    { id: 'forest-attack-begins', group: '主线', title: '不是冲着粮来的', copy: '黑衣人用陷坑截停囚车，弩箭只取钥匙与捕快，从未碰牛家的粮袋。他们预先布置了车坑、退路、响绳和暗哨，这不是流寇见财起意，而是一场掌握押送路线的劫囚行动。', hint: '巡视押送队后进入洛阳道密林。' },
    { id: 'chapter-one-road-to-songshan', group: '主线', title: '人不能只守着屋檐活', copy: '牛家在洛阳安顿后，没有用来之不易的屋檐留住大牛。周青以木行运梁为由给他一份有工钱、有路引的同行差事；大牛决定去少林问清过去，但不是为了寻仇。', hint: '查清空囚车后完成第一章尾声。' },
    { id: 'escort-strange-ruts', group: '疑案', title: '尾随囚车的窄轮印', copy: '窄轮车一路与押送队保持距离，说明劫囚者早已掌握路线，并有人提前传递消息。', hint: '押送同行时检查岔路。' },
    { id: 'prisoner-hand-memory', group: '人物', title: '手比记忆更早认出招式', copy: '无名囚犯看出大牛掌根的旧茧并非农活所留。他确信大牛忘记了武学，身体却仍保留发力方式。', hint: '押送同行时再次与囚车犯人交谈。' },
    { id: 'forest-black-feather', group: '江湖', title: '墨羽暗记', copy: '黑羽与红线不是流寇随手所留，而是用来辨认路线与同党的暗记。黑衣客背后另有组织。', hint: '拆除密林响绳后观察树枝。' },
    { id: 'after-palm-silence', group: '人物', title: '先把手上的血擦掉', copy: '赵震没有逼问大悲掌的来历，而是先替大牛挡住旁人的追问。他也提醒大牛：当夜听见“少林、大悲掌”的人绝不止押送队。', hint: '击败密林中的黑衣高手。' },
    { id: 'hidden-grey-cloth-thread', group: '细察', title: '黑衣之外的旁观者', copy: '灰色衣线不属于劫囚者，冷香却与檀珠一致。有人避开所有暗哨，旁观伏击后又悄然离开。', hint: '拆除密林响绳后，在黑羽附近使用细察。' },
    { id: 'forest-patrol-defeated', group: '江湖', title: '黑竹传讯哨', copy: '暗哨短哨与墨羽红线都刻着三道斜纹。劫囚者并非临时拼凑，而是分成斥候、警戒与首领多层行动。', hint: '在密林主动清除暗哨，或让警戒升满后赢下遭遇战。' },
    { id: 'black-tassel-clue', group: '江湖', title: '乌纹刀穗', copy: '刀穗暗纹与墨羽红线互相呼应。赵震认不出门派来历，只说这种织法不像北地手艺。', hint: '击败挟持花丫的黑衣客。' },
    { id: 'luoyang-relief-token', group: '民生', title: '没有粮的官仓', copy: '木牌上的仓号确实属于泽州赈粮名册。粮已在账上发出，灾民却从未见过，去向成谜。', hint: '洛阳城外与流民交谈。' },
    { id: 'luoyang-river-warehouse-rumor', group: '疑案', title: '河阴换签', copy: '南市酒客说，赈粮船入洛阳前曾在河阴仓换过封签。账面与实际货物可能已被调包。', hint: '在南市酒肆打听漕运传闻。' },
    { id: 'luoyang-wan-niang', group: '人物', title: '牛婉娘', copy: '牛伯的远房表姐，爽利又心细。她与丈夫周掌柜在南市经营木材商行。', hint: '进入南市后与牛婉娘相认。' },
    { id: 'village-relief-register', group: '疑案', title: '空着的领粮栏', copy: '青石村赈济名册写着每一户该领的粮，实际领取一栏却连续三月空白。页角的泽州仓号，成为大牛日后追查赈粮去向的第一处文字证据。', hint: '离村前查看村东的赈济旧榜。' },
    { id: 'qingshi-last-look', group: '旅途', title: '临行前再看一眼', copy: '井水已经干到刻痕以下，村钟下一次响起便又有人离乡，赈济名册上的粮从未到村。大牛把这三件事一并记进了离乡后的第一段路。', hint: '离开青石村前查看村井、铜钟与赈济旧榜。' },
    { id: 'qingshi-departure-road', group: '主线', title: '村门在身后合上', copy: '牛家把能带走的家当分在五个人肩上，沿太行旱路前往洛阳。路边空车与焦黑粟米说明他们不是第一批离乡者，黑狗与麻三也不是最后一批被饥饿逼到路中央的人。', hint: '完成青石村准备，从村东踏上旱路。' },
    { id: 'zhou-qing-shaolin-route', group: '人物', title: '周青与嵩山木路', copy: '周家长子周青常往返嵩山运木。他答应下次采购时带大牛同行，少林线索由此出现。', hint: '在周家木行与周青交谈。' },
    { id: 'zhou-palm-observation', group: '武学', title: '木纹与掌纹', copy: '周青从大牛掌根旧茧判断，他失忆前修习的是依靠腰背整劲的掌法；黑竹哨、墨羽与刀穗也证明袭击者分工严密。', hint: '在南市再次与周青交谈。' },
    { id: 'luoyang-clinic', group: '市井', title: '济生堂', copy: '城中医者已接诊不少泽州灾民。大旱带来的不只是饥荒，还有热病与水疫。', hint: '在南市拜访济生堂。' },
    { id: 'clinic-remedy-resolved', group: '旅途', title: '一包救命药', copy: '大牛第一次把旅途中采得的药草制成能真正救人的药。药材有限，如何使用同样是一道选择。', hint: '接受济生堂委托，制作山行止血散后返回交付。' },
    { id: 'luoyang-grain-bandits', group: '疑案', title: '洛水盗粮案', copy: '贼人运的不是普通私粮，车上残账记着官仓暗号。城外的山匪与城内粮道已经连在一起。', hint: '接下南市缉盗告示并取得胜利。' },
    { id: 'chapter-one-settled', group: '旅途', title: '南市安家', copy: '牛家终于在周家木行落脚。大牛却因大悲掌的谜团无法安睡，决定随周青前往嵩山。', hint: '完成第一章的南市安顿。' },
    { id: 'prisoner-escaped', group: '疑案', title: '空囚车', copy: '无名囚犯没有破坏铁锁却凭空消失，只留下“嵩山等你”四字。他早就认得大牛，也知道大悲掌的来历。', hint: '完成第一章，查看囚车的最后异变。' },
    { id: 'hidden-cold-incense-ash', group: '细察', title: '三处相同的冷香', copy: '檀珠、灰衣线头与囚车香灰属于同一个人。无名囚犯曾穿过密林伏击现场，也一路有意留下让大牛能够认出的痕迹。', hint: '检查囚车暗槽后，在车底附近使用细察。' },
    { id: 'prison-duty-roster', group: '疑案', title: '伪造的值夜名簿', copy: '有人用码头仓房常见的油朱伪造顶班狱卒姓名，在府狱换值时制造了一刻钟空档。', hint: '调查河南府狱值房的名簿。' },
    { id: 'prison-lock-intact', group: '疑案', title: '从未开启的铁锁', copy: '锁舌积灰与钥匙孔都没有新痕。囚犯并非被人从车门放走，而是用了别的路径。', hint: '复查空囚车的铁锁。' },
    { id: 'prison-roof-route', group: '武学', title: '借梁越墙', copy: '囚犯从车顶跃上横梁，再借屋檐越过院墙，全程没有在地面留下足印。他的轻功远胜劫囚黑衣客。', hint: '检查府狱屋檐下的新刮痕。' },
    { id: 'luoyang-arrival', group: '地志', title: '东都洛阳', copy: '东都城门如山，南市商旅云集。牛家暂投周家木材商行，而大悲掌的线索指向嵩山。', hint: '完成第一章。' },
    { id: 'choice-catcher-medicine', group: '抉择', title: '先救眼前的人', copy: '大牛用一株金疮草稳住了受伤捕快。善意换来了一条关键情报：黑衣首领沉肩之后必接蓄力重刀。', hint: '在密林中救治受伤捕快。' },
    { id: 'choice-catcher-bandage', group: '抉择', title: '把药留给家人', copy: '大牛撕衣替捕快包扎，把有限的药草留给尚未脱险的家人。赵震认可这种克制与担当。', hint: '在密林中选择保全药物。' },
    { id: 'choice-relief-official', group: '抉择', title: '让证物走在前面', copy: '大牛把赈粮木牌交给赵震，由官府留下三份收文凭据。证物公开后更难被人悄悄抹去。', hint: '把赈粮木牌交给赵震呈报。' },
    { id: 'choice-relief-investigate', group: '抉择', title: '账上的粮去了哪里', copy: '大牛保留赈粮木牌，把仓号与河阴换签的传闻连在一起，决定沿漕运路线继续暗查。', hint: '留下赈粮木牌继续调查。' },
    { id: 'relief-followup-official', group: '侠行', title: '木牌入了三处官档', copy: '赵震让河南府、洛阳县与赈济署分别留下收文凭据。交出木牌的流民母子也终于被写进赈济名册。', hint: '选择官府呈报后，在南市再次拜访胡姬酒肆。' },
    { id: 'relief-followup-investigate', group: '疑案', title: '七十石粮的抄号', copy: '河阴西仓的漕工抄号与泽州木牌仓号一致，船、仓、脚夫三份记录却相差七十石粮。调包发生在转运途中。', hint: '选择暗中追查后，在南市再次拜访胡姬酒肆。' },
    { id: 'choice-family-children', group: '亲情', title: '哥哥不饿', copy: '大牛把最后两块饼让给二虎和花丫。花丫悄悄藏下半块，想等哥哥睡着以后再塞回他的包袱。', hint: '在营地篝火旁选择护住弟妹。' },
    { id: 'choice-family-parents', group: '亲情', title: '谁也不许再省', copy: '大牛第一次阻止父母把自己的口粮省给孩子。一家人平均分完最后几块饼，也一起承担前往洛阳的未知。', hint: '在营地篝火旁选择与父母共同分食。' },
    { id: 'family-road-promise', group: '亲情', title: '谁也不落下', copy: '二虎背着磨破草鞋的花丫走过泥地。一路嘴硬的两个孩子，已经学会在大人顾不到的时候互相照应。', hint: '押送同行时留意二虎与花丫。' },
    { id: 'family-arrived-together', group: '亲情', title: '今夜不用赶路', copy: '牛家五口终于在周记木行后院安顿下来。对逃荒者而言，一张不会在天亮前收走的床就是久违的家。', hint: '抵达洛阳后回到木行后院看看家人。' },
    { id: 'family-first-night-talk', group: '亲情', title: '今晚门不会被风吹开', copy: '木行后院的门落了闩，五个人第一次不必在天亮前继续逃荒。营地分饼时的选择，也在这顿热粥里有了回应。', hint: '安顿家人后再次回到木行后院。' },
    { id: 'wan-niang-family-roof', group: '亲情', title: '这不是白住的地方', copy: '婉娘替牛家留出客房，也把木行能做的活明明白白写进工账。她给的不是让人抬不起头的施舍，而是一处能靠双手站稳的屋檐。', hint: '与牛婉娘相认后，再回去同她说说话。' },
    { id: 'timber-origin-mark', group: '线索', title: '木头也有籍贯', copy: '官用木料、漕粮和药材都有产地与转运字号。周掌柜教大牛辨认被刮去的木料烙记，也让他明白查案要追的常常不是人，而是货物无法彻底抹去的来路。', hint: '拜访周记木行后，再查看院中的旧木料。' },
    { id: 'zhao-casecraft-talk', group: '人物', title: '先问不会说谎的东西', copy: '赵震查案先看封签、车辙和船只吃水，再问证词。他教大牛让每份证物留下可以互相核对的拓记。', hint: '洛水调查时再次与赵震交谈。' },
    { id: 'zhao-empty-cart-talk', group: '人物', title: '别先相信最像答案的答案', copy: '锁没开不代表凭空消失，狱卒可疑也不等于就是同党。赵震认为囚犯一路没有逃，是在等待大牛再次使出大悲掌。', hint: '府狱调查时再次与赵震交谈。' },
    { id: 'luoyang-market-life', group: '市井', title: '南市三见闻', copy: '木行脚夫、走失孩童和仓榜抄手共同拼出了洛阳南市的日常：繁华之下，流民、漕粮与黑市彼此相连。', hint: '多次返回南市牌楼，帮助不同的市民。' },
    { id: 'luoyang-south-market-first-impression', group: '市井', title: '一条街，两种人', copy: '胡商驼队与逃荒流民挤在同一座牌楼下。洛阳的城墙挡住了兵乱，却没有挡住饥饿与层层盘剥。', hint: '第一次走进洛阳南市。' },
    { id: 'market-missing-escort', group: '市井', title: '威远镖局失镖', copy: '送往城外灾民棚的一趟药镖只剩空车。药箱没有出城，劫药者很可能藏在南市。', hint: '在洛阳南市拜访威远镖局。' },
    { id: 'market-rivet-evidence', group: '疑案', title: '槐巷青灰焊砂', copy: '老铁匠从断铆认出槐巷修车手法。药车被劫后曾在黑市拆修，销赃者就在城内。', hint: '把失镖空车的断铆带到陈记铁铺。' },
    { id: 'market-gambling-witness', group: '市井', title: '赌桌下的车路', copy: '赌坊目击者确认药车在暮鼓后转进槐巷。赢下的不只是铜钱，还有一条避开巡铺的暗路。', hint: '在永乐赌坊赢下三局两胜的骰局。' },
    { id: 'market-missing-escort-resolved', group: '侠行', title: '南市失镖', copy: '断铆与证言共同指向槐巷黑市。大牛追回药箱，也第一次决定证物、律法与眼前人命孰先孰后。', hint: '集齐铁匠物证与赌坊证言，进入槐巷黑市。' },
    { id: 'choice-market-report', group: '抉择', title: '封存证物，追查到底', copy: '大牛把药箱、账册和掮客完整交给赵震。救急稍慢一步，却为扯出整条销赃链留下了证据。', hint: '在槐巷选择官府缉查路线。' },
    { id: 'choice-market-rescue', group: '抉择', title: '药先赶上病', copy: '大牛先把追回的退热药送往灾民棚，同时留下账册拓本。坏人仍要追，今夜的人也要救。', hint: '在槐巷选择灾民救急路线。' },
    { id: 'relief-route-deduced', group: '推演', title: '赈粮必经河阴', copy: '木牌仓号与换签传闻互相印证：泽州赈粮并非没有出库，而是在河阴转运时被人调包。', hint: '取得赈粮木牌并打听河阴换签，再在线索推演中整理证据。' },
    { id: 'relief-chain-deduced', group: '推演', title: '山匪只是粮道末端', copy: '残账把官仓、漕船与洛水盗粮贼连在一起。流寇只负责销赃，真正能改动封签和账册的人仍在官仓之内。', hint: '完成洛水缉盗并再次推演赈粮案。' },
    { id: 'prisoner-ambush-deduced', group: '推演', title: '劫囚者早有部署', copy: '窄轮车、墨羽暗记与乌纹刀穗属于同一条行动链。夜袭并非偶遇，押送路线早已泄露。', hint: '集齐尾随车辙、墨羽暗记和乌纹刀穗后进行推演。' },
    { id: 'prisoner-inside-help-deduced', group: '推演', title: '囚犯并非被人救走', copy: '囚车铁锁完好，说明无名囚犯本就能自行脱身。他借劫囚者制造混乱，只为观察大牛是否还能使出大悲掌。', hint: '完成第一章后，结合空囚车再次推演劫囚案。' },
];

const ENEMY_ARCHIVE: Array<{ id: string; mark: string; group: string; name: string; region: string; profile: string; tactic: string; counter: string; spoil: string; hint: string }> = [
    { id: 'road-heigou', mark: '狗', group: '流民', name: '黑狗', region: '泽州 · 太行山道', profile: '旱灾中失去田地的流民，靠蛮力与木棍抢夺行人口粮。并非天生恶徒，却已经不肯空手退去。', tactic: '重棍压制；蓄势后会使出高伤害重击。', counter: '留意敌方意图。蓄力时用大悲掌造成破势，或提前防御。', spoil: '演练胜利可获得粗布绑腿。', hint: '离开青石村后遭遇拦路流民。' },
    { id: 'road-masan', mark: '麻', group: '流民', name: '麻三', region: '泽州 · 太行山道', profile: '跟随黑狗行动的瘦小流民，脚步比同伴更快，专挑对手分神时近身。', tactic: '行动较快；扫腿可造成迟滞，拖慢下一次行动。', counter: '优先击倒，或防御抵消特殊效果。', spoil: '少量铜钱与行路杂物。', hint: '离开青石村后遭遇拦路流民。' },
    { id: 'forest-black-clad', mark: '影', group: '黑衣组织', name: '黑衣客', region: '洛阳道 · 密林', profile: '参与劫囚的黑衣首领，熟悉官差押送路线，也认得早已失传的大悲掌。身份与门派仍未查明。', tactic: '刀伤流血、两阶段攻势与断魂斩蓄力；受创后更为凶险。', counter: '防御可止血。蓄力阶段必须以破势打断断魂斩。', spoil: '乌纹刀穗；关于少林与大悲掌的只言片语。', hint: '深入密林，营救被挟持的花丫。' },
    { id: 'forest-black-scouts', mark: '哨', group: '黑衣组织', name: '黑衣暗哨', region: '洛阳道 · 密林警戒线', profile: '一人持短刀巡路，一人守着铜铃总绳。他们负责拖住闯入者并向林中首领传讯。', tactic: '斥候以横刀造成流血，响铃暗哨行动更快并用扫腿制造迟滞。', counter: '优先击倒响铃暗哨，避免迟滞拖慢行动；防御可以免疫流血与迟滞。', spoil: '黑竹传讯哨、铜钱与大悲掌熟练。', hint: '调查受伤捕快前方的暗哨火点，或触发满格警戒。' },
    { id: 'wharf-scar-six', mark: '刀', group: '盗粮贼', name: '刀疤六', region: '东都洛阳 · 洛水码头', profile: '洛水盗粮团伙的打手头目，替人看守废弃盐栈和被调包的泽州赈粮。', tactic: '重刀与割伤交替，擅长压低前排体力。', counter: '赵震的捕风刀可削减行动值；大悲掌破势后集中攻击。', spoil: '赈粮残账、铜钱以及官仓暗号。', hint: '在洛阳南市接下缉盗告示。' },
    { id: 'wharf-thin-monkey', mark: '猴', group: '盗粮贼', name: '瘦猴', region: '东都洛阳 · 洛水码头', profile: '负责望风、换签与赶车的盗粮贼，身手普通，却比刀疤六更快。', tactic: '行动迅速，会用扫腿制造迟滞并扰乱行动顺序。', counter: '优先击倒，避免他与刀疤六连续行动。', spoil: '换签用具和盐栈车路口供。', hint: '在洛阳南市接下缉盗告示。' },
];

@ccclass('RpgController')
export class RpgController extends Component {
    private player: PlayerController | null = null;
    private menu: HTMLElement | null = null;
    private content: HTMLElement | null = null;
    private activeTab: MenuTab = 'status';
    private open = false;
    private bound = false;
    private playTimer: number | null = null;

    public configure(player: PlayerController): void {
        this.player = player;
        this.bindDom();
        this.applyLocalClueQa();
        this.renderCompactHud();
        this.startPlayTimer();
    }

    private applyLocalClueQa(): void {
        if (typeof window === 'undefined') return;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        if (!localHosts.has(window.location.hostname) || new URLSearchParams(window.location.search).get('clueTest') !== 'full') return;
        const profile = loadRpgProfile();
        const evidence = ['luoyang-relief-token', 'luoyang-river-warehouse-rumor', 'wharf-seal-evidence', 'wharf-cart-route', 'luoyang-grain-bandits', 'escort-strange-ruts', 'forest-black-feather', 'black-tassel-clue', 'prison-lock-intact', 'prison-hidden-wire', 'prison-roof-route', 'prisoner-escaped'];
        const deductions = new Set(['relief-route-deduced', 'relief-chain-deduced', 'prisoner-ambush-deduced', 'prisoner-inside-help-deduced']);
        profile.milestones = Array.from(new Set([...profile.milestones.filter((id) => typeof id === 'string' && !deductions.has(id)), ...evidence]));
        saveRpgProfile(profile, false);
    }

    onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        if (this.playTimer !== null && typeof window !== 'undefined') window.clearInterval(this.playTimer);
    }

    private bindDom(): void {
        if (this.bound || typeof document === 'undefined') return;
        this.bound = true;
        this.menu = document.getElementById('rpg-menu');
        this.content = document.getElementById('rpg-menu-content');
        document.getElementById('rpg-menu-open')?.addEventListener('click', () => this.show('status'));
        document.getElementById('story-rpg-open')?.addEventListener('click', () => this.show('status'));
        document.getElementById('rpg-menu-close')?.addEventListener('click', () => this.hide());
        this.menu?.addEventListener('click', (event) => this.onMenuClick(event));
        document.addEventListener('datang:rpg-updated', () => { this.renderCompactHud(); if (this.open) this.render(); });
        document.addEventListener('datang:interaction', (event) => this.onInteraction(event as CustomEvent));
        document.addEventListener('datang:chapter-phase', () => { if (this.open && (this.activeTab === 'quests' || this.activeTab === 'journey')) this.render(); });
        document.addEventListener('datang:open-rpg-menu', (event) => {
            const detail = (event as CustomEvent).detail as { tab?: MenuTab } | undefined;
            this.show(detail?.tab ?? 'status');
        });
    }

    private onInteraction(event: CustomEvent): void {
        const detail = event.detail as { kind?: string; id?: string };
        if (detail.kind !== 'pickup' || !detail.id) return;
        if (detail.id === 'opening-ration-bundle') ensureItem('dried-rations');
        if (detail.id === 'opening-flint') ensureItem('flint-stone');
    }

    private show(tab: MenuTab): void {
        if (!this.menu) return;
        const cinematic = document.getElementById('chapter-cinematic');
        const camp = document.getElementById('camp-panel');
        const battle = document.getElementById('battle-screen');
        const shop = document.getElementById('shop-panel');
        // 探索地图上允许打开角色菜单，便于采买后立即换装。
        if (!(cinematic?.hidden ?? true) || !(camp?.hidden ?? true) || !(battle?.hidden ?? true) || !(shop?.hidden ?? true)) return;
        this.activeTab = tab;
        this.open = true;
        this.menu.hidden = false;
        this.player?.setInputActive(false);
        this.render();
    }

    private hide(): void {
        if (!this.menu) return;
        this.open = false;
        this.menu.hidden = true;
        const cinematic = document.getElementById('chapter-cinematic');
        const camp = document.getElementById('camp-panel');
        const battle = document.getElementById('battle-screen');
        const storyMap = document.getElementById('story-map');
        if ((cinematic?.hidden ?? true) && (camp?.hidden ?? true) && (battle?.hidden ?? true) && (storyMap?.hidden ?? true)) this.player?.setInputActive(true);
    }

    private onMenuClick(event: Event): void {
        const target = event.target as HTMLElement | null;
        const tab = target?.closest<HTMLElement>('[data-rpg-tab]');
        if (tab?.dataset.rpgTab) {
            this.activeTab = tab.dataset.rpgTab as MenuTab;
            this.render();
            return;
        }
        const equip = target?.closest<HTMLElement>('[data-equip-item]');
        if (equip?.dataset.equipItem) {
            equipItem(equip.dataset.equipItem);
            this.render();
            return;
        }
        const unequip = target?.closest<HTMLElement>('[data-unequip-slot]');
        if (unequip?.dataset.unequipSlot) {
            unequipSlot(unequip.dataset.unequipSlot as 'weapon' | 'body' | 'legs' | 'accessory');
            this.render();
            return;
        }
        const equipRelic = target?.closest<HTMLButtonElement>('[data-equip-relic]');
        if (equipRelic?.dataset.equipRelic && !equipRelic.disabled) {
            equipJourneyRelic(equipRelic.dataset.equipRelic);
            this.showNotice('行旅器物已经佩好，下一场战斗可以发动。');
            this.render();
            return;
        }
        const equipArt = target?.closest<HTMLButtonElement>('[data-equip-inner-art]');
        if (equipArt?.dataset.equipInnerArt && !equipArt.disabled) {
            equipInnerArt(equipArt.dataset.equipInnerArt);
            this.showNotice('心诀已经调定，下一场战斗会按此运息。');
            this.render();
            return;
        }
        const use = target?.closest<HTMLElement>('[data-use-item]');
        if (use?.dataset.useItem) {
            const result = useExplorationItem(use.dataset.useItem);
            this.showNotice(result.used ? `恢复 ${result.healed} 点体力。` : '现在无法使用这个物品。');
            this.render();
            return;
        }
        const craft = target?.closest<HTMLButtonElement>('[data-craft-recipe]');
        if (craft?.dataset.craftRecipe && !craft.disabled) {
            const result = craftRecipe(craft.dataset.craftRecipe);
            this.showNotice(result.reason);
            this.render();
            return;
        }
        const save = target?.closest<HTMLElement>('[data-save-slot]');
        if (save?.dataset.saveSlot) {
            const index = Number(save.dataset.saveSlot);
            const slot = writeSaveSlot(index);
            this.showNotice(`已保存至档位 ${index + 1}：${slot.checkpoint}`);
            this.render();
            return;
        }
        const load = target?.closest<HTMLElement>('[data-load-slot]');
        if (load?.dataset.loadSlot) {
            const index = Number(load.dataset.loadSlot);
            if (window.confirm(`读取档位 ${index + 1}？未保存的当前进度将丢失。`) && restoreSaveSlot(index)) window.location.reload();
            return;
        }
        const remove = target?.closest<HTMLElement>('[data-delete-slot]');
        if (remove?.dataset.deleteSlot) {
            const index = Number(remove.dataset.deleteSlot);
            if (window.confirm(`删除档位 ${index + 1}？`)) { removeSaveSlot(index); this.render(); }
            return;
        }
        const training = target?.closest<HTMLElement>('[data-start-training]');
        if (training) {
            this.hide();
            document.dispatchEvent(new CustomEvent('datang:start-training'));
            return;
        }
        const deduction = target?.closest<HTMLButtonElement>('[data-deduction]');
        if (deduction?.dataset.deduction && !deduction.disabled) {
            this.resolveDeduction(deduction.dataset.deduction);
        }
    }

    private render(): void {
        if (!this.content) return;
        document.querySelectorAll<HTMLElement>('[data-rpg-tab]').forEach((button) => button.classList.toggle('active', button.dataset.rpgTab === this.activeTab));
        const profile = loadRpgProfile();
        if (this.activeTab === 'status') this.renderStatus(profile);
        if (this.activeTab === 'inventory') this.renderInventory(profile);
        if (this.activeTab === 'equipment') this.renderEquipment(profile);
        if (this.activeTab === 'inner-arts') this.renderInnerArts(profile);
        if (this.activeTab === 'relics') this.renderRelics(profile);
        if (this.activeTab === 'crafting') this.renderCrafting(profile);
        if (this.activeTab === 'skills') this.renderSkills(profile);
        if (this.activeTab === 'bonds') this.renderBonds(profile);
        if (this.activeTab === 'quests') this.renderQuests();
        if (this.activeTab === 'journey') this.renderJourney(profile);
        if (this.activeTab === 'clues') this.renderClues(profile);
        if (this.activeTab === 'codex') this.renderCodex(profile);
        if (this.activeTab === 'bestiary') this.renderBestiary(profile);
        if (this.activeTab === 'save') this.renderSaves();
    }

    private renderStatus(profile: RpgProfile): void {
        if (!this.content) return;
        const stats = derivedStats(profile);
        const expRatio = Math.min(100, profile.experience / profile.nextExperience * 100);
        this.content.innerHTML = `<section class="rpg-status">
          <div class="status-portrait"><span>牛</span><b>牛大牛</b><small>农家少年 · 十六岁</small></div>
          <div class="status-sheet"><header><span>人物状态</span><strong>等级 ${profile.level}</strong></header>
            <div class="status-bars"><label>体力<i><b style="width:${profile.hp / profile.maxHp * 100}%"></b></i><em>${profile.hp} / ${profile.maxHp}</em></label><label>真气<i class="qi"><b style="width:${profile.qi / profile.maxQi * 100}%"></b></i><em>${profile.qi} / ${profile.maxQi}</em></label><label>阅历<i class="exp"><b style="width:${expRatio}%"></b></i><em>${profile.experience} / ${profile.nextExperience}</em></label></div>
            <div class="stat-grid"><span>攻击<strong>${stats.attack}</strong></span><span>防御<strong>${stats.defense}</strong></span><span>身法<strong>${stats.speed}</strong></span><span>铜钱<strong>${profile.money}</strong></span></div>
            <p>出身青石村的农家少年。力气远胜常人，对自己的过去一无所知。</p>
          </div></section>`;
    }

    private renderInventory(profile: RpgProfile): void {
        if (!this.content) return;
        const categories: Array<[ItemCategory, string]> = [['consumable', '药品'], ['equipment', '装备'], ['key', '重要物品'], ['material', '材料']];
        this.content.innerHTML = `<section class="rpg-list-page"><header><span>行囊</span><strong>${Object.values(profile.inventory).reduce((sum, value) => sum + value, 0)} 件</strong></header>${categories.map(([category, label]) => {
            const items = Object.entries(profile.inventory).filter(([id, quantity]) => quantity > 0 && ITEM_DEFINITIONS[id]?.category === category);
            if (!items.length) return '';
            return `<h3>${label}</h3><div class="item-list">${items.map(([id, quantity]) => { const item = ITEM_DEFINITIONS[id]; const action = item.heal ? `<button data-use-item="${id}">使用</button>` : item.slot ? `<button data-equip-item="${id}">装备</button>` : ''; return `<article><span class="item-seal">${item.name.slice(0, 1)}</span><div><strong>${item.name}<em>× ${quantity}</em></strong><p>${item.description}</p></div>${action}</article>`; }).join('')}</div>`;
        }).join('')}</section>`;
    }

    private renderEquipment(profile: RpgProfile): void {
        if (!this.content) return;
        const names: Record<string, string> = { weapon: '兵刃', body: '衣甲', legs: '足具', accessory: '佩饰' };
        const stats = derivedStats(profile);
        const owned = Object.keys(profile.inventory).filter((id) => (profile.inventory[id] ?? 0) > 0 && ITEM_DEFINITIONS[id]?.slot);
        const label = (id: string): string => `${ITEM_DEFINITIONS[id].name}${refinementLevel(profile, id) ? ` +${refinementLevel(profile, id)}` : ''}`;
        const statCopy = (id: string): string => { const value = refinedItemStats(profile, id); const trait = ITEM_DEFINITIONS[id]?.trait ? EQUIPMENT_TRAITS[ITEM_DEFINITIONS[id].trait!] : null; return [value.attack ? `攻 +${value.attack}` : '', value.defense ? `防 +${value.defense}` : '', value.speed ? `身 +${value.speed}` : '', trait ? `特性·${trait.name}：${trait.description}` : ''].filter(Boolean).join('　'); };
        this.content.innerHTML = `<section class="rpg-equipment"><header><span>装备</span><strong>攻 ${stats.attack}　防 ${stats.defense}　身 ${stats.speed}</strong></header><div class="equipment-slots">${Object.entries(profile.equipment).map(([slot, id]) => `<article><small>${names[slot]}</small><strong>${id ? label(id) : '未装备'}</strong><span>${id ? `${ITEM_DEFINITIONS[id]?.description}<em>${statCopy(id)}</em>` : '—'}</span>${id ? `<button type="button" data-unequip-slot="${slot}">卸下</button>` : ''}</article>`).join('')}</div><h3>可装备物品</h3><div class="equipment-owned">${owned.length ? owned.map((id) => `<button data-equip-item="${id}"><b>${label(id)}</b><small>${ITEM_DEFINITIONS[id].description}<em>${statCopy(id)}</em></small></button>`).join('') : '<p>尚未获得可装备物品。</p>'}</div></section>`;
    }

    private renderRelics(profile: RpgProfile): void {
        if (!this.content) return;
        const unlocked = JOURNEY_RELICS.filter((definition) => Boolean(profile.relics[definition.id]));
        this.content.innerHTML = `<section class="relic-page"><header><span>行旅器物</span><strong>已得 ${unlocked.length} / ${JOURNEY_RELICS.length}　每战可发动一次</strong></header><p class="relic-intro">有些旧物随人走过险境，便不再只是行囊中的死物。选择一件佩在身边，战斗中消耗一次行动发动；器物会在实战中积累熟练。</p><div class="relic-grid">${JOURNEY_RELICS.map((definition) => {
            const record = profile.relics[definition.id];
            if (!record) return `<article class="locked"><i>？</i><div><small>尚未取得</small><strong>？？？</strong><p>${definition.source}</p><span>继续第一章旅途寻找对应器物。</span></div></article>`;
            const equipped = profile.equippedRelic === definition.id;
            const target = record.level * 50;
            return `<article class="${equipped ? 'equipped' : ''}" data-relic-id="${definition.id}"><i>${definition.mark}</i><div><small>${definition.source}</small><strong>${definition.name}<em>第 ${record.level} 重</em></strong><p>${definition.description}</p><span>${definition.effect}</span><footer><label><b style="width:${Math.min(100, record.mastery / target * 100)}%"></b></label><em>熟练 ${record.mastery} / ${target}</em><button type="button" data-equip-relic="${definition.id}" ${equipped ? 'disabled' : ''}>${equipped ? '当前佩用' : '佩用'}</button></footer></div></article>`;
        }).join('')}</div></section>`;
    }

    private renderInnerArts(profile: RpgProfile): void {
        if (!this.content) return;
        const unlocked = INNER_ARTS.filter((definition) => Boolean(profile.innerArts[definition.id]));
        this.content.innerHTML = `<section class="inner-art-page"><header><span>内息心诀</span><strong>已悟 ${unlocked.length} / ${INNER_ARTS.length}　当前只能调定一诀</strong></header><p class="inner-art-intro">心诀不会占用战斗行动，而会改变牛大牛整场战斗的运息方式。实战中触发心诀可积累熟练，境界最高为第五重。</p><div class="inner-art-grid">${INNER_ARTS.map((definition) => {
            const record = profile.innerArts[definition.id];
            if (!record) return `<article class="locked"><i>？</i><div><small>尚未悟得</small><strong>？？？</strong><p>${definition.source}</p><span>推进对应武学经历后领悟。</span></div></article>`;
            const equipped = profile.equippedInnerArt === definition.id;
            const target = record.level * 60;
            return `<article class="${equipped ? 'equipped' : ''}" data-inner-art-id="${definition.id}"><i>${definition.mark}</i><div><small>${definition.source}</small><strong>${definition.name}<em>第 ${record.level} 重</em></strong><p>${definition.description}</p><span>${definition.effect}</span><footer><label><b style="width:${Math.min(100, record.mastery / target * 100)}%"></b></label><em>熟练 ${record.mastery} / ${target}</em><button type="button" data-equip-inner-art="${definition.id}" ${equipped ? 'disabled' : ''}>${equipped ? '当前调息' : '调定'}</button></footer></div></article>`;
        }).join('')}</div></section>`;
    }

    private renderCrafting(profile: RpgProfile): void {
        if (!this.content) return;
        const known = new Set(profile.milestones);
        const unlockedCount = CRAFTING_RECIPES.filter((recipe) => recipe.milestones.every((id) => known.has(id))).length;
        const craftedTotal = Object.values(profile.crafting).reduce((sum, value) => sum + value, 0);
        this.content.innerHTML = `<section class="rpg-list-page crafting-page"><header><span>造物</span><strong>配方 ${unlockedCount} / ${CRAFTING_RECIPES.length}　制成 ${craftedTotal} 件</strong></header><p class="crafting-intro">旅途中取得的药草、木料与江湖遗物可以制成药品或护具。材料会被消耗，成品和制作次数均随存档保存。</p><div class="crafting-grid">${CRAFTING_RECIPES.map((recipe, index) => {
            const unlocked = recipe.milestones.every((id) => known.has(id));
            const ready = unlocked && recipe.ingredients.every(({ id, quantity }) => (profile.inventory[id] ?? 0) >= quantity);
            const output = ITEM_DEFINITIONS[recipe.output.id];
            const stats = [output.attack ? `攻 +${output.attack}` : '', output.defense ? `防 +${output.defense}` : '', output.speed ? `身 +${output.speed}` : '', output.heal ? `恢复 ${output.heal} 体力` : ''].filter(Boolean).join('　');
            const ingredients = recipe.ingredients.map(({ id, quantity }) => {
                const owned = profile.inventory[id] ?? 0;
                return `<span class="${owned >= quantity ? 'enough' : 'missing'}"><b>${ITEM_DEFINITIONS[id].name}</b><em>${owned} / ${quantity}</em></span>`;
            }).join('');
            return `<article class="${unlocked ? ready ? 'ready' : 'missing' : 'locked'}" data-recipe-id="${recipe.id}"><i>${unlocked ? output.name.slice(0, 1) : '？'}</i><div><header><small>${unlocked ? recipe.discipline : `残页 ${String(index + 1).padStart(2, '0')}`}</small><strong>${unlocked ? recipe.name : '尚未领会'}</strong><em>${profile.crafting[recipe.id] ?? 0} 次</em></header><p>${unlocked ? recipe.description : recipe.hint}</p>${unlocked ? `<section class="crafting-materials">${ingredients}</section><footer><span>${stats}</span><button type="button" data-craft-recipe="${recipe.id}" ${ready ? '' : 'disabled'}>${ready ? '制作' : '材料不足'}</button></footer>` : ''}</div></article>`;
        }).join('')}</div></section>`;
    }

    private renderSkills(profile: RpgProfile): void {
        if (!this.content) return;
        this.content.innerHTML = `<section class="rpg-list-page"><header><span>武学</span><strong>掌握 ${profile.skills.filter((skill) => skill.unlocked).length} 门</strong></header><div class="skill-tree">${profile.skills.map((skill) => `<article class="${skill.unlocked ? 'unlocked' : 'locked'}"><span>${skill.unlocked ? '武' : '？'}</span><div><strong>${skill.unlocked ? skill.name : '尚未领悟'}<em>第 ${skill.level} 重</em></strong><p>${skill.unlocked ? skill.description : '一段被遗忘的旧日因缘。'}</p><i><b style="width:${Math.min(100, skill.mastery / (skill.level * 100) * 100)}%"></b></i><small>熟练 ${skill.mastery} / ${skill.level * 100}</small></div></article>`).join('')}</div><button class="training-entry" type="button" data-start-training>与赵震演练<small>检验武学并获得阅历</small></button></section>`;
    }

    private renderBonds(profile: RpgProfile): void {
        if (!this.content) return;
        const known = new Set(profile.milestones);
        let chapterPhase = 'intro';
        try { chapterPhase = (JSON.parse(window.localStorage.getItem('datang-rpg-chapter-one-v1') ?? '{}') as { phase?: string }).phase ?? 'intro'; } catch {}
        const phaseOrder = ['intro', 'village', 'departure', 'battle', 'rescue', 'camp', 'dream', 'morning', 'escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'];
        const phaseIndex = Math.max(0, phaseOrder.indexOf(chapterPhase));
        const companions = [
            { id: 'niu-bo', icon: '伯', name: '牛伯', role: '养父 · 沉默的庄稼人', copy: '不善言辞，却把一家人的重量都扛在肩上。', visible: true },
            { id: 'wang-shen', icon: '婶', name: '王婶', role: '养母 · 牛家的主心骨', copy: '总能把最少的粮分成足够一家人活下去的份量。', visible: true },
            { id: 'er-hu', icon: '虎', name: '二虎', role: '弟弟 · 嘴硬心软', copy: '憧憬洛阳与江湖，也在路上学会照顾妹妹。', visible: true },
            { id: 'hua-ya', icon: '花', name: '花丫', role: '妹妹 · 最信任大牛的人', copy: '年纪最小，却总能察觉哥哥藏起来的不安。', visible: true },
            { id: 'zhao-zhen', icon: '赵', name: '赵震', role: '泽州捕头 · 正直沉稳', copy: '在山道救下牛家，也把大牛第一次带进官府与江湖交界之处。', visible: known.has('met-zhao-zhen') || phaseIndex >= phaseOrder.indexOf('camp') },
            { id: 'zhou-qing', icon: '青', name: '周青', role: '木行少掌柜 · 嵩山向导', copy: '熟悉嵩山木路，是大牛追查少林身世的第一位同行者。', visible: known.has('zhou-qing-shaolin-route') || phaseIndex >= phaseOrder.indexOf('luoyang-city') },
        ];
        const rank = (value: number): string => value >= 8 ? '生死相托' : value >= 6 ? '同心' : value >= 4 ? '信赖' : value >= 2 ? '亲近' : value >= 1 ? '初识' : '尚未建立';
        const visibleCount = companions.filter((entry) => entry.visible).length;
        this.content.innerHTML = `<section class="rpg-list-page bond-page"><header><span>同行羁绊</span><strong>已结识 ${visibleCount} / ${companions.length}</strong></header><p class="bond-intro">旅途中的选择会改变人物对大牛的信任。羁绊将在后续章节影响同行对白、支援事件与个人支线。</p><div class="bond-grid">${companions.map((entry) => {
            if (!entry.visible) return '<article class="bond-card locked"><i>？</i><div><small>尚未同行</small><strong>？？？</strong><p>继续推进主线，与新的同行者建立联系。</p></div></article>';
            const value = Math.max(0, Math.min(10, profile.bonds[entry.id] ?? 0));
            return `<article class="bond-card"><i>${entry.icon}</i><div><small>${entry.role}</small><strong>${entry.name}<em>${rank(value)}</em></strong><p>${entry.copy}</p><span><b style="width:${value * 10}%"></b></span><footer>羁绊 ${value} / 10</footer></div></article>`;
        }).join('')}</div></section>`;
    }

    private renderQuests(): void {
        if (!this.content) return;
        let chapter: { phase?: string; talked?: string[]; pickups?: string[]; chores?: string[]; mapActions?: string[]; choices?: Record<string, string> } = {};
        try { chapter = JSON.parse(window.localStorage.getItem('datang-rpg-chapter-one-v1') ?? '{}') as typeof chapter; } catch {}
        const order = ['intro', 'village', 'departure', 'battle', 'rescue', 'camp', 'dream', 'morning', 'escort', 'forest-attack', 'forest', 'patrol', 'ambush', 'finisher', 'luoyang', 'arrival', 'luoyang-city', 'wharf', 'prison', 'epilogue', 'complete'];
        const current = Math.max(0, order.indexOf(chapter.phase ?? 'intro'));
        const profile = loadRpgProfile();
        const clinicRequested = profile.milestones.includes('clinic-remedy-requested');
        const clinicResolved = profile.milestones.includes('clinic-remedy-resolved');
        const escortRequested = profile.milestones.includes('market-missing-escort');
        const escortResolved = profile.milestones.includes('market-missing-escort-resolved');
        const reliefRoute = chapter.choices?.['luoyang-relief'];
        const reliefFollowUpResolved = chapter.mapActions?.includes('side:relief-followup') ?? false;
        const quests = [
            ['临行之前', '与牛伯、王婶、二虎和花丫告别，收好干粮包与火镰石。', 1],
            ['离开青石村', '锁好牛家院门，随家人踏上太行旱路。', 2],
            ['流民劫粮', '在太行山道保护家人与粮食。', 3],
            ['官差驰援', '认识泽州捕头赵震，并接受同行条件。', 4],
            ['夜宿山道', '挑水、喂马、生火、修好囚车。', 5],
            ['雪山旧梦', '观看老和尚完整演示掌势，领悟大悲掌残式。', 6],
            ['破晓启程', '确认伤势、收好营火，作为押送队的一员重新上路。', 7],
            ['押送同行', '巡视囚车与队伍，跟随赵震穿过密林。', 8],
            ['林中伏击', '守住囚车与家人，确认袭击者真正的目标。', 9],
            ['密林追踪', '追踪血迹、救助捕快并拆除示警响绳。', 10],
            ['清除暗哨', '夺下黑竹传讯哨，解除密林警戒。', 11],
            ['黑衣客', '保护花丫，击退劫囚首领并发动大悲掌。', 12],
            ['抵达洛阳', '穿过城门与南市，寻找牛婉娘。', 14],
            ['初入东都', '沿城门与长街进入洛阳南市。', 15],
            ['周家安身', '安顿家人，认识周青并打听嵩山少林的道路。', 16],
            ['洛水缉盗', '调查赈粮暗仓，击退盗粮人并保全证物。', 17],
            ['空囚车', '随赵震复查府狱囚车，查明无名囚犯的脱身路径。', 18],
            ['嵩山之约', '向家人说明去意，取得周家路引并决定随周青前往少林。', 19],
        ];
        const sideQuests = [
            ['临行前再看一眼', '查看干涸村井、村长铜钟与赈济旧榜，记住青石村为什么留不住人。', 'side:qingshi-last-look'],
            ['遗落药囊', '在营地草丛寻找捕快遗失的药囊。', 'camp:herb-pouch'],
            ['最后几块饼', '在营地篝火旁陪家人分完所剩不多的口粮。', 'camp:family-fire'],
            ['谁也不落下', '押送同行时看看二虎与花丫是否跟得上。', 'escort:siblings'],
            ['尾随车辙', '查明官道旁异常窄轮车辙的来路。', 'escort:wheel-ruts'],
            ['墨羽暗记', '在密林中寻找劫囚者留下的组织记号。', 'forest:black-feather'],
            ['清除暗哨', '主动袭击铜铃总绳旁的黑衣暗哨；若警戒升满，也会被迫进入这场遭遇战。', 'forest:scout-camp'],
            ['官仓无粮', '听取流民证词，取得泽州赈粮木牌。', 'luoyang:refugees'],
            ['南市传闻', '在酒肆打听洛水漕运与河阴换签的消息。', 'luoyang-city:wine-shop'],
            ['木牌的回声', reliefFollowUpResolved ? (reliefRoute === 'official' ? '赈粮木牌已进入三处官档，流民母子也被写入赈济名册。' : '木牌仓号与漕工抄号已经互相印证，七十石亏空有了可追查的船号。') : reliefRoute ? '返回胡姬酒肆，看看交出或留下木牌之后，事情是否真的发生了变化。' : '城外流民手里的赈粮木牌，或许能在洛阳找到后续。', 'side:relief-followup'],
            ['济生堂问诊', '拜访城中医者，了解灾民热病并领取药草。', 'luoyang-city:clinic'],
            ['一包救命药', clinicResolved ? '止血散已经送到济生堂，你的用药选择也被医者与灾民记住。' : clinicRequested ? '用山艾草制作山行止血散，再返回济生堂交付。' : '先拜访济生堂，看看泽州灾民还缺什么药。', 'side:clinic-remedy'],
            ['南市失镖', escortResolved ? '药箱已经追回，你在槐巷作出的处置也被赵震与灾民记住。' : escortRequested ? '去赌坊取得目击证言，并请铁匠检验断铆；两条线索将打开槐巷黑市。' : '威远镖局似乎丢了一趟送往灾民棚的药镖。', 'side:missing-escort'],
            ['洛水缉盗', '前往洛水码头搜集证言、封签和车辙，再与赵震攻入赈粮暗仓。', 'luoyang-city:bounty-board'],
            ['一家团圆', '在结束第一章前回木行后院看看安顿下来的家人。', 'luoyang-city:family-courtyard'],
            ['伪造名簿', '检查府狱值夜名簿，确认谁制造了无人看守的空档。', 'prison:guard-roster'],
        ];
        const actions = new Set(chapter.mapActions ?? []);
        const chapterEnded = chapter.phase === 'complete';
        this.content.innerHTML = `<section class="rpg-list-page"><header><span>任务日志</span><strong>第一章 · 青石村</strong></header><div class="quest-log">${quests.map(([title, copy, index]) => { const status = current > Number(index) ? 'done' : current === Number(index) ? 'active' : 'pending'; return `<article class="${status}"><i>${status === 'done' ? '✓' : status === 'active' ? '主' : '·'}</i><div><strong>${title}</strong><p>${copy}</p><small>${status === 'done' ? '已完成' : status === 'active' ? '进行中' : '尚未开始'}</small></div></article>`; }).join('')}</div><h3 class="quest-section-title">旅途见闻</h3><div class="quest-log side-quests">${sideQuests.map(([title, copy, key]) => { const done = actions.has(key); const active = (key === 'side:clinic-remedy' && clinicRequested && !clinicResolved) || (key === 'side:missing-escort' && escortRequested && !escortResolved) || (key === 'side:relief-followup' && Boolean(reliefRoute) && !reliefFollowUpResolved); const activeHint = key === 'side:clinic-remedy' ? '进行中 · 返回济生堂' : key === 'side:relief-followup' ? '进行中 · 再访胡姬酒肆' : '进行中 · 搜集两条线索'; return `<article class="${done ? 'done' : active ? 'active' : 'pending'}"><i>${done ? '✓' : '支'}</i><div><strong>${title}</strong><p>${copy}</p><small>${done ? '已完成' : active ? activeHint : chapterEnded ? '本章已错过' : '可选任务'}</small></div></article>`; }).join('')}</div></section>`;
    }

    private renderJourney(profile: RpgProfile): void {
        if (!this.content) return;
        type JourneySave = { phase?: string; talked?: string[]; pickups?: string[]; chores?: string[]; mapActions?: string[]; choices?: Record<string, string> };
        let chapter: JourneySave = {};
        try { chapter = JSON.parse(window.localStorage.getItem('datang-rpg-chapter-one-v1') ?? '{}') as JourneySave; } catch {}
        const phase = chapter.phase ?? 'intro';
        const routeIndexByPhase: Record<string, number> = {
            intro: 0, village: 0,
            departure: 1, battle: 1, rescue: 1,
            camp: 2, dream: 2, morning: 2,
            escort: 3, 'forest-attack': 3, forest: 3, patrol: 3, ambush: 3, finisher: 3,
            luoyang: 4, arrival: 4,
            'luoyang-city': 5,
            wharf: 6,
            prison: 7, epilogue: 7, complete: 7,
        };
        const currentIndex = routeIndexByPhase[phase] ?? 0;
        const actions = new Set(chapter.mapActions ?? []);
        const milestones = new Set(profile.milestones);
        const chapterComplete = phase === 'complete';
        const found = (key: string): boolean => actions.has(key) || milestones.has(key);
        const traces: Array<Array<{ label: string; done: boolean }>> = [
            [
                { label: `家人告别 ${['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].filter((id) => chapter.talked?.includes(id)).length}/4`, done: ['niu-bo', 'wang-shen', 'er-hu', 'hua-ya'].every((id) => chapter.talked?.includes(id)) },
                { label: `行装 ${chapter.pickups?.length ?? 0}/2`, done: (chapter.pickups?.length ?? 0) >= 2 },
                { label: `村中旧景 ${['village:dry-well', 'village:relief-bell', 'village:relief-board'].filter((id) => actions.has(id)).length}/3`, done: actions.has('side:qingshi-last-look') },
            ],
            [
                { label: '流民劫粮', done: currentIndex > 1 || phase === 'rescue' },
                { label: '赵震驰援', done: currentIndex > 1 },
            ],
            [
                { label: `营地杂务 ${chapter.chores?.length ?? 0}/4`, done: (chapter.chores?.length ?? 0) >= 4 },
                { label: '牛家篝火', done: found('camp:family-fire') },
                { label: '遗落药囊', done: found('camp:herb-pouch') },
                { label: '雪中第一式', done: found('story:dream-first-form') },
                { label: '破晓启程', done: found('story:morning-departure') },
            ],
            [
                { label: '尾随车辙', done: found('escort:wheel-ruts') },
                { label: '清除暗哨', done: found('forest:scout-camp') },
                { label: '墨羽暗记', done: found('forest:black-feather') },
            ],
            [
                { label: '流民证词', done: found('luoyang:refugees') },
                { label: '赈粮木牌', done: Boolean(chapter.choices?.['luoyang-relief']) },
            ],
            [
                { label: '济生堂药散', done: milestones.has('clinic-remedy-resolved') },
                { label: '南市失镖', done: milestones.has('market-missing-escort-resolved') },
                { label: '木牌回声', done: found('side:relief-followup') },
            ],
            [
                { label: '码头搜证', done: found('wharf:cart-tracks') || found('wharf:warehouse') },
                { label: '赈粮暗仓', done: found('wharf:warehouse') },
            ],
            [
                { label: '伪造名簿', done: found('prison:guard-roster') },
                { label: '囚车留字', done: found('prison:wall-message') },
            ],
            [{ label: '少林旧影', done: false }],
        ];
        const nodes = [
            { seal: '村', place: '泽州', title: '青石村', copy: '大旱离乡，一家人收拾最后的行装。' },
            { seal: '道', place: '太行山道', title: '流民劫粮', copy: '第一次交战、第一次败北，也第一次遇见赵震。' },
            { seal: '营', place: '太行驿道', title: '押送营地', copy: '四项劳作后，雪山旧梦唤醒大悲掌残式。' },
            { seal: '林', place: '洛阳道', title: '密林夜袭', copy: '暗哨、劫囚与花丫遇险，将身世疑云推到眼前。' },
            { seal: '洛', place: '东都城外', title: '洛阳城门', copy: '流民聚在高墙之外，赈粮去向第一次露出破绽。' },
            { seal: '市', place: '洛阳南市', title: '周记木行', copy: '安顿家人，在市井委托中追查漕运与黑市。' },
            { seal: '水', place: '洛水码头', title: '赈粮暗仓', copy: '随赵震搜集船、封签与车辙证据，攻入盐栈。' },
            { seal: '狱', place: '河南府狱', title: '空囚车', copy: '铁锁未开，人已越墙，只留下“嵩山等你”。' },
            { seal: '嵩', place: '下一章', title: '嵩山少林', copy: '随周青走嵩山木路，追问大悲掌与失去的八年。' },
        ];
        const stateFor = (index: number): 'visited' | 'current' | 'next' | 'locked' => {
            if (index === 8) return chapterComplete ? 'next' : 'locked';
            if (chapterComplete) return 'visited';
            if (index < currentIndex) return 'visited';
            if (index === currentIndex) return 'current';
            return 'locked';
        };
        const visited = nodes.slice(0, 8).filter((_, index) => stateFor(index) === 'visited').length;
        const currentNode = nodes[currentIndex];
        const destination = chapterComplete || currentIndex >= 7 ? '嵩山少林' : nodes[currentIndex + 1].title;
        this.content.innerHTML = `<section class="journey-page" data-phase="${phase}">
          <header><span>第一章行程</span><strong>泽州 → 洛阳</strong></header>
          <div class="journey-summary"><div><small>当前所在</small><strong>${chapterComplete ? '洛阳 · 启程前夜' : currentNode.title}</strong></div><div><small>已历地点</small><strong>${visited} / 8</strong></div><div><small>${chapterComplete ? '下一章' : '下一站'}</small><strong>${destination}</strong></div></div>
          <div class="journey-scroll"><div class="journey-route" style="--journey-progress:${chapterComplete ? 1 : (currentIndex / 7).toFixed(3)}">${nodes.map((node, index) => {
              const state = stateFor(index);
              const stateLabel = state === 'visited' ? '已经历' : state === 'current' ? '当前' : state === 'next' ? '下一章' : '尚未抵达';
              const visibleTraces = traces[index].filter((trace) => trace.done || state === 'current' || state === 'visited');
              return `<article class="journey-node ${state}" data-journey-node="${index}" data-state="${state}"><div class="journey-pin"><i>${node.seal}</i><span></span></div><small>${String(index + 1).padStart(2, '0')} · ${node.place}</small><strong>${node.title}</strong><p>${node.copy}</p><div class="journey-traces">${visibleTraces.map((trace) => `<em class="${trace.done ? 'found' : ''}">${trace.done ? '✓' : '·'} ${trace.label}</em>`).join('') || '<em>暂无旅途记录</em>'}</div><footer>${stateLabel}</footer></article>`;
          }).join('')}</div></div>
          <div class="journey-legend"><span><i class="visited"></i>已经历</span><span><i class="current"></i>当前地点</span><span><i class="next"></i>下一章目标</span><small>行程图仅记录旅途，不提供快速传送。</small></div>
        </section>`;
    }

    private renderClues(profile: RpgProfile): void {
        if (!this.content) return;
        const known = new Set(profile.milestones);
        const evidence = (id: string, title: string, copy: string): string => `<article class="clue-node ${known.has(id) ? 'known' : 'unknown'}"><i>${known.has(id) ? '证' : '？'}</i><div><strong>${known.has(id) ? title : '尚未取得'}</strong><p>${known.has(id) ? copy : '继续探索第一章，取得对应证物或证言。'}</p></div></article>`;
        const reliefCount = ['luoyang-relief-token', 'luoyang-river-warehouse-rumor', 'wharf-seal-evidence', 'wharf-cart-route', 'luoyang-grain-bandits'].filter((id) => known.has(id)).length;
        const ambushCount = ['escort-strange-ruts', 'forest-black-feather', 'black-tassel-clue'].filter((id) => known.has(id)).length;
        const escapeCount = ['prison-lock-intact', 'prison-hidden-wire', 'prison-roof-route', 'prisoner-escaped'].filter((id) => known.has(id)).length;
        const marketCount = ['market-missing-escort', 'market-rivet-evidence', 'market-gambling-witness', 'market-missing-escort-resolved'].filter((id) => known.has(id)).length;
        const reliefRoute = known.has('relief-route-deduced');
        const reliefChain = known.has('relief-chain-deduced');
        const reliefRouteReady = ['luoyang-relief-token', 'luoyang-river-warehouse-rumor'].every((id) => known.has(id));
        const reliefChainReady = ['luoyang-relief-token', 'luoyang-river-warehouse-rumor', 'wharf-seal-evidence', 'wharf-cart-route', 'luoyang-grain-bandits'].every((id) => known.has(id));
        const ambushRoute = known.has('prisoner-ambush-deduced');
        const insideHelp = known.has('prisoner-inside-help-deduced');
        const insideHelpReady = ['prisoner-ambush-deduced', 'prison-lock-intact', 'prison-hidden-wire', 'prison-roof-route', 'prisoner-escaped'].every((id) => known.has(id));
        const solved = [reliefChain, insideHelp, known.has('market-missing-escort-resolved')].filter(Boolean).length;
        const deductionButton = (id: string, title: string, ready: boolean, progress: string): string => `<button type="button" data-deduction="${id}" ${ready ? '' : 'disabled'}><b>${title}</b><small>${ready ? '证据充分 · 点击推演' : progress}</small></button>`;
        const reliefAction = !reliefRoute
            ? deductionButton('relief-route', '推演赈粮去向', reliefRouteReady, `需要木牌与换签传闻 · 当前 ${reliefCount} / 5`)
            : !reliefChain
                ? deductionButton('relief-chain', '追查粮道幕后', reliefChainReady, `需要完整证据 · 当前 ${reliefCount} / 5`)
                : '<div class="deduction-result"><b>结论</b><strong>官仓内应 → 河阴换签 → 洛水销赃</strong><p>地方流寇只是末端。第二章应沿河阴仓与漕运账册继续追查。</p></div>';
        const ambushAction = !ambushRoute
            ? deductionButton('prisoner-ambush', '还原劫囚部署', ambushCount >= 3, `需要完整证据 · 当前 ${ambushCount} / 3`)
            : !insideHelp
                ? deductionButton('prisoner-inside-help', '推演空囚车', insideHelpReady, `复查府狱证据 · 当前 ${escapeCount} / 4`)
                : '<div class="deduction-result"><b>结论</b><strong>囚犯借局脱身，只为试探大牛</strong><p>劫囚者与无名囚犯并非同路；“嵩山等你”更像一封只写给大牛的邀约。</p></div>';
        this.content.innerHTML = `<section class="clue-board"><header><span>线索推演</span><strong>案件结论 ${solved} / 3</strong></header>
          <p class="clue-intro">证物不会自动说出真相。取得足够线索后亲自推演，可获得额外阅历，并把结论写入江湖见闻。</p>
          <section class="clue-case"><header><div><small>案一 · 泽州赈粮</small><h3>粮去了哪里？</h3></div><em>${reliefCount} / 5</em></header><div class="clue-nodes">${evidence('luoyang-relief-token', '赈粮木牌', '泽州官仓确已登记发粮。')}${evidence('luoyang-river-warehouse-rumor', '河阴换签', '漕船入仓前后吃水深浅不同。')}${evidence('wharf-seal-evidence', '双层封签', '泽州官印被河阴仓新印覆盖。')}${evidence('wharf-cart-route', '盐栈车辙', '赈粮车绕过明仓驶入废弃盐栈。')}${evidence('luoyang-grain-bandits', '半页赈粮残账', '洛水盗粮贼持有官仓暗号。')}</div>${reliefAction}</section>
          <section class="clue-case"><header><div><small>案二 · 密林劫囚与府狱脱身</small><h3>囚犯究竟在等什么？</h3></div><em>${ambushCount + escapeCount} / 7</em></header><div class="clue-nodes">${evidence('escort-strange-ruts', '尾随窄轮印', '轻车提前掌握了押送方向。')}${evidence('forest-black-feather', '墨羽暗记', '林间存在预先布置的引路标记。')}${evidence('black-tassel-clue', '乌纹刀穗', '首领与暗记属于同一组织。')}${evidence('prison-lock-intact', '铁锁未开', '囚犯并非从车门离开。')}${evidence('prison-hidden-wire', '暗槽钢丝', '他一直有能力自行脱缚。')}${evidence('prison-roof-route', '借梁越墙', '轻功远胜劫囚黑衣客。')}${evidence('prisoner-escaped', '嵩山留字', '脱身后只向大牛留下去处。')}</div>${ambushAction}</section>
          <section class="clue-case"><header><div><small>案三 · 南市失镖</small><h3>药箱是否出了洛阳？</h3></div><em>${marketCount} / 4</em></header><div class="clue-nodes">${evidence('market-missing-escort', '空药车', '送药镖车被弃在南市，药箱不知所踪。')}${evidence('market-rivet-evidence', '青灰焊砂', '断铆证明药车曾在槐巷拆修。')}${evidence('market-gambling-witness', '暮鼓证言', '目击者确认药车没有经过城门。')}${evidence('market-missing-escort-resolved', '药箱火漆', '黑市销赃与失镖药箱相互印证。')}</div>${known.has('market-missing-escort-resolved') ? '<div class="deduction-result"><b>结论</b><strong>药车未出城 → 槐巷拆修 → 黑市销赃</strong><p>繁华南市同样是灾货销赃链的一环，你的处置决定了证物与救急的先后。</p></div>' : '<div class="deduction-result"><b>调查中</b><strong>铁匠物证与赌坊证言缺一不可</strong><p>集齐两条线索后，槐巷黑市才会开放。</p></div>'}</section>
        </section>`;
    }

    private resolveDeduction(id: string): void {
        const profile = loadRpgProfile();
        const known = new Set(profile.milestones);
        const requirements: Record<string, { milestone: string; clues: string[]; reward: number; message: string }> = {
            'relief-route': { milestone: 'relief-route-deduced', clues: ['luoyang-relief-token', 'luoyang-river-warehouse-rumor'], reward: 18, message: '赈粮必经河阴：阅历 +18' },
            'relief-chain': { milestone: 'relief-chain-deduced', clues: ['relief-route-deduced', 'luoyang-relief-token', 'luoyang-river-warehouse-rumor', 'wharf-seal-evidence', 'wharf-cart-route', 'luoyang-grain-bandits'], reward: 34, message: '粮道幕后仍有官仓内应：阅历 +34' },
            'prisoner-ambush': { milestone: 'prisoner-ambush-deduced', clues: ['escort-strange-ruts', 'forest-black-feather', 'black-tassel-clue'], reward: 22, message: '劫囚部署已还原：阅历 +22' },
            'prisoner-inside-help': { milestone: 'prisoner-inside-help-deduced', clues: ['prisoner-ambush-deduced', 'prison-lock-intact', 'prison-hidden-wire', 'prison-roof-route', 'prisoner-escaped'], reward: 30, message: '空囚车的矛盾已经解开：阅历 +30' },
        };
        const deduction = requirements[id];
        if (!deduction || known.has(deduction.milestone) || !deduction.clues.every((clue) => known.has(clue))) return;
        unlockMilestone(deduction.milestone);
        gainExperience(deduction.reward);
        this.showNotice(deduction.message);
        this.render();
    }

    private renderCodex(profile: RpgProfile): void {
        if (!this.content) return;
        const unlocked = new Set(profile.milestones);
        const count = CODEX_ENTRIES.filter((entry) => unlocked.has(entry.id)).length;
        this.content.innerHTML = `<section class="rpg-list-page codex-page"><header><span>江湖见闻</span><strong>已发现 ${count} / ${CODEX_ENTRIES.length}</strong></header><div class="codex-grid">${CODEX_ENTRIES.map((entry, index) => { const known = unlocked.has(entry.id); return `<article class="${known ? 'known' : 'unknown'}"><span>${known ? entry.group : '未解'}</span><i>${String(index + 1).padStart(2, '0')}</i><strong>${known ? entry.title : '？？？'}</strong><p>${known ? entry.copy : entry.hint}</p><small>${known ? '已记录' : '尚未发现'}</small></article>`; }).join('')}</div></section>`;
    }

    private renderBestiary(profile: RpgProfile): void {
        if (!this.content) return;
        const discovered = ENEMY_ARCHIVE.filter((entry) => (profile.bestiary[entry.id]?.seen ?? 0) > 0).length;
        const defeated = ENEMY_ARCHIVE.filter((entry) => (profile.bestiary[entry.id]?.defeated ?? 0) > 0).length;
        this.content.innerHTML = `<section class="rpg-list-page bestiary-page"><header><span>敌情录</span><strong>发现 ${discovered} / ${ENEMY_ARCHIVE.length}　击破 ${defeated} / ${ENEMY_ARCHIVE.length}</strong></header><p class="bestiary-intro">遭遇敌人后记录身份与招式；亲自击破后补全应对法和战利品。记录随角色存档保存。</p><div class="bestiary-grid">${ENEMY_ARCHIVE.map((entry, index) => {
            const record = profile.bestiary[entry.id] ?? { seen: 0, defeated: 0 };
            const seen = record.seen > 0;
            const beaten = record.defeated > 0;
            return `<article class="${seen ? beaten ? 'defeated' : 'seen' : 'unknown'}" data-enemy-id="${entry.id}"><i>${seen ? entry.mark : '？'}</i><div class="bestiary-copy"><header><span>${seen ? entry.group : '未知'}</span><strong>${seen ? entry.name : '？？？'}</strong><small>编号 ${String(index + 1).padStart(2, '0')}</small></header><b>${seen ? entry.region : entry.hint}</b><p>${seen ? entry.profile : '尚未遭遇，无法辨认。'}</p>${seen ? `<dl><div><dt>招式</dt><dd>${entry.tactic}</dd></div><div><dt>应对</dt><dd>${beaten ? entry.counter : '击破后补全'}</dd></div><div><dt>所得</dt><dd>${beaten ? entry.spoil : '击破后补全'}</dd></div></dl><footer><span>遭遇 ${record.seen} 次</span><strong>${beaten ? `击破 ${record.defeated} 次` : '尚未击破'}</strong></footer>` : ''}</div></article>`;
        }).join('')}</div></section>`;
    }

    private renderSaves(): void {
        if (!this.content) return;
        const slots = readSaveSlots();
        this.content.innerHTML = `<section class="rpg-list-page"><header><span>存取进度</span><strong>自动存档持续启用</strong></header><div class="save-slots">${slots.map((slot, index) => slot ? `<article><span>档位 ${index + 1}</span><div><strong>${slot.checkpoint}</strong><small>等级 ${slot.level}　${this.formatTime(slot.playSeconds)}　${new Date(slot.savedAt).toLocaleString('zh-CN')}</small></div><nav><button data-save-slot="${index}">覆盖</button><button data-load-slot="${index}">读取</button><button data-delete-slot="${index}">删除</button></nav></article>` : `<article class="empty"><span>档位 ${index + 1}</span><div><strong>空档位</strong><small>可保存当前章节检查点</small></div><nav><button data-save-slot="${index}">保存</button></nav></article>`).join('')}</div><p class="save-note">手动存档会同时记录章节阶段、角色状态、背包、装备、武学和已拾取物品。</p></section>`;
    }

    private renderCompactHud(): void {
        const element = document.getElementById('inventory-list');
        if (!element) return;
        const profile = loadRpgProfile();
        const visible = Object.entries(profile.inventory).filter(([id, quantity]) => quantity > 0 && ITEM_DEFINITIONS[id]).slice(0, 3);
        element.textContent = visible.length ? visible.map(([id, quantity]) => `${ITEM_DEFINITIONS[id].name}${quantity > 1 ? `×${quantity}` : ''}`).join(' · ') : '空';
    }

    private startPlayTimer(): void {
        if (typeof window === 'undefined' || this.playTimer !== null) return;
        this.playTimer = window.setInterval(() => {
            const profile = loadRpgProfile();
            profile.playSeconds += 10;
            saveRpgProfile(profile, false);
        }, 10000);
    }

    private showNotice(copy: string): void {
        const notice = document.getElementById('rpg-menu-notice');
        if (!notice) return;
        notice.textContent = copy;
        notice.hidden = false;
        window.setTimeout(() => { notice.hidden = true; }, 1800);
    }

    private formatTime(seconds: number): string {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor(seconds % 3600 / 60);
        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    }

    private onKeyDown(event: EventKeyboard): void {
        if (document.getElementById('system-menu')?.hidden === false) return;
        if (event.keyCode === KeyCode.KEY_C) { this.open ? this.hide() : this.show('status'); return; }
        if (event.keyCode === KeyCode.ESCAPE && this.open) this.hide();
    }
}
