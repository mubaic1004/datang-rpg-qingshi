import {
    _decorator,
    Camera,
    Color,
    Component,
    DirectionalLight,
    find,
    gfx,
    instantiate,
    Label,
    Layers,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Prefab,
    primitives,
    resources,
    Texture2D,
    Vec3,
    Vec4,
    utils,
} from 'cc';
import { PlayerController } from './PlayerController';
import { InteractionController } from './InteractionController';
import { BattleController } from './BattleController';
import { ChapterController } from './ChapterController';
import { RpgController } from './RpgController';
import { StoryMapController } from './StoryMapController';
import { AudioController } from './AudioController';
import { ShopController } from './ShopController';
import { PROFILE_KEY, readSaveSlots, restoreSaveSlot } from './RpgData';
import type { DialogueTarget, PickupTarget } from './InteractionController';

const { ccclass, property } = _decorator;

type TextureKey =
    | 'loess'
    | 'plaster'
    | 'flagstone'
    | 'roof'
    | 'wood'
    | 'field'
    | 'rock'
    | 'thatch'
    | 'backdrop'
    | 'player'
    | 'playerWalk'
    | 'family';

type BoxSpec = {
    name: string;
    position: Vec3;
    scale: Vec3;
    color: Color;
    rotation?: Vec3;
    parent?: Node;
    texture?: TextureKey;
    tiling?: [number, number];
    uvOffset?: [number, number];
    transparent?: boolean;
};

type WindMotion = {
    node: Node;
    baseRotation: Vec3;
    phase: number;
    amplitude: number;
    speed: number;
};

type DustMotion = {
    node: Node;
    origin: Vec3;
    phase: number;
    radius: number;
    speed: number;
};

type NpcMotion = {
    node: Node;
    basePosition: Vec3;
    baseScale: Vec3;
    phase: number;
    speed: number;
    amplitude: number;
};

@ccclass('GameManager')
export class GameManager extends Component {
    @property({ type: Prefab })
    public cubePrfb: Prefab | null = null;

    // 保留官方示例中已经序列化的字段，避免破坏场景引用。
    @property
    public roadLength = 50;

    @property({ type: Node })
    public startMenu: Node | null = null;

    @property({ type: PlayerController })
    public playerCtrl: PlayerController | null = null;

    @property({ type: Label })
    public stepsLabel: Label | null = null;

    private villageRoot: Node | null = null;
    private readonly artTextures = new Map<TextureKey, Texture2D>();
    private readonly materialCache = new Map<string, Material>();
    private readonly cylinderMeshCache = new Map<string, Mesh>();
    private gableMesh: Mesh | null = null;
    private quadMesh: Mesh | null = null;
    private ridgeMesh: Mesh | null = null;
    private readonly windMotions: WindMotion[] = [];
    private readonly dustMotions: DustMotion[] = [];
    private readonly npcMotions: NpcMotion[] = [];
    private readonly pickupTargets: PickupTarget[] = [];
    private cameraNode: Node | null = null;
    // Side-on 2.5D framing: the camera follows the road horizontally while
    // keeping the painted mountain and architecture layers stable in depth.
    private readonly cameraOffset = new Vec3(0, 5.1, 16.8);
    private readonly cameraPosition = new Vec3();
    private readonly cameraDesired = new Vec3();
    private readonly cameraLookAt = new Vec3();
    private animationTime = 0;

    start(): void {
        this.prepareOriginalScene();
        this.configureCamera();
        this.configureLighting();
        this.configureAtmosphere();
        this.configureShadows();
        void this.loadArtAssets().then(() => {
            const storedChapterBeforeBoot = typeof window === 'undefined' ? null : window.localStorage.getItem('datang-rpg-chapter-one-v1');
            this.buildVillage();
            this.buildPlayerArt();
            this.setupInteractions();
            this.setupLocalFullFlowNavigation();
            this.setupBattle();
            this.setupRpgSystems();
            this.setupStoryMaps();
            this.setupShops();
            this.setupAudio();
            // Chapter restoration can immediately dispatch battle/map/profile
            // events, so every consumer must be listening before it runs.
            this.setupChapter();
            this.setupTitleScreen(storedChapterBeforeBoot);
            this.setupSystemMenu();
            console.info('[QingshiVillage] 青石村正式美术第一版已生成。');
        });
    }

    update(deltaTime: number): void {
        this.animationTime += Math.min(deltaTime, 0.05);
        this.updateCameraFollow(deltaTime);

        this.windMotions.forEach((motion) => {
            if (!motion.node.isValid) return;
            const wave = Math.sin(this.animationTime * motion.speed + motion.phase);
            motion.node.setRotationFromEuler(
                motion.baseRotation.x + wave * motion.amplitude * 0.28,
                motion.baseRotation.y,
                motion.baseRotation.z + wave * motion.amplitude,
            );
        });

        this.dustMotions.forEach((motion) => {
            if (!motion.node.isValid) return;
            const time = this.animationTime * motion.speed + motion.phase;
            motion.node.setPosition(
                motion.origin.x + Math.sin(time) * motion.radius,
                motion.origin.y + Math.sin(time * 0.63) * 0.18,
                motion.origin.z + Math.cos(time * 0.72) * motion.radius * 0.42,
            );
        });

        this.npcMotions.forEach((motion) => {
            if (!motion.node.isValid) return;
            const breath = Math.sin(this.animationTime * motion.speed + motion.phase);
            motion.node.setPosition(
                motion.basePosition.x,
                motion.basePosition.y + Math.abs(breath) * motion.amplitude,
                motion.basePosition.z,
            );
            motion.node.setScale(
                motion.baseScale.x * (1 + breath * 0.006),
                motion.baseScale.y * (1 - breath * 0.004),
                motion.baseScale.z,
            );
            motion.node.setRotationFromEuler(0, 0, breath * motion.amplitude * 28);
        });
    }

    private updateCameraFollow(deltaTime: number): void {
        if (!this.cameraNode || !this.playerCtrl) return;
        const target = this.playerCtrl.node.worldPosition;
        const cameraX = Math.max(-5.5, Math.min(5.5, target.x + this.cameraOffset.x));
        this.cameraDesired.set(cameraX, this.cameraOffset.y, this.cameraOffset.z);
        this.cameraNode.getPosition(this.cameraPosition);
        Vec3.lerp(this.cameraPosition, this.cameraPosition, this.cameraDesired, 1 - Math.exp(-deltaTime * 5));
        this.cameraNode.setPosition(this.cameraPosition);
        this.cameraLookAt.set(cameraX, 2.45, 0);
        this.cameraNode.lookAt(this.cameraLookAt);
    }

    private prepareOriginalScene(): void {
        const canvas = find('Canvas');
        if (canvas) canvas.active = false;

        const oldBody = find('Player/Body');
        if (oldBody) oldBody.active = false;

        this.node.removeAllChildren();
        this.windMotions.length = 0;
        this.dustMotions.length = 0;
        this.npcMotions.length = 0;
        this.pickupTargets.length = 0;
        this.animationTime = 0;
        this.villageRoot = new Node('QingshiVillage_ArtPass01');
        this.node.addChild(this.villageRoot);
    }

    private async loadArtAssets(): Promise<void> {
        const paths: Record<TextureKey, string> = {
            loess: 'art/textures/loess-v1/texture',
            plaster: 'art/textures/plaster-v1/texture',
            flagstone: 'art/textures/flagstone-v1/texture',
            roof: 'art/textures/roof-tiles-v1/texture',
            wood: 'art/textures/wood-v1/texture',
            field: 'art/textures/dry-field-v1/texture',
            rock: 'art/textures/mountain-rock-v1/texture',
            thatch: 'art/textures/thatch-v1/texture',
            backdrop: 'art/backgrounds/qingshi-village-matte-v1/texture',
            player: 'art/characters/niu-daniu-idle-v1/texture',
            playerWalk: 'art/characters/niu-daniu-walk-v3-normalized/texture',
            family: 'art/characters/qingshi-family-v1/texture',
        };

        await Promise.all((Object.keys(paths) as TextureKey[]).map(async (key) => {
            const texture = await this.loadTexture(paths[key]);
            if (!texture) return;
            texture.setWrapMode(gfx.Address.WRAP, gfx.Address.WRAP);
            this.artTextures.set(key, texture);
        }));

    }

    private loadTexture(path: string): Promise<Texture2D | null> {
        return new Promise((resolve) => {
            resources.load(path, Texture2D, (error, texture) => {
                if (error) {
                    console.warn(`[QingshiVillage] 贴图加载失败：${path}`, error);
                    resolve(null);
                    return;
                }
                resolve(texture);
            });
        });
    }

    private configureCamera(): void {
        const scene = this.node.scene;
        const cameraNode = find('Player/Camera');
        if (!scene || !cameraNode) {
            console.warn('[QingshiVillage] 未找到主摄像机。');
            return;
        }

        cameraNode.setParent(scene);
        this.cameraNode = cameraNode;
        cameraNode.setPosition(this.cameraOffset);
        cameraNode.lookAt(new Vec3(0, 2.45, 0));

        const camera = cameraNode.getComponent(Camera);
        if (!camera) return;
        camera.projection = Camera.ProjectionType.ORTHO;
        camera.orthoHeight = 5.45;
        camera.near = 0.1;
        camera.far = 100;
        camera.clearColor = new Color(222, 207, 174, 255);
        camera.visibility = Layers.Enum.DEFAULT | Layers.Enum.UI_3D;
    }

    private configureLighting(): void {
        const lightNode = find('Main Light');
        if (!lightNode) return;
        lightNode.setRotationFromEuler(-48, -38, 0);
        const light = lightNode.getComponent(DirectionalLight);
        if (light) {
            light.color = new Color(255, 224, 178, 255);
            light.illuminance = 52000;
        }
    }

    private configureAtmosphere(): void {
        const scene = this.node.scene;
        if (!scene) return;
        const fog = scene.globals.fog;
        fog.type = 0;
        fog.fogColor = new Color(208, 194, 163, 255);
        fog.fogStart = 22;
        fog.fogEnd = 52;
        fog.enabled = true;
        scene.globals.ambient.skyLightingColor = new Color(198, 181, 150, 255);
        scene.globals.ambient.groundLightingColor = new Color(72, 68, 60, 255);
    }

    private configureShadows(): void {
        const scene = this.node.scene;
        if (!scene) return;

        // ShadowType.ShadowMap = 1. A 2K map gives the near village readable
        // contact shadows without spending pixels on the distant ridge.
        scene.globals.shadows.type = 1;
        scene.globals.shadows.shadowMapSize = 2048;
        scene.globals.shadows.maxReceived = 2;
        scene.globals.shadows.enabled = true;

        const light = find('Main Light')?.getComponent(DirectionalLight);
        if (!light) return;
        light.shadowEnabled = true;
        light.shadowPcf = 2;
        light.shadowBias = 0.0008;
        light.shadowNormalBias = 0.02;
        light.shadowSaturation = 0.72;
        light.shadowFixedArea = true;
        light.shadowNear = 0.1;
        light.shadowFar = 60;
        light.shadowOrthoSize = 24;
    }

