import { _decorator, Component, EventKeyboard, input, Input, KeyCode, Node, Vec3 } from 'cc';
import { PlayerController } from './PlayerController';

const { ccclass } = _decorator;

export type DialogueTarget = {
    id: string;
    name: string;
    portrait: string;
    position: Vec3;
    lines: string[];
    prompt?: string;
};

export type PickupTarget = {
    id: string;
    item: string;
    description: string;
    position: Vec3;
    node: Node;
};

type NearbyTarget =
    | { kind: 'dialogue'; target: DialogueTarget; distance: number }
    | { kind: 'pickup'; target: PickupTarget; distance: number };

@ccclass('InteractionController')
export class InteractionController extends Component {
    private player: PlayerController | null = null;
    private dialogues: DialogueTarget[] = [];
    private pickups: PickupTarget[] = [];
    private readonly pickedIds = new Set<string>();
    private readonly inventory: string[] = [];
    private nearby: NearbyTarget | null = null;
    private activeDialogue: DialogueTarget | null = null;
    private dialogueLine = 0;
    private promptElement: HTMLElement | null = null;
    private promptTextElement: HTMLElement | null = null;
    private dialogueElement: HTMLElement | null = null;
    private dialogueNameElement: HTMLElement | null = null;
    private dialoguePortraitElement: HTMLImageElement | null = null;
    private dialogueTextElement: HTMLElement | null = null;
    private dialogueContinueElement: HTMLElement | null = null;
    private toastElement: HTMLElement | null = null;
    private inventoryElement: HTMLElement | null = null;
    private toastTimer: number | null = null;
    private readonly playerPosition = new Vec3();

    public configure(player: PlayerController, dialogues: DialogueTarget[], pickups: PickupTarget[]): void {
        this.player = player;
        this.dialogues = dialogues;
        this.pickups = pickups;
        this.loadPickupState();
        this.bindHud();
        this.refreshInventory();
        this.pickups.forEach((pickup) => {
            pickup.node.active = !this.pickedIds.has(pickup.id);
        });
    }

    onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        if (this.toastTimer !== null && typeof window !== 'undefined') window.clearTimeout(this.toastTimer);
    }

    update(): void {
        if (!this.player || this.activeDialogue) {
            this.setPrompt(null);
            return;
        }

        this.player.node.getWorldPosition(this.playerPosition);
        let nearest: NearbyTarget | null = null;
        const consider = (candidate: NearbyTarget, maximumDistance: number): void => {
            if (candidate.distance > maximumDistance) return;
            if (!nearest || candidate.distance < nearest.distance) nearest = candidate;
        };

        for (const target of this.dialogues) {
            consider({ kind: 'dialogue', target, distance: this.horizontalDistance(this.playerPosition, target.position) }, 1.55);
        }
        for (const target of this.pickups) {
            if (this.pickedIds.has(target.id) || !target.node.active) continue;
            consider({ kind: 'pickup', target, distance: this.horizontalDistance(this.playerPosition, target.position) }, 1.35);
        }

        this.nearby = nearest;
        this.setPrompt(nearest);
    }

    private onKeyDown(event: EventKeyboard): void {
        if (typeof document !== 'undefined' && document.getElementById('system-menu')?.hidden === false) return;
        const cinematic = typeof document !== 'undefined' ? document.getElementById('chapter-cinematic') : null;
        const camp = typeof document !== 'undefined' ? document.getElementById('camp-panel') : null;
        const storyMap = typeof document !== 'undefined' ? document.getElementById('story-map') : null;
        if ((cinematic && !cinematic.hidden) || (camp && !camp.hidden) || (storyMap && !storyMap.hidden)) return;
        if (event.keyCode === KeyCode.ESCAPE) {
            if (this.activeDialogue) this.closeDialogue();
            return;
        }
        if (event.keyCode !== KeyCode.KEY_E && event.keyCode !== KeyCode.SPACE && event.keyCode !== KeyCode.ENTER) return;

        if (this.activeDialogue) {
            this.advanceDialogue();
            return;
        }
        if (!this.nearby) return;
        if (this.nearby.kind === 'dialogue') this.openDialogue(this.nearby.target);
        else this.pickup(this.nearby.target);
    }

    private openDialogue(target: DialogueTarget): void {
        this.activeDialogue = target;
        this.dialogueLine = 0;
        this.player?.setInputActive(false);
        this.renderDialogue();
        this.setPrompt(null);
    }

    private advanceDialogue(): void {
        if (!this.activeDialogue) return;
        this.dialogueLine += 1;
        if (this.dialogueLine >= this.activeDialogue.lines.length) {
            this.closeDialogue();
            return;
        }
        this.renderDialogue();
    }

    private closeDialogue(): void {
        const completed = this.activeDialogue;
        this.activeDialogue = null;
        this.dialogueLine = 0;
        if (this.dialogueElement) this.dialogueElement.hidden = true;
        this.player?.setInputActive(true);
        if (completed && typeof document !== 'undefined') {
            document.dispatchEvent(new CustomEvent('datang:interaction', {
                detail: { kind: 'dialogue', id: completed.id, name: completed.name },
            }));
        }
    }

    private renderDialogue(): void {
        if (!this.activeDialogue || !this.dialogueElement) return;
        this.dialogueElement.hidden = false;
        if (this.dialogueNameElement) this.dialogueNameElement.textContent = this.activeDialogue.name;
        if (this.dialoguePortraitElement) {
            this.dialoguePortraitElement.src = this.activeDialogue.portrait;
            this.dialoguePortraitElement.alt = `${this.activeDialogue.name}头像`;
        }
        if (this.dialogueTextElement) this.dialogueTextElement.textContent = this.activeDialogue.lines[this.dialogueLine];
        if (this.dialogueContinueElement) {
            const isLast = this.dialogueLine === this.activeDialogue.lines.length - 1;
            this.dialogueContinueElement.textContent = isLast ? 'E 结束对话' : 'E 继续';
        }
    }

    private pickup(target: PickupTarget): void {
        this.pickedIds.add(target.id);
        this.inventory.push(target.item);
        target.node.active = false;
        this.nearby = null;
        this.savePickupState();
        this.refreshInventory();
        this.showToast(`获得：${target.item}`, target.description);
        this.setPrompt(null);
        if (typeof document !== 'undefined') {
            document.dispatchEvent(new CustomEvent('datang:interaction', {
                detail: { kind: 'pickup', id: target.id, item: target.item },
            }));
        }
    }

    private setPrompt(target: NearbyTarget | null): void {
        if (!this.promptElement) return;
        if (!target) {
            this.promptElement.hidden = true;
            return;
        }
        this.promptElement.hidden = false;
        if (!this.promptTextElement) return;
        this.promptTextElement.textContent = target.kind === 'dialogue'
            ? (target.target.prompt ?? `与 ${target.target.name} 交谈`)
            : `拾取 ${target.target.item}`;
    }

    private showToast(title: string, description: string): void {
        if (!this.toastElement) return;
        this.toastElement.replaceChildren();
        const heading = document.createElement('strong');
        heading.textContent = title;
        const detail = document.createElement('span');
        detail.textContent = description;
        this.toastElement.append(heading, detail);
        this.toastElement.hidden = false;
        if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => {
            if (this.toastElement) this.toastElement.hidden = true;
        }, 2600);
    }

    private bindHud(): void {
        if (typeof document === 'undefined') return;
        this.promptElement = document.getElementById('interaction-prompt');
        this.promptTextElement = document.getElementById('interaction-prompt-text');
        this.dialogueElement = document.getElementById('dialogue-box');
        this.dialogueNameElement = document.getElementById('dialogue-name');
        this.dialoguePortraitElement = document.getElementById('dialogue-portrait') as HTMLImageElement | null;
        this.dialogueTextElement = document.getElementById('dialogue-text');
        this.dialogueContinueElement = document.getElementById('dialogue-continue');
        this.toastElement = document.getElementById('pickup-toast');
        this.inventoryElement = document.getElementById('inventory-list');
    }

    private refreshInventory(): void {
        if (!this.inventoryElement) return;
        this.inventoryElement.textContent = this.inventory.length > 0 ? this.inventory.join(' · ') : '空';
    }

    private loadPickupState(): void {
        if (typeof window === 'undefined') return;
        this.pickedIds.clear();
        this.inventory.length = 0;
        try {
            const stored = window.localStorage.getItem('datang-rpg-qingshi-pickups-v1');
            if (!stored) return;
            const ids = JSON.parse(stored) as string[];
            ids.forEach((id) => this.pickedIds.add(id));
            this.pickups.forEach((pickup) => {
                if (this.pickedIds.has(pickup.id)) this.inventory.push(pickup.item);
            });
        } catch {
            window.localStorage.removeItem('datang-rpg-qingshi-pickups-v1');
        }
    }

    private savePickupState(): void {
        if (typeof window === 'undefined') return;
        window.localStorage.setItem('datang-rpg-qingshi-pickups-v1', JSON.stringify(Array.from(this.pickedIds)));
    }

    private horizontalDistance(a: Vec3, b: Vec3): number {
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        return Math.sqrt(dx * dx + dz * dz);
    }
}
