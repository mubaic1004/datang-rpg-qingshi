import { _decorator, Component, EventKeyboard, input, Input, KeyCode } from 'cc';
import { EQUIPMENT_TRAITS, ITEM_DEFINITIONS, MAX_REFINEMENT_LEVEL, REFINEMENT_MATERIAL_ID, loadRpgProfile, purchaseItem, refineEquipment, refinedItemStats, refinementCost, refinementLevel, sellOwnedItem, type RpgProfile } from './RpgData';

const { ccclass } = _decorator;

type ShopId = 'timber' | 'clinic' | 'wine' | 'smithy';
type ShopTab = 'buy' | 'sell' | 'forge';
type ShopStock = { id: string; price: number };
type ShopDefinition = { name: string; keeper: string; motto: string; mark: string; stock: ShopStock[] };

const SHOPS: Record<ShopId, ShopDefinition> = {
    timber: {
        name: '周记木行', keeper: '周掌柜', mark: '木', motto: '走嵩山木路，先挑一件趁手的行头。',
        stock: [{ id: 'wooden-staff', price: 28 }, { id: 'padded-jacket', price: 45 }, { id: 'wood-charm', price: 32 }],
    },
    clinic: {
        name: '济生堂', keeper: '孙医者', mark: '医', motto: '外伤早治，赶路时才不会落下病根。',
        stock: [{ id: 'healing-herb', price: 12 }, { id: 'herbal-sachet', price: 38 }],
    },
    wine: {
        name: '胡姬酒肆', keeper: '酒胡姬', mark: '酒', motto: '南来北往的消息和热酒，这里都有。',
        stock: [{ id: 'millet-wine', price: 8 }, { id: 'traveler-boots', price: 42 }],
    },
    smithy: {
        name: '陈记铁铺', keeper: '陈铁匠', mark: '锻', motto: '火候、锤路、淬水，少一步都不叫精炼。',
        stock: [{ id: 'tempering-iron-sand', price: 9 }],
    },
};

@ccclass('ShopController')
export class ShopController extends Component {
    private root: HTMLElement | null = null;
    private content: HTMLElement | null = null;
    private current: ShopId = 'timber';
    private tab: ShopTab = 'buy';
    private noticeTimer: number | null = null;
    private bound = false;

    public configure(): void {
        this.bindDom();
    }

