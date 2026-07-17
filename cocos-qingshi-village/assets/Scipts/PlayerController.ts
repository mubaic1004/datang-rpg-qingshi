import { _decorator, Component, EventKeyboard, input, Input, KeyCode, Node, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('PlayerController')
export class PlayerController extends Component {
    @property
    public moveSpeed = 4;

    private inputActive = false;
    private readonly pressed = new Set<KeyCode>();
    private readonly position = new Vec3();
    private artNode: Node | null = null;
    private idleRightNode: Node | null = null;
    private idleLeftNode: Node | null = null;
    private readonly walkRightNodes: Node[] = [];
    private readonly walkLeftNodes: Node[] = [];
    private shadowNode: Node | null = null;
    private readonly artBasePosition = new Vec3();
    private readonly artBaseScale = new Vec3();
    private readonly shadowBasePosition = new Vec3();
    private readonly shadowBaseScale = new Vec3();
    private walkTime = 0;
    // Facing is implemented with mirrored UV nodes. Negative scale on a
    // one-sided transparent mesh causes the character to be culled.
    private facing = 1;
    private currentFrame = -1;

    onDestroy(): void {
        this.setInputActive(false);
    }

    public reset(): void {
        this.node.setPosition(-5.5, 0, 2.5);
        this.resetArtPose();
    }

    public bindArtNodes(
        artNode: Node,
        idleRightNode: Node,
        walkRightNodes: Node[],
        idleLeftNode: Node,
        walkLeftNodes: Node[],
        shadowNode: Node,
    ): void {
        this.artNode = artNode;
        this.idleRightNode = idleRightNode;
        this.idleLeftNode = idleLeftNode;
        this.walkRightNodes.length = 0;
        this.walkLeftNodes.length = 0;
        this.walkRightNodes.push(...walkRightNodes);
        this.walkLeftNodes.push(...walkLeftNodes);
        this.shadowNode = shadowNode;
        artNode.getPosition(this.artBasePosition);
        artNode.getScale(this.artBaseScale);
        shadowNode.getPosition(this.shadowBasePosition);
        shadowNode.getScale(this.shadowBaseScale);
        this.resetArtPose();
    }

    public setInputActive(active: boolean): void {
        if (active === this.inputActive) {
            return;
        }

        this.inputActive = active;
        if (active) {
            input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
            input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
        } else {
            input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
            input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
            this.pressed.clear();
        }
    }

    update(deltaTime: number): void {
        if (!this.inputActive) {
            this.resetArtPose();
            return;
        }

        let x = 0;
        let z = 0;
        if (this.pressed.has(KeyCode.KEY_A) || this.pressed.has(KeyCode.ARROW_LEFT)) x -= 1;
        if (this.pressed.has(KeyCode.KEY_D) || this.pressed.has(KeyCode.ARROW_RIGHT)) x += 1;
        if (this.pressed.has(KeyCode.KEY_W) || this.pressed.has(KeyCode.ARROW_UP)) z -= 1;
        if (this.pressed.has(KeyCode.KEY_S) || this.pressed.has(KeyCode.ARROW_DOWN)) z += 1;

        if (x === 0 && z === 0) {
            this.resetArtPose();
            return;
        }

        const length = Math.sqrt(x * x + z * z);
        this.node.getPosition(this.position);
        this.position.x = Math.max(-11.2, Math.min(6.2, this.position.x + (x / length) * this.moveSpeed * deltaTime));
        this.position.z = Math.max(0.35, Math.min(3.6, this.position.z + (z / length) * this.moveSpeed * deltaTime));
        this.node.setPosition(this.position);
        this.updateWalkPose(deltaTime, x / length, z / length);
    }

    private updateWalkPose(deltaTime: number, x: number, z: number): void {
        if (!this.artNode || !this.shadowNode) return;

        this.walkTime += deltaTime;
        const phase = this.walkTime * Math.PI * 2.5;
        const step = Math.sin(phase);
        if (Math.abs(x) > 0.05) {
            const nextFacing = x >= 0 ? 1 : -1;
            if (nextFacing !== this.facing) {
                this.facing = nextFacing;
                this.currentFrame = -2;
            }
        }

        // The eight painted poses carry the full gait. Keeping the normalized
        // foot baseline fixed prevents the character from floating above the road.
        const sway = step * 0.18;
        this.setWalkFrame(Math.floor(this.walkTime * 10) % 8);

        this.artNode.setPosition(
            this.artBasePosition.x + step * 0.004,
            this.artBasePosition.y,
            this.artBasePosition.z,
        );
        this.artNode.setScale(
            this.artBaseScale.x,
            this.artBaseScale.y,
            this.artBaseScale.z,
        );
        this.artNode.setRotationFromEuler(0, 0, sway);

        this.shadowNode.setPosition(
            this.shadowBasePosition.x + step * 0.018,
            this.shadowBasePosition.y,
            this.shadowBasePosition.z,
        );
        this.shadowNode.setScale(
            this.shadowBaseScale.x * (1 - Math.abs(step) * 0.012),
            this.shadowBaseScale.y,
            this.shadowBaseScale.z,
        );
    }

    private resetArtPose(): void {
        this.walkTime = 0;
        this.setIdleFrame();
        if (this.artNode) {
            this.artNode.setPosition(this.artBasePosition);
            this.artNode.setScale(this.artBaseScale);
            this.artNode.setRotationFromEuler(0, 0, 0);
        }
        if (this.shadowNode) {
            this.shadowNode.setPosition(this.shadowBasePosition);
            this.shadowNode.setScale(this.shadowBaseScale);
        }
    }

    private setIdleFrame(): void {
        const desiredIdle = this.facing > 0 ? this.idleRightNode : this.idleLeftNode;
        if (this.currentFrame === -1 && desiredIdle?.active) return;
        if (this.idleRightNode) this.idleRightNode.active = this.facing > 0;
        if (this.idleLeftNode) this.idleLeftNode.active = this.facing < 0;
        this.walkRightNodes.forEach((node) => { node.active = false; });
        this.walkLeftNodes.forEach((node) => { node.active = false; });
        this.currentFrame = -1;
    }

    private setWalkFrame(frame: number): void {
        if (this.walkRightNodes.length === 0 || this.walkLeftNodes.length === 0 || frame === this.currentFrame) return;
        if (this.idleRightNode) this.idleRightNode.active = false;
        if (this.idleLeftNode) this.idleLeftNode.active = false;
        this.walkRightNodes.forEach((node, index) => { node.active = this.facing > 0 && index === frame; });
        this.walkLeftNodes.forEach((node, index) => { node.active = this.facing < 0 && index === frame; });
        this.currentFrame = frame;
    }

    private onKeyDown(event: EventKeyboard): void {
        this.pressed.add(event.keyCode);
    }

    private onKeyUp(event: EventKeyboard): void {
        this.pressed.delete(event.keyCode);
    }
}