    private buildVillage(): void {
        if (!this.villageRoot) return;

        const paper = new Color(221, 207, 178, 255);
        const earth = new Color(164, 122, 82, 255);
        const earthDark = new Color(112, 82, 58, 255);
        const stone = new Color(120, 111, 97, 255);
        const wood = new Color(92, 72, 52, 255);
        const ink = new Color(35, 44, 44, 255);
        const jade = new Color(69, 108, 100, 255);
        const cinnabar = new Color(167, 68, 54, 255);

        if (this.artTextures.has('backdrop')) {
            this.buildPaintedMatteVillage(wood, earthDark, stone);
            return;
        }

        this.spawnBox({ name: 'Ground', position: new Vec3(0, -0.55, -8), scale: new Vec3(72, 1, 58), color: earth, texture: 'loess', tiling: [30, 20] });
        this.spawnBox({ name: 'VillagePlateau', position: new Vec3(0, -0.05, -2.5), scale: new Vec3(52, 0.35, 20), color: paper, texture: 'plaster', tiling: [17, 7] });
        this.spawnBox({ name: 'EastField', position: new Vec3(20.5, 0, 2.2), scale: new Vec3(9, 0.25, 5.4), color: earthDark, texture: 'field', tiling: [5, 3] });
        this.spawnBox({ name: 'WestField', position: new Vec3(-20.5, 0, 2.35), scale: new Vec3(9, 0.22, 5.2), color: earthDark, texture: 'field', tiling: [5, 3] });

        this.buildPath(stone);
        this.buildHouse('NiuHouse', new Vec3(-10.8, 0, -3.5), earth, wood, ink, 1.05);
        this.buildHouse('WestHouse', new Vec3(-16.2, 0, -4.15), earthDark, wood, ink, 0.82);
        this.buildHouse('EastHouse', new Vec3(-4.9, 0, -4.0), earth, wood, ink, 0.88);
        this.buildHouse('GrainHouse', new Vec3(1.1, 0, -3.85), earthDark, wood, ink, 0.78);
        this.buildHouse('UpperHouse', new Vec3(7.0, 0, -4.2), earth, wood, ink, 0.86);
        this.buildHouse('BackHouse', new Vec3(12.7, 0, -4.5), earthDark, wood, ink, 0.74);
        this.buildHouse('Workshop', new Vec3(18.0, 0, -3.75), earth, wood, ink, 0.82);

        this.buildCourtyard(new Vec3(-10.8, 0, -2.05), wood, stone, 6.2, 4.8);
        this.buildCourtyard(new Vec3(7.2, 0, -2.7), wood, stone, 5.4, 4.2);
        this.buildDryWell(new Vec3(-3.9, 0, 2.25), stone, ink);
        this.buildMarketStall(new Vec3(4.0, 0, -0.2), wood, earthDark);
        this.buildHandCart(new Vec3(10.2, 0, 0.9), wood, stone);
        this.buildVillageGate(new Vec3(23.8, 0, 0.15), wood, stone);
        this.buildClothesLine(new Vec3(-12.1, 0, -0.45), wood, new Color(184, 169, 139, 255), new Color(116, 74, 61, 255));

        this.buildFieldCracks(new Vec3(20.5, 0.18, 2.2), ink);
        this.buildFieldRows(new Vec3(20.5, 0.22, 2.2), earthDark);
        this.buildFieldRows(new Vec3(-20.5, 0.22, 2.35), earthDark);
        this.buildFence(new Vec3(17.2, 0, 0.85), wood);
        this.buildFence(new Vec3(-24.0, 0, 1.0), wood);
        this.buildDeadTree(new Vec3(-22.8, 0, -0.25), wood);
        this.buildDeadTree(new Vec3(22.2, 0, -0.4), wood);
        this.buildDistantTerraces(stone, earthDark);
        this.buildCliffs(stone, jade);
        this.buildRockCluster(new Vec3(-18.7, 0.1, -1.2), stone, 0.68);
        this.buildRockCluster(new Vec3(15.5, 0.1, -1.8), stone, 0.58);
        this.buildVillageProps(wood, earthDark, stone, paper);
        this.buildDepartureProps(wood, earthDark, paper);
        this.buildFamilyNpcs(wood, earthDark, stone);
        this.buildInteractivePickups(wood, earthDark, stone);
        this.buildVillageStoryProps(wood, earthDark, stone);
        this.buildDryGrassField(wood);
        this.buildDustMotes();

        this.buildForegroundFrame(wood, stone, ink);
    }

    private buildPaintedMatteVillage(wood: Color, earth: Color, stone: Color): void {
        // A pre-rendered hand-painted field is the primary scene, matching the
        // classic Chinese RPG pipeline: rich static art plus readable 2D actors.
        this.spawnQuad({
            name: 'QingshiVillage_PaintedMatte',
            position: new Vec3(0, 3.1, -9.5),
            scale: new Vec3(34, 14.8, 0.03),
            color: Color.WHITE,
            texture: 'backdrop',
            tiling: [1, -1],
            uvOffset: [0, 1],
            transparent: true,
        });

        // A narrow invisible stage gives foreground props stable world depth;
        // all visual ground detail remains in the matte painting.
        this.spawnBox({
            name: 'PaintedWalkLane',
            position: new Vec3(0, -0.12, 2.4),
            scale: new Vec3(28, 0.08, 4.8),
            color: new Color(146, 111, 76, 0),
            transparent: true,
        });

        this.buildFamilyNpcs(wood, earth, stone);
        this.buildInteractivePickups(wood, earth, stone);
        this.buildVillageStoryProps(wood, earth, stone);
        this.buildDustMotes();
    }

    private buildVillageStoryProps(wood: Color, earth: Color, stone: Color): void {
        const well = new Node('StoryProp_DryWell');
        well.setPosition(0.05, 0.08, 2.58);
        this.villageRoot?.addChild(well);
        for (let index = 0; index < 8; index += 1) {
            const angle = index / 8 * Math.PI * 2;
            this.spawnBox({
                name: `WellStone_${index}`,
                position: new Vec3(Math.cos(angle) * .48, .24, Math.sin(angle) * .34),
                scale: new Vec3(.42, .32, .32),
                color: index % 2 ? stone : new Color(103, 95, 83, 255),
                texture: 'rock',
                rotation: new Vec3(0, -index * 45, index % 2 ? 5 : -4),
                parent: well,
            });
        }
        this.spawnCylinder({ name: 'WellBottom', position: new Vec3(0, .12, 0), scale: new Vec3(.72, .15, .72), color: new Color(38, 35, 31, 255), texture: 'rock', parent: well }, .5, .5, 16);

        const bell = new Node('StoryProp_VillageBell');
        bell.setPosition(3.05, 0.05, 2.5);
        this.villageRoot?.addChild(bell);
        this.spawnBox({ name: 'BellPostL', position: new Vec3(-.48, .92, 0), scale: new Vec3(.15, 1.85, .16), color: wood, texture: 'wood', parent: bell });
        this.spawnBox({ name: 'BellPostR', position: new Vec3(.48, .92, 0), scale: new Vec3(.15, 1.85, .16), color: wood, texture: 'wood', parent: bell });
        this.spawnBox({ name: 'BellBeam', position: new Vec3(0, 1.75, 0), scale: new Vec3(1.2, .14, .18), color: wood, texture: 'wood', parent: bell });
        this.spawnCylinder({ name: 'BronzeBell', position: new Vec3(0, 1.16, 0), scale: new Vec3(.42, .58, .42), color: new Color(119, 91, 49, 255), texture: 'wood', parent: bell }, .34, .52, 12);

        const board = new Node('StoryProp_ReliefBoard');
        board.setPosition(5.45, 0.04, 2.46);
        this.villageRoot?.addChild(board);
        this.spawnBox({ name: 'BoardPostL', position: new Vec3(-.58, .75, 0), scale: new Vec3(.14, 1.5, .14), color: wood, texture: 'wood', parent: board });
        this.spawnBox({ name: 'BoardPostR', position: new Vec3(.58, .75, 0), scale: new Vec3(.14, 1.5, .14), color: wood, texture: 'wood', parent: board });
        this.spawnBox({ name: 'ReliefBoard', position: new Vec3(0, 1.1, 0), scale: new Vec3(1.45, .92, .12), color: earth, texture: 'wood', parent: board });
        this.spawnBox({ name: 'ReliefPaper', position: new Vec3(-.08, 1.12, .075), scale: new Vec3(1.05, .65, .025), color: new Color(210, 194, 155, 242), transparent: true, parent: board });
    }

    private buildInteractivePickups(wood: Color, earth: Color, stone: Color): void {
        const rationPosition = new Vec3(-6.45, 0.18, 2.45);
        const rationRoot = new Node('Pickup_RationBundle');
        rationRoot.setPosition(rationPosition);
        this.villageRoot?.addChild(rationRoot);
        this.spawnCylinder({ name: 'Ration_Sack', position: new Vec3(0, 0.25, 0), scale: new Vec3(0.48, 0.5, 0.34), color: new Color(189, 158, 112, 255), texture: 'thatch', parent: rationRoot }, 0.34, 0.5, 10);
        this.spawnBox({ name: 'Ration_Tie', position: new Vec3(0, 0.48, 0), scale: new Vec3(0.42, 0.06, 0.37), color: earth, texture: 'wood', parent: rationRoot });
        this.pickupTargets.push({ id: 'opening-ration-bundle', item: '干粮包', description: '王婶包好的杂粮饼，足够一家人路上吃两日。', position: rationPosition, node: rationRoot });

        const flintPosition = new Vec3(-2.75, 0.18, 2.55);
        const flintRoot = new Node('Pickup_Flint');
        flintRoot.setPosition(flintPosition);
        this.villageRoot?.addChild(flintRoot);
        this.spawnBox({ name: 'Flint_Stone_A', position: new Vec3(-0.1, 0.13, 0), scale: new Vec3(0.34, 0.2, 0.28), color: stone, texture: 'rock', rotation: new Vec3(8, 20, -7), parent: flintRoot });
        this.spawnBox({ name: 'Flint_Stone_B', position: new Vec3(0.14, 0.14, 0.03), scale: new Vec3(0.31, 0.18, 0.24), color: new Color(85, 78, 69, 255), texture: 'rock', rotation: new Vec3(-5, -18, 12), parent: flintRoot });
        this.pickupTargets.push({ id: 'opening-flint', item: '火镰石', description: '边缘磨得发亮，生火时正用得上。', position: flintPosition, node: flintRoot });
    }