    onEnable(): void {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    private bindDom(): void {
        if (this.bound || typeof document === 'undefined') return;
        this.bound = true;
        this.root = document.getElementById('shop-panel');
        this.content = document.getElementById('shop-content');
        document.getElementById('shop-close')?.addEventListener('click', () => this.close());
        document.querySelectorAll<HTMLElement>('[data-shop-tab]').forEach((button) => button.addEventListener('click', () => {
            const requested = button.dataset.shopTab;
            this.tab = requested === 'sell' ? 'sell' : requested === 'forge' && this.current === 'smithy' ? 'forge' : 'buy';
            this.render();
        }));
        this.content?.addEventListener('click', (event) => this.onContentClick(event));
        document.addEventListener('datang:story-map-interaction', (event) => {
            const detail = (event as CustomEvent).detail as { map?: string; action?: string; firstCompletion?: boolean };
            if (detail.map !== 'luoyang-city' || detail.firstCompletion) return;
            if (detail.action === 'clinic') {
                const profile = loadRpgProfile();
                const remedyReady = profile.milestones.includes('clinic-remedy-requested')
                    && !profile.milestones.includes('clinic-remedy-resolved')
                    && (profile.inventory['field-salve'] ?? 0) > 0;
                if (remedyReady) return;
            }
            if (detail.action === 'wine-shop') {
                try {
                    const chapter = JSON.parse(window.localStorage.getItem('datang-rpg-chapter-one-v1') ?? '{}') as { choices?: Record<string, string>; mapActions?: string[] };
                    const reliefFollowUpPending = Boolean(chapter.choices?.['luoyang-relief']) && !chapter.mapActions?.includes('side:relief-followup');
                    if (reliefFollowUpPending) return;
                } catch {}
            }
            if (detail.action === 'timber-shop') {
                try {
                    const chapter = JSON.parse(window.localStorage.getItem('datang-rpg-chapter-one-v1') ?? '{}') as { mapActions?: string[] };
                    // The second visit belongs to ChapterController's unique
                    // origin-mark conversation. Shopping begins on later visits.
                    if (!chapter.mapActions?.includes('conversation:timber-origin')) return;
                } catch { return; }
            }
            const shop = detail.action === 'timber-shop' ? 'timber' : detail.action === 'clinic' ? 'clinic' : detail.action === 'wine-shop' ? 'wine' : detail.action === 'smithy' ? 'smithy' : null;
            if (shop) this.open(shop);
        });
    }

    private open(id: ShopId): void {
        if (!this.root) return;
        this.current = id;
        this.tab = id === 'smithy' ? 'forge' : 'buy';
        this.root.hidden = false;
        this.render();
    }

    private close(): void {
        if (this.root) this.root.hidden = true;
    }

    private render(): void {
        if (!this.root || !this.content) return;
        const shop = SHOPS[this.current];
        const profile = loadRpgProfile();
        const mark = document.getElementById('shop-mark'); if (mark) mark.textContent = shop.mark;
        const name = document.getElementById('shop-name'); if (name) name.textContent = shop.name;
        const keeper = document.getElementById('shop-keeper'); if (keeper) keeper.textContent = shop.keeper;
        const motto = document.getElementById('shop-motto'); if (motto) motto.textContent = shop.motto;
        const money = document.getElementById('shop-money'); if (money) money.textContent = `${profile.money} 文`;
        this.root.querySelectorAll<HTMLElement>('[data-shop-tab]').forEach((button) => {
            const forgeTab = button.dataset.shopTab === 'forge';
            button.hidden = forgeTab && this.current !== 'smithy';
            button.classList.toggle('active', button.dataset.shopTab === this.tab);
        });
        const footer = document.getElementById('shop-footer-note');
        if (footer) footer.textContent = this.current === 'smithy' ? `本章精炼上限 +${MAX_REFINEMENT_LEVEL} · 铁砂可在买入页补充` : '重要物品不可出售';
        this.content.innerHTML = this.tab === 'buy' ? this.renderBuy(shop, profile) : this.tab === 'forge' ? this.renderForge(profile) : this.renderSell(shop, profile);
    }

    private renderBuy(shop: ShopDefinition, profile: RpgProfile): string {
        return `<div class="shop-list">${shop.stock.map(({ id, price }) => {
            const item = ITEM_DEFINITIONS[id];
            const owned = profile.inventory[id] ?? 0;
            const stats = this.statsCopy(id, profile);
            return `<article><i>${item.name.slice(0, 1)}</i><div><strong>${this.itemName(profile, id)}<small>持有 ${owned}</small></strong><p>${item.description}</p><span>${stats}</span></div><button data-shop-buy="${id}" data-price="${price}" ${profile.money < price ? 'disabled' : ''}><b>${price}</b>文<small>${profile.money < price ? '铜钱不足' : '买入'}</small></button></article>`;
        }).join('')}</div>`;
    }

    private renderSell(shop: ShopDefinition, profile: RpgProfile): string {
        const allowed = Object.entries(profile.inventory).filter(([id, quantity]) => quantity > 0 && ['consumable', 'equipment'].includes(ITEM_DEFINITIONS[id]?.category ?? ''));
        if (!allowed.length) return '<div class="shop-empty"><b>行囊中没有可出售的物品</b><span>重要线索与任务物品不会出现在此处。</span></div>';
        const stockPrice = new Map(shop.stock.map((entry) => [entry.id, entry.price]));
        return `<div class="shop-list">${allowed.map(([id, quantity]) => {
            const item = ITEM_DEFINITIONS[id];
            const level = refinementLevel(profile, id);
            const sellPrice = Math.max(2, Math.floor((stockPrice.get(id) ?? this.basePrice(id)) * .5) + level * 8);
            const equipped = Object.values(profile.equipment).includes(id);
            return `<article><i>${item.name.slice(0, 1)}</i><div><strong>${this.itemName(profile, id)}<small>持有 ${quantity}${equipped ? ' · 已装备' : ''}</small></strong><p>${item.description}</p><span>${this.statsCopy(id, profile)}${level ? '　含精炼回收价' : ''}</span></div><button data-shop-sell="${id}" data-price="${sellPrice}"><b>${sellPrice}</b>文<small>卖出</small></button></article>`;
        }).join('')}</div>`;
    }

    private renderForge(profile: RpgProfile): string {
        const owned = Object.keys(profile.inventory).filter((id) => (profile.inventory[id] ?? 0) > 0 && ITEM_DEFINITIONS[id]?.category === 'equipment');
        const sand = profile.inventory[REFINEMENT_MATERIAL_ID] ?? 0;
        if (!owned.length) return '<div class="shop-empty"><b>行囊中没有可精炼的装备</b><span>先在南市购得或制作一件兵刃、衣甲或护具。</span></div>';
        return `<section class="forge-summary"><span>淬火铁砂 <b>${sand}</b></span><i>精炼会永久提升该类装备的属性，进度随存档保存。</i></section><div class="shop-list forge-list">${owned.map((id) => {
            const item = ITEM_DEFINITIONS[id];
            const level = refinementLevel(profile, id);
            const cost = refinementCost(profile, id);
            const current = refinedItemStats(profile, id);
            const next = cost ? refinedItemStats({ ...profile, refinement: { ...profile.refinement, [id]: cost.nextLevel } }, id) : current;
            const gains = [next.attack > current.attack ? `攻 +${next.attack - current.attack}` : '', next.defense > current.defense ? `防 +${next.defense - current.defense}` : '', next.speed > current.speed ? `身 +${next.speed - current.speed}` : ''].filter(Boolean).join('　');
            const ready = Boolean(cost) && profile.money >= (cost?.money ?? 0) && sand >= (cost?.material ?? 0);
            const shortage = !cost ? '本章已满' : profile.money < cost.money ? '铜钱不足' : sand < cost.material ? '铁砂不足' : '开炉精炼';
            return `<article class="forge-entry ${level >= MAX_REFINEMENT_LEVEL ? 'maxed' : ''}"><i>${item.name.slice(0, 1)}</i><div><strong>${this.itemName(profile, id)}<small>${level ? `锤炼 ${level} 次` : '尚未精炼'}</small></strong><p>${item.description}</p><span>${this.statsCopy(id, profile)}${cost ? `　→　${gains}` : '　·　本章满炼'}</span></div><button data-shop-refine="${id}" ${ready ? '' : 'disabled'}>${cost ? `<b>${cost.money}文</b><small>铁砂 ${cost.material} · ${shortage}</small>` : '<b>+3</b><small>精炼完成</small>'}</button></article>`;
        }).join('')}</div>`;
    }

    private onContentClick(event: Event): void {
        const target = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-shop-buy],button[data-shop-sell],button[data-shop-refine]');
        if (!target || target.disabled) return;
        const price = Number(target.dataset.price ?? 0);
        const id = target.dataset.shopBuy ?? target.dataset.shopSell ?? target.dataset.shopRefine;
        if (!id) return;
        const result = target.dataset.shopRefine ? refineEquipment(id) : target.dataset.shopBuy ? purchaseItem(id, price) : sellOwnedItem(id, price);
        this.notice(result.reason, result.ok);
        this.render();
    }

    private itemName(profile: RpgProfile, id: string): string {
        const item = ITEM_DEFINITIONS[id];
        const level = refinementLevel(profile, id);
        return `${item.name}${level ? ` +${level}` : ''}`;
    }

    private statsCopy(id: string, profile?: RpgProfile): string {
        const item = ITEM_DEFINITIONS[id];
        const stats = profile ? refinedItemStats(profile, id) : item;
        const parts = [];
        if (stats.attack) parts.push(`攻 +${stats.attack}`);
        if (stats.defense) parts.push(`防 +${stats.defense}`);
        if (stats.speed) parts.push(`身 +${stats.speed}`);
        if (item.heal) parts.push(`恢复 ${item.heal} 体力`);
        if (item.trait) {
            const trait = EQUIPMENT_TRAITS[item.trait];
            parts.push(`特性·${trait.name}：${trait.description}`);
        }
        return parts.join('　') || '无额外属性';
    }

    private basePrice(id: string): number {
        const item = ITEM_DEFINITIONS[id];
        return Math.max(8, (item.attack ?? 0) * 8 + (item.defense ?? 0) * 8 + (item.speed ?? 0) * 9 + (item.heal ?? 0) / 4);
    }

    private notice(message: string, ok: boolean): void {
        const notice = document.getElementById('shop-notice');
        if (!notice) return;
        notice.textContent = message;
        notice.dataset.ok = ok ? 'true' : 'false';
        notice.hidden = false;
        if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
        this.noticeTimer = window.setTimeout(() => { notice.hidden = true; this.noticeTimer = null; }, 1800);
    }

    private onKeyDown(event: EventKeyboard): void {
        if (!this.root || this.root.hidden) return;
        if (event.keyCode === KeyCode.ESCAPE || event.keyCode === KeyCode.KEY_C) this.close();
    }
}