    private setupInteractions(): void {
        if (!this.playerCtrl) return;
        const dialogues: DialogueTarget[] = [
            { id: 'niu-bo', name: '牛伯', portrait: 'portraits/niu-bo.png', position: new Vec3(-10.2, 0.16, 1.55), lines: ['大牛，把扁担捆牢些。天黑前能走多远，就走多远。', '路上照看好二虎和花丫，我和你娘跟在后头。'] },
            { id: 'wang-shen', name: '王婶', portrait: 'portraits/wang-shen.png', position: new Vec3(-8.2, 0.16, 1.15), lines: ['锅底那点干粮我都包好了。你先收进包袱，别落下。', '到了洛阳，咱们再想办法。'] },
            { id: 'er-hu', name: '二虎', portrait: 'portraits/er-hu.png', position: new Vec3(-3.7, 0.16, 1.55), lines: ['哥，洛阳真有比村口还高的城门吗？', '我不怕走远路，你别总把我当小孩。'] },
            { id: 'hua-ya', name: '花丫', portrait: 'portraits/hua-ya.png', position: new Vec3(-2.0, 0.16, 1.85), lines: ['大牛哥，井里真的一滴水也没有了吗？', '我把最好看的石子带上了，路上给你。'] },
            { id: 'village-dry-well', name: '干涸村井', portrait: 'cinematics/qingshi-drought-v1.png', prompt: '查看干涸村井', position: new Vec3(.05, .16, 2.58), lines: ['井绳垂到底，只碰到一声干涩的石响。井壁原本湿润的苔痕已经缩成灰线。', '第七层井砖上刻着去年、前年和更早的水位。大牛把手伸到最深的一道刻痕下，仍摸不到半点潮气。'] },
            { id: 'village-relief-bell', name: '村长铜钟', portrait: 'cinematics/qingshi-drought-v1.png', prompt: '查看村长铜钟', position: new Vec3(3.05, .16, 2.5), lines: ['铜钟边缘被敲出一道新裂口。今晨那一声“颗粒无收”，全村每户都听见了。', '钟槌上缠着一截旧红布。村长说，下次敲钟若不是赈粮到了，便是青石村又有人要离乡。'] },
            { id: 'village-relief-board', name: '赈济旧榜', portrait: 'cinematics/qingshi-drought-v1.png', prompt: '查看赈济旧榜', position: new Vec3(5.45, .16, 2.46), lines: ['榜上仍贴着三个月前的赈济名册，纸边已经被风沙磨薄。牛家五口都在册上，领粮一栏却始终空着。', '大牛揭下快要脱落的抄页。上面的泽州仓号，也许到了洛阳还能问出粮究竟去了哪里。'] },
        ];
        const controller = this.getComponent(InteractionController) ?? this.addComponent(InteractionController);
        if (controller) controller.configure(this.playerCtrl, dialogues, this.pickupTargets);
    }

    /**
     * Local regression helper: browser automation cannot hold a movement key
     * long enough for the Cocos input loop, so this moves only the player to
     * the next real village target. Dialogue, pickup and chapter progression
     * still run through their normal interaction code.
     */
    private setupLocalFullFlowNavigation(): void {
        if (!this.playerCtrl || typeof window === 'undefined' || typeof document === 'undefined') return;
        const localHosts = new Set(['localhost', '127.0.0.1', '127.0.0.2', '127.0.0.3', '::1']);
        if (!localHosts.has(window.location.hostname) || new URLSearchParams(window.location.search).get('fullFlowTest') !== '1') return;
        document.getElementById('qa-village-next-target')?.remove();
        const targets = [
            { label: '干涸村井', position: new Vec3(.05, .16, 2.58) },
            { label: '村长铜钟', position: new Vec3(3.05, .16, 2.5) },
            { label: '赈济旧榜', position: new Vec3(5.45, .16, 2.46) },
            { label: '干粮包', position: new Vec3(-6.45, 0.18, 2.45) },
            { label: '火镰石', position: new Vec3(-2.75, 0, 2.55) },
            { label: '花丫', position: new Vec3(-2.0, 0, 1.85) },
            { label: '二虎', position: new Vec3(-3.7, 0, 1.55) },
            { label: '王婶', position: new Vec3(-8.2, 0, 1.15) },
            { label: '牛伯', position: new Vec3(-10.2, 0, 1.55) },
        ];
        let index = 0;
        const button = document.createElement('button');
        button.id = 'qa-village-next-target';
        button.type = 'button';
        button.textContent = `QA 定位：${targets[index].label}`;
        button.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9999;padding:9px 13px;color:#fff4d1;border:1px solid #d3b568;background:#64382f;font:12px Microsoft YaHei;cursor:pointer';
        button.addEventListener('click', () => {
            const target = targets[Math.min(index, targets.length - 1)];
            this.playerCtrl?.node.setPosition(target.position);
            index = Math.min(index + 1, targets.length);
            button.textContent = index < targets.length ? `QA 定位：${targets[index].label}` : 'QA 定位：村庄目标完成';
        });
        document.body.appendChild(button);
    }

    private setupBattle(): void {
        if (!this.playerCtrl) return;
        const controller = this.getComponent(BattleController) ?? this.addComponent(BattleController);
        controller.configure(this.playerCtrl);
    }

    private setupChapter(): void {
        if (!this.playerCtrl) return;
        const controller = this.getComponent(ChapterController) ?? this.addComponent(ChapterController);
        controller.configure(this.playerCtrl);
    }

    private setupRpgSystems(): void {
        if (!this.playerCtrl) return;
        const controller = this.getComponent(RpgController) ?? this.addComponent(RpgController);
        controller.configure(this.playerCtrl);
    }

    private setupStoryMaps(): void {
        if (!this.playerCtrl) return;
        const controller = this.getComponent(StoryMapController) ?? this.addComponent(StoryMapController);
        controller.configure(this.playerCtrl);
    }

    private setupShops(): void {
        const controller = this.getComponent(ShopController) ?? this.addComponent(ShopController);
        controller.configure();
    }

    private setupAudio(): void {
        const controller = this.getComponent(AudioController) ?? this.addComponent(AudioController);
        controller.configure();
    }

    private setupTitleScreen(storedChapterBeforeBoot: string | null): void {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;
        const root = document.getElementById('title-screen');
        if (!root) return;
        const params = new URLSearchParams(window.location.search);
        const bypassKeys = ['qa', 'freshFlowTest', 'battleTest', 'combatTest', 'choiceTest', 'reliefTest', 'newGame', 'continue'];
        const bypass = bypassKeys.some((key) => params.has(key));
        if (bypass) {
            root.hidden = true;
            if (params.has('newGame') || params.has('continue')) {
                params.delete('newGame');
                params.delete('continue');
                const query = params.toString();
                window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
            }
            return;
        }

        let chapter: { checkpoint?: string; phase?: string } = {};
        try { chapter = storedChapterBeforeBoot ? JSON.parse(storedChapterBeforeBoot) as typeof chapter : {}; } catch {}
        const hadProgress = Boolean(storedChapterBeforeBoot);
        const continueButton = document.getElementById('title-continue') as HTMLButtonElement | null;
        const continueCopy = document.getElementById('title-continue-copy');
        if (continueButton) continueButton.disabled = !hadProgress;
        if (continueCopy) continueCopy.textContent = hadProgress ? `${chapter.checkpoint ?? '当前进度'} · ${chapter.phase === 'complete' ? '第一章终章' : '自动存档'}` : '尚无自动存档';

        const formatTime = (seconds: number): string => `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}`;
        const slots = readSaveSlots();
        const slotList = document.getElementById('title-slot-list');
        if (slotList) slotList.innerHTML = slots.map((slot, index) => slot
            ? `<button class="title-slot" type="button" data-title-slot="${index}"><i>${index + 1}</i><span><b>${slot.checkpoint}</b><small>${new Date(slot.savedAt).toLocaleString('zh-CN', { hour12: false })}</small></span><em>Lv.${slot.level}　${formatTime(slot.playSeconds)}</em></button>`
            : `<button class="title-slot" type="button" disabled><i>${index + 1}</i><span><b>空档位</b><small>尚未建立手动存档</small></span><em>—</em></button>`).join('');

        const closeTitle = (): void => {
            root.hidden = true;
            document.dispatchEvent(new CustomEvent('datang:title-closed'));
            const blockingOverlay = ['chapter-cinematic', 'camp-panel', 'battle-screen', 'story-map', 'rpg-menu', 'shop-panel'].some((id) => document.getElementById(id)?.hidden === false);
            if (!blockingOverlay) this.playerCtrl?.setInputActive(true);
        };
        continueButton?.addEventListener('click', () => { if (hadProgress) closeTitle(); });
        document.getElementById('title-new-game')?.addEventListener('click', () => {
            if (hadProgress && !window.confirm('开始新的旅程？当前自动存档会被覆盖，三个手动档位仍会保留。')) return;
            if (!hadProgress) { closeTitle(); return; }
            window.localStorage.removeItem('datang-rpg-chapter-one-v1');
            window.localStorage.removeItem('datang-rpg-qingshi-pickups-v1');
            window.localStorage.removeItem(PROFILE_KEY);
            const url = new URL(window.location.href);
            url.searchParams.set('newGame', '1');
            window.location.replace(url.toString());
        });
        slotList?.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-title-slot]');
            if (!button?.dataset.titleSlot) return;
            const index = Number(button.dataset.titleSlot);
            if (!restoreSaveSlot(index)) return;
            const url = new URL(window.location.href);
            url.searchParams.set('continue', '1');
            window.location.replace(url.toString());
        });
        document.addEventListener('keydown', (event) => {
            if (root.hidden) return;
            if (document.getElementById('system-menu')?.hidden === false) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                (hadProgress ? continueButton : document.getElementById('title-new-game'))?.click();
            }
            if (/^[1-3]$/.test(event.key)) {
                event.preventDefault();
                slotList?.querySelector<HTMLButtonElement>(`[data-title-slot="${Number(event.key) - 1}"]`)?.click();
            }
        }, true);
        root.hidden = false;
        this.playerCtrl?.setInputActive(false);
    }

    private setupSystemMenu(): void {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;
        const root = document.getElementById('system-menu');
        if (!root) return;
        type MenuOrigin = 'title' | 'game';
        let origin: MenuOrigin = 'game';
        const autoKey = 'datang-rpg-cinematic-auto-v1';
        const speedKey = 'datang-rpg-battle-speed-v1';
        const speeds = [1, 1.5, 2];
        const audioButton = document.getElementById('system-audio');
        const autoButton = document.getElementById('system-auto');
        const speedButton = document.getElementById('system-battle-speed');
        const fullscreenButton = document.getElementById('system-fullscreen');

        const currentSpeed = (): number => {
            const stored = Number(window.localStorage.getItem(speedKey));
            return speeds.includes(stored) ? stored : 1;
        };
        const setValue = (button: HTMLElement | null, copy: string): void => {
            const value = button?.querySelector('strong');
            if (value) value.textContent = copy;
        };
        const render = (): void => {
            const level = document.getElementById('audio-toggle')?.dataset.level ?? window.localStorage.getItem('datang-rpg-audio-level') ?? 'full';
            setValue(audioButton, level === 'off' ? '关闭' : level === 'low' ? '轻声' : '标准');
            setValue(autoButton, window.localStorage.getItem(autoKey) === '1' ? '开启' : '关闭');
            setValue(speedButton, `×${currentSpeed()}`);
            setValue(fullscreenButton, document.fullscreenElement ? '退出全屏' : '进入全屏');
        };
        const setOpen = (open: boolean): void => {
            if (open) {
                origin = document.getElementById('title-screen')?.hidden === false ? 'title' : 'game';
                root.dataset.origin = origin;
                root.hidden = false;
                this.playerCtrl?.setInputActive(false);
                render();
            } else {
                root.hidden = true;
                const blockingOverlay = ['title-screen', 'chapter-cinematic', 'camp-panel', 'battle-screen', 'story-map', 'rpg-menu', 'shop-panel', 'story-choice-panel', 'stealth-panel', 'market-gambling-panel', 'chapter-complete-panel']
                    .some((id) => document.getElementById(id)?.hidden === false);
                if (!blockingOverlay) this.playerCtrl?.setInputActive(true);
            }
            document.dispatchEvent(new CustomEvent('datang:system-menu', { detail: { open, origin } }));
        };

        document.getElementById('title-settings')?.addEventListener('click', () => setOpen(true));
        document.getElementById('system-menu-open')?.addEventListener('click', () => setOpen(true));
        document.getElementById('system-menu-close')?.addEventListener('click', () => setOpen(false));
        document.getElementById('system-resume')?.addEventListener('click', () => setOpen(false));
        audioButton?.addEventListener('click', () => {
            document.getElementById('audio-toggle')?.click();
            window.setTimeout(render, 0);
        });
        autoButton?.addEventListener('click', () => {
            const enabled = window.localStorage.getItem(autoKey) !== '1';
            window.localStorage.setItem(autoKey, enabled ? '1' : '0');
            document.dispatchEvent(new CustomEvent('datang:cinematic-auto-setting', { detail: { enabled } }));
            render();
        });
        speedButton?.addEventListener('click', () => {
            const current = currentSpeed();
            const speed = speeds[(speeds.indexOf(current) + 1) % speeds.length];
            window.localStorage.setItem(speedKey, String(speed));
            document.dispatchEvent(new CustomEvent('datang:battle-speed-setting', { detail: { speed } }));
            render();
        });
        fullscreenButton?.addEventListener('click', () => {
            if (document.fullscreenElement) void document.exitFullscreen().then(render).catch(() => undefined);
            else void document.documentElement.requestFullscreen().then(render).catch(() => undefined);
        });
        document.getElementById('system-return-title')?.addEventListener('click', () => {
            if (!window.confirm('返回标题画面？当前章节与角色进度已经自动保存。')) return;
            window.location.assign(`${window.location.pathname}${window.location.hash}`);
        });
        document.addEventListener('fullscreenchange', render);
        document.addEventListener('keydown', (event) => {
            if (event.key.toLowerCase() === 'p') {
                event.preventDefault();
                event.stopPropagation();
                setOpen(root.hidden);
                return;
            }
            if (!root.hidden && event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
            }
        }, true);
        render();
    }

    private buildPath(color: Color): void {
        this.spawnBox({ name: 'Path_Main', position: new Vec3(0, 0.12, 1.05), scale: new Vec3(49, 0.22, 2.25), color, texture: 'flagstone', tiling: [20, 2], rotation: new Vec3(0, -1.5, 0) });
        this.spawnBox({ name: 'Path_NiuHome', position: new Vec3(-10.2, 0.13, -1.7), scale: new Vec3(2.1, 0.23, 5.8), color, texture: 'flagstone', tiling: [2, 4], rotation: new Vec3(0, 7, 0) });
        this.spawnBox({ name: 'Path_Well', position: new Vec3(-1.4, 0.13, -1.65), scale: new Vec3(2.0, 0.23, 5.7), color, texture: 'flagstone', tiling: [2, 4], rotation: new Vec3(0, -5, 0) });
        this.spawnBox({ name: 'Path_UpperHomes', position: new Vec3(7.2, 0.14, -1.6), scale: new Vec3(2, 0.24, 5.5), color, texture: 'flagstone', tiling: [2, 3], rotation: new Vec3(0, 8, 0) });
        this.spawnBox({ name: 'Path_EastField', position: new Vec3(18.5, 0.14, 1.75), scale: new Vec3(8.2, 0.24, 1.55), color, texture: 'flagstone', tiling: [5, 1], rotation: new Vec3(0, 4, 0) });
    }

    private buildHouse(name: string, position: Vec3, wall: Color, wood: Color, roof: Color, size = 1): void {
        const root = new Node(name);
        root.setPosition(position);
        const variant = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 3;
        root.setRotationFromEuler(0, (variant - 1) * 2.2, 0);
        this.villageRoot?.addChild(root);

        this.spawnBox({ name: 'StoneFooting', position: new Vec3(0, 0.18 * size, 0), scale: new Vec3(4.2 * size, 0.36 * size, 3.2 * size), color: wall, texture: 'flagstone', tiling: [3, 2], parent: root });
        this.spawnBox({ name: 'Walls', position: new Vec3(0, 1.15 * size, 0), scale: new Vec3(4 * size, 2.3 * size, 3 * size), color: wall, texture: 'plaster', tiling: [3, 2], parent: root });
        this.spawnGable({ name: 'Gable', position: new Vec3(0, 2.18 * size, 0), scale: new Vec3(4 * size, size, 3 * size), color: wall, texture: 'plaster', tiling: [3, 2], parent: root });
        this.spawnBox({ name: 'Roof_L', position: new Vec3(-0.9 * size, 2.65 * size, 0), scale: new Vec3(2.35 * size, 0.28 * size, 3.5 * size), color: roof, texture: 'roof', tiling: [2, 3], rotation: new Vec3(0, 0, 28), parent: root });
        this.spawnBox({ name: 'Roof_R', position: new Vec3(0.9 * size, 2.65 * size, 0), scale: new Vec3(2.35 * size, 0.28 * size, 3.5 * size), color: roof, texture: 'roof', tiling: [2, 3], rotation: new Vec3(0, 0, -28), parent: root });
        this.spawnCylinder({ name: 'RoofRidge', position: new Vec3(0, 3.18 * size, 0), scale: new Vec3(0.24 * size, 3.7 * size, 0.24 * size), color: roof, texture: 'roof', tiling: [1, 3], rotation: new Vec3(90, 0, 0), parent: root }, 0.5, 0.5, 12);
        this.spawnBox({ name: 'Door', position: new Vec3(0, 0.75 * size, 1.53 * size), scale: new Vec3(0.85 * size, 1.5 * size, 0.12 * size), color: wood, texture: 'wood', tiling: [1, 2], parent: root });
        this.spawnBox({ name: 'DoorFrame_L', position: new Vec3(-0.52 * size, 0.88 * size, 1.62 * size), scale: new Vec3(0.13 * size, 1.78 * size, 0.09 * size), color: wood, texture: 'wood', tiling: [1, 2], parent: root });
        this.spawnBox({ name: 'DoorFrame_R', position: new Vec3(0.52 * size, 0.88 * size, 1.62 * size), scale: new Vec3(0.13 * size, 1.78 * size, 0.09 * size), color: wood, texture: 'wood', tiling: [1, 2], parent: root });
        this.spawnBox({ name: 'DoorFrame_Top', position: new Vec3(0, 1.72 * size, 1.62 * size), scale: new Vec3(1.18 * size, 0.14 * size, 0.09 * size), color: wood, texture: 'wood', parent: root });
        this.spawnBox({ name: 'Window', position: new Vec3(1.25 * size, 1.35 * size, 1.54 * size), scale: new Vec3(0.62 * size, 0.62 * size, 0.13 * size), color: new Color(178, 139, 79, 255), texture: 'wood', parent: root });
        this.spawnBox({ name: 'BeamTop', position: new Vec3(0, 2.18 * size, 1.56 * size), scale: new Vec3(4.1 * size, 0.14 * size, 0.14 * size), color: wood, texture: 'wood', tiling: [3, 1], parent: root });
        this.spawnBox({ name: 'GableBeam_L', position: new Vec3(-1.02 * size, 2.67 * size, 1.57 * size), scale: new Vec3(2.28 * size, 0.12 * size, 0.12 * size), color: wood, texture: 'wood', tiling: [2, 1], rotation: new Vec3(0, 0, 26.5), parent: root });
        this.spawnBox({ name: 'GableBeam_R', position: new Vec3(1.02 * size, 2.67 * size, 1.57 * size), scale: new Vec3(2.28 * size, 0.12 * size, 0.12 * size), color: wood, texture: 'wood', tiling: [2, 1], rotation: new Vec3(0, 0, -26.5), parent: root });
        this.spawnBox({ name: 'CornerPost_L', position: new Vec3(-1.87 * size, 1.18 * size, 1.55 * size), scale: new Vec3(0.16 * size, 2.35 * size, 0.16 * size), color: wood, texture: 'wood', tiling: [1, 2], parent: root });
        this.spawnBox({ name: 'CornerPost_R', position: new Vec3(1.87 * size, 1.18 * size, 1.55 * size), scale: new Vec3(0.16 * size, 2.35 * size, 0.16 * size), color: wood, texture: 'wood', tiling: [1, 2], parent: root });
        this.spawnBox({ name: 'WindowCross_H', position: new Vec3(1.25 * size, 1.35 * size, 1.64 * size), scale: new Vec3(0.72 * size, 0.08 * size, 0.05 * size), color: wood, parent: root });
        this.spawnBox({ name: 'WindowCross_V', position: new Vec3(1.25 * size, 1.35 * size, 1.64 * size), scale: new Vec3(0.08 * size, 0.72 * size, 0.05 * size), color: wood, parent: root });
        this.spawnBox({ name: 'DoorStep', position: new Vec3(0, 0.12 * size, 1.82 * size), scale: new Vec3(1.25 * size, 0.22 * size, 0.62 * size), color: wall, texture: 'flagstone', tiling: [2, 1], parent: root });
        this.spawnCylinder({ name: 'EaveFront', position: new Vec3(0, 2.6 * size, 1.72 * size), scale: new Vec3(0.12 * size, 4.7 * size, 0.12 * size), color: wood, texture: 'wood', tiling: [4, 1], rotation: new Vec3(0, 0, 90), parent: root }, 0.5, 0.5, 10);
        this.spawnCylinder({ name: 'EaveBack', position: new Vec3(0, 2.6 * size, -1.72 * size), scale: new Vec3(0.12 * size, 4.7 * size, 0.12 * size), color: wood, texture: 'wood', tiling: [4, 1], rotation: new Vec3(0, 0, 90), parent: root }, 0.5, 0.5, 10);
        this.spawnBox({ name: 'EaveShadow', position: new Vec3(0, 2.42 * size, 1.61 * size), scale: new Vec3(3.9 * size, 0.16 * size, 0.05 * size), color: new Color(46, 43, 36, 210), transparent: true, parent: root });
        this.spawnBox({ name: 'WeatherPatch_L', position: new Vec3(-1.32 * size, 0.72 * size, 1.615 * size), scale: new Vec3((0.58 + variant * 0.08) * size, 0.48 * size, 0.035 * size), color: wall, texture: 'loess', tiling: [1, 1], rotation: new Vec3(0, 0, -4 + variant * 3), parent: root });
        this.spawnBox({ name: 'WeatherPatch_R', position: new Vec3(0.8 * size, 2.02 * size, 1.615 * size), scale: new Vec3(0.72 * size, 0.26 * size, 0.035 * size), color: wall, texture: 'loess', tiling: [1, 1], rotation: new Vec3(0, 0, 3 - variant * 2), parent: root });
        if (variant === 0) {
            this.spawnBox({ name: 'RoofRepair', position: new Vec3(-0.95 * size, 2.84 * size, 0.65 * size), scale: new Vec3(1.15 * size, 0.08 * size, 1.18 * size), color: wood, texture: 'thatch', tiling: [2, 2], rotation: new Vec3(0, 0, 28), parent: root });
        } else if (variant === 1) {
            this.spawnBox({ name: 'Chimney', position: new Vec3(-1.25 * size, 3.02 * size, -0.35 * size), scale: new Vec3(0.42 * size, 1.25 * size, 0.42 * size), color: wall, texture: 'flagstone', tiling: [1, 2], rotation: new Vec3(0, 0, -2), parent: root });
        } else {
            this.spawnBox({ name: 'DoorAwning', position: new Vec3(0, 1.72 * size, 1.88 * size), scale: new Vec3(1.65 * size, 0.12 * size, 0.9 * size), color: wood, texture: 'thatch', tiling: [2, 1], rotation: new Vec3(-8, 0, 0), parent: root });
        }
    }

    private buildCourtyard(position: Vec3, wood: Color, stone: Color, width: number, depth: number): void {
        const root = new Node('Courtyard');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        this.spawnBox({ name: 'Wall_L', position: new Vec3(-width * 0.5, 0.45, 0), scale: new Vec3(0.24, 0.9, depth), color: stone, texture: 'flagstone', tiling: [1, 3], parent: root });
        this.spawnBox({ name: 'Wall_R', position: new Vec3(width * 0.5, 0.45, 0), scale: new Vec3(0.24, 0.9, depth), color: stone, texture: 'flagstone', tiling: [1, 3], parent: root });
        this.spawnBox({ name: 'Wall_Back', position: new Vec3(0, 0.45, -depth * 0.5), scale: new Vec3(width, 0.9, 0.24), color: stone, texture: 'flagstone', tiling: [4, 1], parent: root });
        this.spawnBox({ name: 'Wall_Front_L', position: new Vec3(-width * 0.33, 0.45, depth * 0.5), scale: new Vec3(width * 0.32, 0.9, 0.24), color: stone, texture: 'flagstone', tiling: [2, 1], parent: root });
        this.spawnBox({ name: 'Wall_Front_R', position: new Vec3(width * 0.33, 0.45, depth * 0.5), scale: new Vec3(width * 0.32, 0.9, 0.24), color: stone, texture: 'flagstone', tiling: [2, 1], parent: root });
        this.spawnBox({ name: 'GatePost_L', position: new Vec3(-0.72, 0.72, depth * 0.5), scale: new Vec3(0.2, 1.45, 0.2), color: wood, texture: 'wood', parent: root });
        this.spawnBox({ name: 'GatePost_R', position: new Vec3(0.72, 0.72, depth * 0.5), scale: new Vec3(0.2, 1.45, 0.2), color: wood, texture: 'wood', parent: root });
    }

    private buildMarketStall(position: Vec3, wood: Color, cloth: Color): void {
        const root = new Node('MarketStall');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        [-1.35, 1.35].forEach((x) => {
            this.spawnBox({ name: `Post_${x}`, position: new Vec3(x, 1.25, 0), scale: new Vec3(0.16, 2.5, 0.16), color: wood, texture: 'wood', tiling: [1, 2], parent: root });
        });
        this.spawnBox({ name: 'Counter', position: new Vec3(0, 0.78, 0), scale: new Vec3(3.1, 0.18, 1.05), color: wood, texture: 'wood', tiling: [3, 1], parent: root });
        this.spawnBox({ name: 'Canopy', position: new Vec3(0, 2.42, 0), scale: new Vec3(3.5, 0.16, 1.7), color: cloth, texture: 'thatch', tiling: [3, 2], rotation: new Vec3(0, 0, -4), parent: root });
        this.spawnBox({ name: 'Basket_A', position: new Vec3(-0.72, 1.02, 0), scale: new Vec3(0.55, 0.38, 0.55), color: cloth, texture: 'thatch', parent: root });
        this.spawnBox({ name: 'Basket_B', position: new Vec3(0.2, 1.02, 0.02), scale: new Vec3(0.48, 0.34, 0.48), color: cloth, texture: 'thatch', parent: root });
        this.spawnBox({ name: 'Goods', position: new Vec3(0.85, 1.03, 0), scale: new Vec3(0.62, 0.24, 0.62), color: cloth, parent: root });
    }

    private buildHandCart(position: Vec3, wood: Color, stone: Color): void {
        const root = new Node('HandCart');
        root.setPosition(position);
        root.setRotationFromEuler(0, -18, 0);
        this.villageRoot?.addChild(root);
        this.spawnBox({ name: 'CartBed', position: new Vec3(0, 0.72, 0), scale: new Vec3(2.4, 0.28, 1.25), color: wood, texture: 'wood', tiling: [2, 1], parent: root });
        this.spawnBox({ name: 'Side_L', position: new Vec3(0, 1.05, -0.58), scale: new Vec3(2.45, 0.62, 0.12), color: wood, texture: 'wood', tiling: [2, 1], parent: root });
        this.spawnBox({ name: 'Side_R', position: new Vec3(0, 1.05, 0.58), scale: new Vec3(2.45, 0.62, 0.12), color: wood, texture: 'wood', tiling: [2, 1], parent: root });
        this.buildCartWheel(root, new Vec3(-0.55, 0.48, -0.78), 'L', wood, stone);
        this.buildCartWheel(root, new Vec3(-0.55, 0.48, 0.78), 'R', wood, stone);
        this.spawnBox({ name: 'Handle_L', position: new Vec3(1.8, 0.55, -0.42), scale: new Vec3(2.4, 0.12, 0.12), color: wood, texture: 'wood', rotation: new Vec3(0, 0, -8), parent: root });
        this.spawnBox({ name: 'Handle_R', position: new Vec3(1.8, 0.55, 0.42), scale: new Vec3(2.4, 0.12, 0.12), color: wood, texture: 'wood', rotation: new Vec3(0, 0, -8), parent: root });
    }

    private buildCartWheel(parent: Node, position: Vec3, suffix: string, wood: Color, hub: Color): void {
        this.spawnCylinder({ name: `Wheel_${suffix}`, position, scale: new Vec3(0.92, 0.14, 0.92), color: wood, texture: 'wood', rotation: new Vec3(90, 0, 0), parent }, 0.5, 0.5, 16);
        this.spawnCylinder({ name: `WheelHub_${suffix}`, position: new Vec3(position.x, position.y, position.z + (suffix === 'L' ? -0.09 : 0.09)), scale: new Vec3(0.25, 0.22, 0.25), color: hub, texture: 'wood', rotation: new Vec3(90, 0, 0), parent }, 0.5, 0.5, 12);
        [0, 45, 90, 135].forEach((angle) => {
            this.spawnBox({ name: `WheelSpoke_${suffix}_${angle}`, position, scale: new Vec3(0.72, 0.07, 0.08), color: hub, texture: 'wood', rotation: new Vec3(0, 0, angle), parent });
        });
    }

    private buildVillageGate(position: Vec3, wood: Color, stone: Color): void {
        const root = new Node('VillageGate');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        this.spawnBox({ name: 'Foot_L', position: new Vec3(0, 0.22, -1.2), scale: new Vec3(0.75, 0.42, 0.75), color: stone, texture: 'flagstone', parent: root });
        this.spawnBox({ name: 'Foot_R', position: new Vec3(0, 0.22, 1.2), scale: new Vec3(0.75, 0.42, 0.75), color: stone, texture: 'flagstone', parent: root });
        this.spawnBox({ name: 'Post_L', position: new Vec3(0, 1.65, -1.2), scale: new Vec3(0.28, 3.1, 0.28), color: wood, texture: 'wood', tiling: [1, 3], parent: root });
        this.spawnBox({ name: 'Post_R', position: new Vec3(0, 1.65, 1.2), scale: new Vec3(0.28, 3.1, 0.28), color: wood, texture: 'wood', tiling: [1, 3], parent: root });
        this.spawnBox({ name: 'Lintel', position: new Vec3(0, 3.0, 0), scale: new Vec3(0.3, 0.28, 3.15), color: wood, texture: 'wood', tiling: [1, 3], parent: root });
        this.spawnBox({ name: 'Signboard', position: new Vec3(-0.05, 2.55, 0), scale: new Vec3(0.12, 0.68, 1.4), color: wood, texture: 'wood', parent: root });
    }

    private buildClothesLine(position: Vec3, wood: Color, cloth: Color, accent: Color): void {
        const root = new Node('ClothesLine');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        this.spawnBox({ name: 'Pole_L', position: new Vec3(-1.25, 1.25, 0), scale: new Vec3(0.12, 2.5, 0.12), color: wood, texture: 'wood', parent: root });
        this.spawnBox({ name: 'Pole_R', position: new Vec3(1.25, 1.25, 0), scale: new Vec3(0.12, 2.5, 0.12), color: wood, texture: 'wood', parent: root });
        this.spawnBox({ name: 'Rope', position: new Vec3(0, 2.1, 0), scale: new Vec3(2.65, 0.04, 0.04), color: wood, parent: root });
        const clothA = this.spawnBox({ name: 'Cloth_A', position: new Vec3(-0.62, 1.72, 0.03), scale: new Vec3(0.58, 0.68, 0.04), color: cloth, texture: 'thatch', rotation: new Vec3(0, 0, -5), parent: root });
        const clothB = this.spawnBox({ name: 'Cloth_B', position: new Vec3(0.22, 1.7, 0.03), scale: new Vec3(0.46, 0.72, 0.04), color: accent, texture: 'thatch', rotation: new Vec3(0, 0, 4), parent: root });
        if (clothA) this.windMotions.push({ node: clothA, baseRotation: new Vec3(0, 0, -5), phase: 0.2, amplitude: 3.6, speed: 1.15 });
        if (clothB) this.windMotions.push({ node: clothB, baseRotation: new Vec3(0, 0, 4), phase: 1.4, amplitude: 4.2, speed: 1.05 });
    }

    private buildVillageProps(wood: Color, earth: Color, stone: Color, paper: Color): void {
        this.buildWoodPile(new Vec3(-13.4, 0, -2.8), wood);
        this.buildWoodPile(new Vec3(16.2, 0, -2.9), wood);
        this.buildSackPile(new Vec3(5.7, 0, -0.45), earth);
        this.buildSackPile(new Vec3(-5.8, 0, 1.65), paper);
        this.buildClayJar(new Vec3(-9.25, 0, -1.9), new Color(128, 78, 54, 255), 0.62);
        this.buildClayJar(new Vec3(-8.58, 0, -2.05), new Color(151, 96, 61, 255), 0.48);
        this.buildClayJar(new Vec3(8.55, 0, -2.45), new Color(121, 77, 58, 255), 0.55);
        this.buildClayJar(new Vec3(9.15, 0, -2.55), new Color(167, 112, 68, 255), 0.42);
        this.buildRockCluster(new Vec3(-4.2, 0.08, 4.7), stone, 0.42);
        this.buildRockCluster(new Vec3(14.2, 0.08, 4.8), stone, 0.38);
    }

    private buildDepartureProps(wood: Color, earth: Color, cloth: Color): void {
        // The packed household turns the first screen into a story moment:
        // the family is preparing to leave rather than merely standing idle.
        this.buildSackPile(new Vec3(-8.25, 0, 0.35), cloth);
        this.spawnCylinder({ name: 'RolledSleepingMat', position: new Vec3(-7.35, 0.34, 0.28), scale: new Vec3(0.38, 1.35, 0.38), color: earth, texture: 'thatch', tiling: [1, 3], rotation: new Vec3(0, 0, 88) }, 0.5, 0.5, 14);
        this.spawnBox({ name: 'DepartureYoke', position: new Vec3(-9.05, 0.82, 0.2), scale: new Vec3(2.7, 0.12, 0.12), color: wood, texture: 'wood', tiling: [3, 1], rotation: new Vec3(0, 0, -7) });
        this.spawnBox({ name: 'DepartureRope_A', position: new Vec3(-10.05, 0.45, 0.2), scale: new Vec3(0.035, 0.72, 0.035), color: wood });
        this.spawnBox({ name: 'DepartureRope_B', position: new Vec3(-8.02, 0.52, 0.2), scale: new Vec3(0.035, 0.62, 0.035), color: wood });
        this.spawnCylinder({ name: 'DepartureBasket_A', position: new Vec3(-10.05, 0.25, 0.2), scale: new Vec3(0.52, 0.48, 0.52), color: earth, texture: 'thatch', tiling: [1, 2] }, 0.55, 0.38, 14);
        this.spawnCylinder({ name: 'DepartureBasket_B', position: new Vec3(-8.02, 0.31, 0.2), scale: new Vec3(0.48, 0.55, 0.48), color: earth, texture: 'thatch', tiling: [1, 2] }, 0.55, 0.38, 14);
    }

    private buildClayJar(position: Vec3, color: Color, size: number): void {
        const root = new Node('ClayJar');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        this.spawnCylinder({ name: 'Body', position: new Vec3(0, size * 0.48, 0), scale: new Vec3(size, size * 0.88, size), color, rotation: new Vec3(0, 18, 0), parent: root }, 0.38, 0.5, 14);
        this.spawnCylinder({ name: 'Neck', position: new Vec3(0, size * 0.94, 0), scale: new Vec3(size * 0.54, size * 0.24, size * 0.54), color, parent: root }, 0.46, 0.5, 14);
        this.spawnCylinder({ name: 'Lid', position: new Vec3(0, size * 1.08, 0), scale: new Vec3(size * 0.64, size * 0.08, size * 0.64), color, parent: root }, 0.5, 0.5, 14);
    }

    private buildSackPile(position: Vec3, color: Color): void {
        const root = new Node('SackPile');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        this.spawnBox({ name: 'Sack_A', position: new Vec3(-0.42, 0.28, 0), scale: new Vec3(0.82, 0.55, 0.62), color, texture: 'thatch', rotation: new Vec3(0, 12, 4), parent: root });
        this.spawnBox({ name: 'Sack_B', position: new Vec3(0.38, 0.27, 0.08), scale: new Vec3(0.78, 0.52, 0.6), color, texture: 'thatch', rotation: new Vec3(0, -18, -5), parent: root });
        this.spawnBox({ name: 'Sack_C', position: new Vec3(0, 0.72, 0), scale: new Vec3(0.76, 0.55, 0.58), color, texture: 'thatch', rotation: new Vec3(0, 4, 2), parent: root });
    }

    private buildWoodPile(position: Vec3, color: Color): void {
        const root = new Node('WoodPile');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        for (let row = 0; row < 3; row++) {
            for (let index = 0; index < 4 - row; index++) {
                this.spawnBox({ name: `Log_${row}_${index}`, position: new Vec3(index * 0.48 - (3 - row) * 0.24, 0.18 + row * 0.26, 0), scale: new Vec3(0.42, 0.2, 1.35), color, texture: 'wood', tiling: [1, 2], rotation: new Vec3(0, index % 2 === 0 ? 3 : -4, 0), parent: root });
            }
        }
        this.spawnBox({ name: 'LeanCover', position: new Vec3(0, 1.0, -0.08), scale: new Vec3(2.2, 0.12, 1.75), color, texture: 'thatch', tiling: [2, 2], rotation: new Vec3(0, 0, 10), parent: root });
    }

    private buildDryGrassField(color: Color): void {
        const patches = [
            [-12.4, 3.15], [-10.6, 2.95], [-8.6, 3.25], [-6.5, 3.05], [-4.6, 3.28],
            [-24.2, 3.8], [-21.5, 2.8], [-18.7, 4.2], [-15.8, 3.9],
            [14.8, 4.3], [18.2, 3.6], [21.6, 1.8], [24.1, -0.4],
            [-13.8, -5.0], [-7.6, -5.4], [8.2, -5.2], [15.8, -4.8],
        ];
        patches.forEach((value, index) => {
            const root = new Node(`DryGrass_${index}`);
            root.setPosition(value[0], 0, value[1]);
            this.villageRoot?.addChild(root);
            this.windMotions.push({ node: root, baseRotation: new Vec3(), phase: index * 0.73, amplitude: 1.8 + index % 3 * 0.35, speed: 0.7 + index % 4 * 0.08 });
            this.spawnBox({ name: 'Blade_A', position: new Vec3(-0.12, 0.38, 0), scale: new Vec3(0.08, 0.76, 0.08), color, texture: 'thatch', rotation: new Vec3(0, 0, -17), parent: root });
            this.spawnBox({ name: 'Blade_B', position: new Vec3(0.14, 0.32, 0.05), scale: new Vec3(0.07, 0.64, 0.07), color, texture: 'thatch', rotation: new Vec3(0, 0, 20), parent: root });
            this.spawnBox({ name: 'Blade_C', position: new Vec3(0, 0.3, -0.08), scale: new Vec3(0.07, 0.6, 0.07), color, texture: 'thatch', rotation: new Vec3(16, 0, 6), parent: root });
        });
    }

    private buildDustMotes(): void {
        const dust = new Color(218, 188, 138, 34);
        for (let index = 0; index < 14; index++) {
            const x = -9.2 + ((index * 37) % 178) * 0.1;
            const z = -5.4 + ((index * 61) % 104) * 0.1;
            const origin = new Vec3(x, 0.38 + index % 4 * 0.22, z);
            const node = this.spawnBox({
                name: `DustMote_${index}`,
                position: origin,
                scale: new Vec3(0.12 + index % 3 * 0.035, 0.025, 0.055),
                color: dust,
                transparent: true,
                rotation: new Vec3(0, index * 17, 0),
            });
            if (!node) continue;
            this.dustMotions.push({
                node,
                origin,
                phase: index * 0.91,
                radius: 0.32 + index % 5 * 0.07,
                speed: 0.22 + index % 4 * 0.035,
            });
        }
    }

    private buildDryWell(position: Vec3, stone: Color, dark: Color): void {
        const root = new Node('DryWell');
        root.setPosition(position);
        this.villageRoot?.addChild(root);

        const segments = 10;
        for (let index = 0; index < segments; index++) {
            const angle = (index / segments) * Math.PI * 2;
            const degree = (index / segments) * 360;
            this.spawnBox({
                name: `WellStone_${index}`,
                position: new Vec3(Math.cos(angle) * 0.85, 0.35, Math.sin(angle) * 0.85),
                scale: new Vec3(0.72, 0.55, 0.32),
                color: stone,
                texture: 'flagstone',
                rotation: new Vec3(0, -degree, 0),
                parent: root,
            });
        }
        this.spawnBox({ name: 'DryHole', position: new Vec3(0, 0.08, 0), scale: new Vec3(1.2, 0.12, 1.2), color: dark, texture: 'field', parent: root });
        const wellWood = new Color(82, 65, 48, 255);
        this.spawnCylinder({ name: 'WellPost_L', position: new Vec3(-1.05, 1.25, 0), scale: new Vec3(0.18, 2.5, 0.18), color: wellWood, texture: 'wood', tiling: [1, 3], rotation: new Vec3(0, 0, -3), parent: root }, 0.42, 0.52, 8);
        this.spawnCylinder({ name: 'WellPost_R', position: new Vec3(1.05, 1.25, 0), scale: new Vec3(0.18, 2.5, 0.18), color: wellWood, texture: 'wood', tiling: [1, 3], rotation: new Vec3(0, 0, 3), parent: root }, 0.42, 0.52, 8);
        this.spawnCylinder({ name: 'WellLintel', position: new Vec3(0, 2.38, 0), scale: new Vec3(0.16, 2.65, 0.16), color: wellWood, texture: 'wood', tiling: [1, 3], rotation: new Vec3(0, 0, 90), parent: root }, 0.42, 0.52, 8);
        this.spawnCylinder({ name: 'WellRoller', position: new Vec3(0, 1.55, 0), scale: new Vec3(0.2, 1.85, 0.2), color: wellWood, texture: 'wood', tiling: [1, 2], rotation: new Vec3(0, 0, 90), parent: root }, 0.5, 0.5, 10);
        this.spawnBox({ name: 'DryWellRope', position: new Vec3(0.25, 0.92, 0.05), scale: new Vec3(0.035, 1.2, 0.035), color: dark, parent: root });
    }

    private buildFieldCracks(position: Vec3, color: Color): void {
        const angles = [8, -18, 31, -42, 67];
        angles.forEach((angle, index) => {
            this.spawnBox({
                name: `FieldCrack_${index}`,
                position: new Vec3(position.x + index * 0.72 - 1.5, position.y, position.z + (index % 2 === 0 ? 0.7 : -0.8)),
                scale: new Vec3(2.3, 0.04, 0.08),
                color,
                rotation: new Vec3(0, angle, 0),
            });
        });
    }

    private buildFieldRows(position: Vec3, color: Color): void {
        for (let index = 0; index < 5; index++) {
            this.spawnBox({
                name: `DryFurrow_${index}`,
                position: new Vec3(position.x - 2.4 + index * 1.2, position.y, position.z),
                scale: new Vec3(0.13, 0.09, 4.4),
                color,
                texture: 'loess',
                tiling: [1, 3],
                rotation: new Vec3(0, -5, 0),
            });
        }
    }

    private buildFence(position: Vec3, color: Color): void {
        const root = new Node('FieldFence');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        for (let index = 0; index < 6; index++) {
            this.spawnBox({ name: `Post_${index}`, position: new Vec3(index * 1.25, 0.7, 0), scale: new Vec3(0.16, 1.4, 0.16), color, texture: 'wood', tiling: [1, 2], parent: root });
        }
        this.spawnBox({ name: 'Rail_A', position: new Vec3(3.1, 0.92, 0), scale: new Vec3(7, 0.12, 0.12), color, texture: 'wood', tiling: [5, 1], rotation: new Vec3(0, 0, 4), parent: root });
        this.spawnBox({ name: 'Rail_B', position: new Vec3(3.1, 0.45, 0), scale: new Vec3(7, 0.12, 0.12), color, texture: 'wood', tiling: [5, 1], rotation: new Vec3(0, 0, -5), parent: root });
    }

    private buildDeadTree(position: Vec3, color: Color): void {
        const root = new Node('DeadTree');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        this.spawnCylinder({ name: 'Trunk', position: new Vec3(0, 1.5, 0), scale: new Vec3(0.34, 3, 0.34), color, texture: 'wood', tiling: [1, 3], rotation: new Vec3(0, 0, -6), parent: root }, 0.34, 0.52, 7);
        this.spawnCylinder({ name: 'Branch_A', position: new Vec3(-0.62, 2.55, 0), scale: new Vec3(0.18, 1.5, 0.18), color, texture: 'wood', rotation: new Vec3(0, 0, 56), parent: root }, 0.34, 0.5, 6);
        this.spawnCylinder({ name: 'Branch_B', position: new Vec3(0.62, 2.25, 0), scale: new Vec3(0.16, 1.4, 0.16), color, texture: 'wood', rotation: new Vec3(0, 0, -48), parent: root }, 0.32, 0.5, 6);
    }

    private buildDistantTerraces(stone: Color, earth: Color): void {
        // Low horizontal terraces bridge the houses to the mountains and avoid
        // the empty horizon band that makes a side view feel like a stage set.
        const bands = [
            [-18, 0.55, -9.0, 16, 0.9, 3.6],
            [-3, 0.82, -10.0, 17, 1.35, 3.8],
            [13, 0.6, -9.3, 16, 1.0, 3.5],
            [27, 0.78, -10.4, 14, 1.3, 3.8],
        ];
        bands.forEach((value, index) => {
            this.spawnBox({
                name: `DistantTerrace_${index}`,
                position: new Vec3(value[0], value[1], value[2]),
                scale: new Vec3(value[3], value[4], value[5]),
                color: index % 2 === 0 ? earth : stone,
                texture: index % 2 === 0 ? 'loess' : 'rock',
                tiling: [5, 2],
                rotation: new Vec3(0, index % 2 === 0 ? 2 : -3, index % 2 === 0 ? 1 : -1),
            });
        });
    }

    private buildCliffs(stone: Color, jade: Color): void {
        const farInk = new Color(116, 133, 119, 210);
        const middleInk = new Color(84, 111, 104, 235);
        const far = [-27, -9, 9, 27, 45];
        far.forEach((x, index) => {
            this.spawnRidge({
                name: `DistantInkRidge_${index}`,
                position: new Vec3(x, 0.35 + index % 2 * 0.18, -28),
                scale: new Vec3(20, 5.2 + index % 3 * 0.5, 0.03),
                color: farInk,
                transparent: true,
            });
        });

        const middle = [-22, -6, 10, 26, 42];
        middle.forEach((x, index) => {
            this.spawnRidge({
                name: `MiddleInkRidge_${index}`,
                position: new Vec3(x, 0.05 + index % 2 * 0.12, -21.5),
                scale: new Vec3(18, 4.25 + index % 3 * 0.38, 0.03),
                color: index % 2 === 0 ? middleInk : jade,
                transparent: true,
            });
        });

        // A few textured shoulders connect the flat ink silhouettes to the
        // modeled village without returning to the old cone-shaped mountains.
        [-18, -1, 16, 33].forEach((x, index) => {
            this.spawnRidge({
                name: `NearRockRidge_${index}`,
                position: new Vec3(x, -0.05, -16.5),
                scale: new Vec3(19, 3.1 + index % 2 * 0.35, 0.03),
                color: index % 2 === 0 ? stone : jade,
                texture: 'rock',
                tiling: [3, 2],
            });
        });
    }

    private buildRockCluster(position: Vec3, color: Color, size: number): void {
        const root = new Node('RockCluster');
        root.setPosition(position);
        this.villageRoot?.addChild(root);
        const offsets = [new Vec3(0, 0.45, 0), new Vec3(0.65, 0.26, 0.18), new Vec3(-0.5, 0.22, -0.15)];
        offsets.forEach((offset, index) => {
            this.spawnCylinder({
                name: `Rock_${index}`,
                position: offset,
                scale: new Vec3(size * (1.1 - index * 0.14), size * (0.9 - index * 0.12), size * (0.85 - index * 0.08)),
                color,
                texture: 'rock',
                rotation: new Vec3(index * 9, index * 31, index % 2 === 0 ? 11 : -13),
                parent: root,
            }, 0.34 + index * 0.04, 0.58, 6);
        });
    }

    private buildFamilyNpcs(wood: Color, earth: Color, stone: Color): void {
        if (!this.artTextures.has('family')) {
            console.warn('[QingshiVillage] 牛家角色图集未进入资源表。');
            return;
        }

        // The four family members anchor separate village activities so the
        // settlement reads as a lived-in place instead of a static set.
        this.spawnFamilyNpc('NiuBo', 0, new Vec3(-10.2, 0.16, 1.55), 2.18, 0.3, 1.15, 0.018);
        this.spawnFamilyNpc('WangShen', 1, new Vec3(-8.2, 0.16, 1.15), 2.15, 1.7, 1.05, 0.016);
        this.spawnFamilyNpc('ErHu', 2, new Vec3(-3.7, 0.16, 1.55), 2.12, 3.1, 1.7, 0.032);
        this.spawnFamilyNpc('HuaYa', 3, new Vec3(-2.0, 0.16, 1.85), 2.12, 4.4, 1.9, 0.035);

        // Activity props make each placement legible at gameplay distance.
        this.spawnCylinder({ name: 'NiuBo_WaterBucket', position: new Vec3(-9.55, 0.42, 1.5), scale: new Vec3(0.42, 0.58, 0.42), color: wood, texture: 'wood', tiling: [1, 2] }, 0.42, 0.34, 12);
        this.spawnBox({ name: 'WangShen_GrainCloth', position: new Vec3(-7.55, 0.2, 1.25), scale: new Vec3(1.15, 0.08, 0.72), color: earth, texture: 'thatch', tiling: [2, 1], rotation: new Vec3(0, -12, 0) });
        this.spawnCylinder({ name: 'ErHu_WoodHoop', position: new Vec3(-3.05, 0.52, 1.72), scale: new Vec3(0.48, 0.08, 0.48), color: wood, texture: 'wood', rotation: new Vec3(90, 12, 0) }, 0.5, 0.5, 16);
        this.spawnBox({ name: 'HuaYa_PebbleGame_A', position: new Vec3(-1.55, 0.2, 1.92), scale: new Vec3(0.16, 0.08, 0.13), color: stone, texture: 'rock', rotation: new Vec3(0, 24, 8) });
        this.spawnBox({ name: 'HuaYa_PebbleGame_B', position: new Vec3(-1.32, 0.2, 2.08), scale: new Vec3(0.13, 0.07, 0.11), color: stone, texture: 'rock', rotation: new Vec3(0, -18, -6) });
    }

    private buildForegroundFrame(wood: Color, stone: Color, ink: Color): void {
        // Dark, close silhouettes establish the layered stage-like depth used
        // by classic painted 2.5D RPG scenes without covering the walk lane.
        const left = new Node('Foreground_Left');
        left.setPosition(-16.2, 0, 5.8);
        this.villageRoot?.addChild(left);
        this.spawnCylinder({ name: 'InkRock_L', position: new Vec3(0, 0.85, 0), scale: new Vec3(2.2, 1.8, 1.2), color: ink, texture: 'rock', tiling: [2, 2], rotation: new Vec3(8, -12, 9), parent: left }, 0.24, 0.62, 7);
        this.spawnCylinder({ name: 'Trunk_L', position: new Vec3(-0.6, 2.4, 0), scale: new Vec3(0.42, 4.8, 0.38), color: wood, texture: 'wood', tiling: [1, 3], rotation: new Vec3(0, 0, -9), parent: left }, 0.34, 0.56, 7);
        this.spawnCylinder({ name: 'Branch_L1', position: new Vec3(-1.45, 3.8, 0), scale: new Vec3(0.24, 2.2, 0.22), color: wood, texture: 'wood', rotation: new Vec3(0, 0, 62), parent: left }, 0.3, 0.5, 6);
        this.spawnCylinder({ name: 'Branch_L2', position: new Vec3(0.25, 3.2, 0), scale: new Vec3(0.2, 1.8, 0.2), color: wood, texture: 'wood', rotation: new Vec3(0, 0, -55), parent: left }, 0.3, 0.5, 6);

        const right = new Node('Foreground_Right');
        right.setPosition(14.1, 0, 5.6);
        this.villageRoot?.addChild(right);
        this.spawnCylinder({ name: 'InkRock_R', position: new Vec3(0.2, 0.65, 0), scale: new Vec3(2.6, 1.45, 1.35), color: stone, texture: 'rock', tiling: [2, 2], rotation: new Vec3(-7, 18, -8), parent: right }, 0.2, 0.65, 7);
        this.spawnCylinder({ name: 'DryBranch_R', position: new Vec3(0.95, 2.0, 0), scale: new Vec3(0.32, 3.6, 0.3), color: wood, texture: 'wood', rotation: new Vec3(0, 0, 13), parent: right }, 0.32, 0.52, 7);
        this.spawnCylinder({ name: 'DryBranch_R2', position: new Vec3(1.65, 3.0, 0), scale: new Vec3(0.2, 1.8, 0.2), color: wood, texture: 'wood', rotation: new Vec3(0, 0, -62), parent: right }, 0.3, 0.5, 6);
    }

    private spawnFamilyNpc(name: string, frame: number, position: Vec3, height: number, phase: number, speed: number, amplitude: number): Node | null {
        const root = new Node(name);
        root.setPosition(position);
        this.villageRoot?.addChild(root);

        const artRoot = new Node(`${name}_ArtRoot`);
        artRoot.setPosition(0, height * 0.5, 0);
        artRoot.setRotationFromEuler(0, 0, 0);
        root.addChild(artRoot);

        const portrait = this.spawnQuad({
            name: `${name}_Portrait`,
            position: Vec3.ZERO,
            scale: new Vec3(height * 0.56, height, 0.025),
            color: Color.WHITE,
            texture: 'family',
            tiling: [0.25, -1],
            uvOffset: [frame * 0.25, 1],
            transparent: true,
            parent: artRoot,
        });
        const shadow = this.spawnCylinder({
            name: `${name}_Shadow`,
            position: new Vec3(0, 0.035, 0),
            scale: new Vec3(height * 0.3, 0.035, height * 0.2),
            color: new Color(35, 44, 44, 105),
            transparent: true,
            parent: root,
        }, 0.5, 0.5, 24);

        if (!portrait || !shadow) return null;
        const basePosition = artRoot.position.clone();
        const baseScale = artRoot.scale.clone();
        this.npcMotions.push({ node: artRoot, basePosition, baseScale, phase, speed, amplitude });
        return root;
    }

    private buildPlayerArt(): void {
        if (!this.playerCtrl) return;

        const player = this.playerCtrl.node;
        player.active = true;
        player.setPosition(-5.5, 0, 2.5);
        this.playerCtrl.enabled = true;
        this.playerCtrl.setInputActive(true);

        const shadow = new Node('PlayerShadowRoot');
        shadow.setPosition(0, 0.038, 0);
        player.addChild(shadow);
        this.spawnCylinder({ name: 'PlayerShadowOuter', position: Vec3.ZERO, scale: new Vec3(0.86, 0.028, 0.38), color: new Color(35, 44, 44, 62), transparent: true, parent: shadow }, 0.5, 0.5, 32);
        this.spawnCylinder({ name: 'PlayerShadowCore', position: new Vec3(0, 0.006, 0), scale: new Vec3(0.58, 0.03, 0.23), color: new Color(35, 44, 44, 108), transparent: true, parent: shadow }, 0.5, 0.5, 32);

        const texture = this.artTextures.get('player');
        const walkTexture = this.artTextures.get('playerWalk');
        if (!texture || !walkTexture) {
            console.warn('[QingshiVillage] 牛大牛立绘纹理未进入资源表。');
            return;
        }
        console.info(`[QingshiVillage] 牛大牛立绘纹理：${texture.width}x${texture.height}`);

        const artRoot = new Node('NiuDanniu_ArtRoot');
        artRoot.setPosition(0, 1.14, 0);
        artRoot.setRotationFromEuler(0, 0, 0);
        player.addChild(artRoot);

        const portrait = this.spawnQuad({
            name: 'NiuDanniu_Idle_Right',
            position: new Vec3(0, 0, 0),
            scale: new Vec3(1.62, 2.56, 0.03),
            color: Color.WHITE,
            texture: 'player',
            tiling: [1, -1],
            uvOffset: [0, 1],
            transparent: true,
            parent: artRoot,
        });

        const portraitLeft = this.spawnQuad({
            name: 'NiuDanniu_Idle_Left',
            position: new Vec3(0, 0, 0),
            scale: new Vec3(1.62, 2.56, 0.03),
            color: Color.WHITE,
            texture: 'player',
            tiling: [-1, -1],
            uvOffset: [1, 1],
            transparent: true,
            parent: artRoot,
        });
        if (portraitLeft) portraitLeft.active = false;

        const walkFrames: Node[] = [];
        const walkLeftFrames: Node[] = [];
        for (let frame = 0; frame < 8; frame++) {
            const column = frame % 4;
            const row = Math.floor(frame / 4);
            const walkFrame = this.spawnQuad({
                name: `NiuDanniu_Walk_${frame}`,
                position: new Vec3(0, 0, 0),
                scale: new Vec3(1.62, 2.56, 0.03),
                color: Color.WHITE,
                texture: 'playerWalk',
                tiling: [0.25, -0.5],
                uvOffset: [column * 0.25, (row + 1) * 0.5],
                transparent: true,
                parent: artRoot,
            });
            if (walkFrame) {
                walkFrame.active = false;
                walkFrames.push(walkFrame);
            }
            const walkLeftFrame = this.spawnQuad({
                name: `NiuDanniu_Walk_Left_${frame}`,
                position: new Vec3(0, 0, 0),
                scale: new Vec3(1.62, 2.56, 0.03),
                color: Color.WHITE,
                texture: 'playerWalk',
                tiling: [-0.25, -0.5],
                uvOffset: [(column + 1) * 0.25, (row + 1) * 0.5],
                transparent: true,
                parent: artRoot,
            });
            if (walkLeftFrame) {
                walkLeftFrame.active = false;
                walkLeftFrames.push(walkLeftFrame);
            }
        }

        if (portrait && portraitLeft && walkFrames.length === 8 && walkLeftFrames.length === 8) {
            this.playerCtrl.bindArtNodes(artRoot, portrait, walkFrames, portraitLeft, walkLeftFrames, shadow);
        }
    }

    private spawnQuad(spec: BoxSpec): Node | null {
        if (!this.cubePrfb) return null;
        const node = instantiate(this.cubePrfb);
        node.name = spec.name;
        node.setPosition(spec.position);
        node.setScale(spec.scale);
        if (spec.rotation) node.setRotationFromEuler(spec.rotation);
        (spec.parent ?? this.villageRoot ?? this.node).addChild(node);

        if (!this.quadMesh) {
            this.quadMesh = utils.createMesh({
                positions: [
                    -0.5, -0.5, 0,
                    0.5, -0.5, 0,
                    0.5, 0.5, 0,
                    -0.5, 0.5, 0,
                ],
                normals: [
                    0, 0, 1,
                    0, 0, 1,
                    0, 0, 1,
                    0, 0, 1,
                ],
                uvs: [0, 0, 1, 0, 1, 1, 0, 1],
                indices: [0, 1, 2, 0, 2, 3],
                minPos: new Vec3(-0.5, -0.5, 0),
                maxPos: new Vec3(0.5, 0.5, 0),
                boundingRadius: 0.72,
            });
        }

        const renderer = node.getComponent(MeshRenderer);
        if (renderer) {
            this.configureRenderer(renderer, spec);
            renderer.mesh = this.quadMesh;
        }
        return node;
    }

    private spawnRidge(spec: BoxSpec): Node | null {
        if (!this.cubePrfb) return null;
        const node = instantiate(this.cubePrfb);
        node.name = spec.name;
        node.setPosition(spec.position);
        node.setScale(spec.scale);
        (spec.parent ?? this.villageRoot ?? this.node).addChild(node);

        if (!this.ridgeMesh) {
            const xs = [-0.5, -0.4, -0.31, -0.2, -0.1, 0.02, 0.12, 0.24, 0.34, 0.44, 0.5];
            const heights = [0.12, 0.3, 0.48, 0.41, 0.68, 0.56, 0.92, 0.64, 0.76, 0.37, 0.16];
            const positions: number[] = [];
            const normals: number[] = [];
            const uvs: number[] = [];
            const indices: number[] = [];
            xs.forEach((x, index) => {
                positions.push(x, 0, 0, x, heights[index], 0);
                normals.push(0, 0, 1, 0, 0, 1);
                uvs.push(index / (xs.length - 1), 0, index / (xs.length - 1), heights[index]);
                if (index >= xs.length - 1) return;
                const base = index * 2;
                indices.push(base, base + 2, base + 3, base, base + 3, base + 1);
            });
            this.ridgeMesh = utils.createMesh({
                positions,
                normals,
                uvs,
                indices,
                minPos: new Vec3(-0.5, 0, 0),
                maxPos: new Vec3(0.5, 0.92, 0),
                boundingRadius: 1.1,
            });
        }

        const renderer = node.getComponent(MeshRenderer);
        if (renderer) {
            this.configureRenderer(renderer, spec);
            renderer.mesh = this.ridgeMesh;
        }
        return node;
    }

    private spawnCylinder(spec: BoxSpec, radiusTop = 0.5, radiusBottom = 0.5, radialSegments = 12): Node | null {
        if (!this.cubePrfb) return null;
        const node = instantiate(this.cubePrfb);
        node.name = spec.name;
        node.setPosition(spec.position);
        node.setScale(spec.scale);
        if (spec.rotation) node.setRotationFromEuler(spec.rotation);
        (spec.parent ?? this.villageRoot ?? this.node).addChild(node);

        const renderer = node.getComponent(MeshRenderer);
        if (!renderer) return node;
        // Keep the prefab renderer's valid default pass while swapping meshes.
        // Creating an enabled MeshRenderer with no material produces an invalid
        // local descriptor-set layout in the web preview pipeline.
        this.configureRenderer(renderer, spec);
        const meshKey = `${radiusTop}:${radiusBottom}:${radialSegments}`;
        let mesh = this.cylinderMeshCache.get(meshKey);
        if (!mesh) {
            mesh = utils.createMesh(primitives.cylinder(radiusTop, radiusBottom, 1, {
                radialSegments,
                heightSegments: 1,
                capped: true,
            }));
            this.cylinderMeshCache.set(meshKey, mesh);
        }
        renderer.mesh = mesh;
        return node;
    }

    private spawnGable(spec: BoxSpec): Node | null {
        if (!this.cubePrfb) return null;
        const node = instantiate(this.cubePrfb);
        node.name = spec.name;
        node.setPosition(spec.position);
        node.setScale(spec.scale);
        (spec.parent ?? this.villageRoot ?? this.node).addChild(node);

        if (!this.gableMesh) {
            const positions = [
                -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5,
                0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5,
                -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
                -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5,
                0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5,
            ];
            const normals = [
                0, 0, 1, 0, 0, 1, 0, 0, 1,
                0, 0, -1, 0, 0, -1, 0, 0, -1,
                0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
                -0.894, 0.447, 0, -0.894, 0.447, 0, -0.894, 0.447, 0, -0.894, 0.447, 0,
                0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0, 0.894, 0.447, 0,
            ];
            const uvs = [
                0, 0, 1, 0, 0.5, 1,
                0, 0, 1, 0, 0.5, 1,
                0, 0, 1, 0, 1, 1, 0, 1,
                0, 0, 1, 0, 1, 1, 0, 1,
                0, 0, 1, 0, 1, 1, 0, 1,
            ];
            const indices = [
                0, 1, 2, 3, 4, 5,
                6, 7, 8, 6, 8, 9,
                10, 11, 12, 10, 12, 13,
                14, 15, 16, 14, 16, 17,
            ];
            this.gableMesh = utils.createMesh({
                positions,
                normals,
                uvs,
                indices,
                minPos: new Vec3(-0.5, 0, -0.5),
                maxPos: new Vec3(0.5, 1, 0.5),
                boundingRadius: 1.25,
            });
        }

        const renderer = node.getComponent(MeshRenderer);
        if (renderer) {
            this.configureRenderer(renderer, spec);
            renderer.mesh = this.gableMesh;
        }
        return node;
    }

    private spawnBox(spec: BoxSpec): Node | null {
        if (!this.cubePrfb) {
            console.warn('[QingshiVillage] Cube Prefab 未绑定。');
            return null;
        }

        const node = instantiate(this.cubePrfb);
        node.name = spec.name;
        node.setPosition(spec.position);
        node.setScale(spec.scale);
        if (spec.rotation) node.setRotationFromEuler(spec.rotation);
        (spec.parent ?? this.villageRoot ?? this.node).addChild(node);

        const renderer = node.getComponent(MeshRenderer);
        if (renderer) this.configureRenderer(renderer, spec);
        return node;
    }

    private configureRenderer(renderer: MeshRenderer, spec: BoxSpec): void {
        const prefabMaterial = renderer.getMaterial(0);
        renderer.setMaterial(this.getArtMaterial(spec, prefabMaterial), 0);
        const isUnlit = spec.transparent === true || spec.texture === 'player' || spec.texture === 'playerWalk';
        const surfaceOnly = /Ground|Plateau|Field|Path|Furrow|Crack|DryHole|Ridge|Terrace/.test(spec.name);
        const lightweight = /Blade_|Rope|Cloth_|Interact_|DustMote_/.test(spec.name);
        renderer.shadowCastingMode = !isUnlit && !surfaceOnly && !lightweight ? 1 : 0;
        renderer.receiveShadow = isUnlit ? 0 : 1;
    }

    private getArtMaterial(spec: BoxSpec, prefabMaterial: Material | null): Material {
        const tileX = spec.tiling?.[0] ?? 1;
        const tileY = spec.tiling?.[1] ?? 1;
        const offsetX = spec.uvOffset?.[0] ?? 0;
        const offsetY = spec.uvOffset?.[1] ?? 0;
        const textureKey = spec.texture ?? 'none';
        const colorKey = `${spec.color.r},${spec.color.g},${spec.color.b},${spec.color.a}`;
        const useUnlit = spec.transparent === true || spec.texture === 'player' || spec.texture === 'playerWalk';
        const roughness = this.getRoughness(spec.texture);
        const cacheKey = `${useUnlit ? 'unlit' : 'pbr'}:${textureKey}:${tileX}:${tileY}:${offsetX}:${offsetY}:${colorKey}:${roughness}`;
        const cached = this.materialCache.get(cacheKey);
        if (cached) return cached;

        const texture = spec.texture ? this.artTextures.get(spec.texture) : null;
        const material = new Material();
        if (useUnlit) {
            material.initialize({
                effectName: 'builtin-unlit',
                technique: spec.transparent ? 1 : 0,
                defines: { USE_TEXTURE: Boolean(texture) },
            });
        } else if (prefabMaterial) {
            // The web preview only registers built-in effects that are pulled
            // in by serialized assets. Copy the Cube prefab's standard material
            // instead of resolving builtin-standard by name at runtime.
            material.copy(prefabMaterial, {
                technique: 0,
                defines: { USE_ALBEDO_MAP: Boolean(texture) },
            });
        } else {
            material.initialize({
                effectName: 'builtin-standard',
                technique: 0,
                defines: { USE_ALBEDO_MAP: Boolean(texture) },
            });
        }
        // Generated textures already carry their final palette. Applying the
        // blockout color again multiplies them into an unnecessarily dark tone.
        material.setProperty('mainColor', texture ? Color.WHITE : spec.color);
        material.setProperty('tilingOffset', new Vec4(tileX, tileY, offsetX, offsetY));
        if (texture) material.setProperty('mainTexture', texture);
        if (!useUnlit) {
            material.setProperty('roughness', roughness);
            material.setProperty('metallic', 0);
            material.setProperty('specularIntensity', 0.18);
        }
        this.materialCache.set(cacheKey, material);
        return material;
    }

    private getRoughness(texture?: TextureKey): number {
        switch (texture) {
            case 'wood': return 0.82;
            case 'flagstone': return 0.88;
            case 'rock': return 0.9;
            case 'roof': return 0.9;
            case 'plaster': return 0.92;
            case 'loess': return 0.96;
            case 'field': return 0.98;
            case 'thatch': return 0.98;
            default: return 0.9;
        }
    }
}
