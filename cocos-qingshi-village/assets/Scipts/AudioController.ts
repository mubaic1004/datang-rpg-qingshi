import { _decorator, Component } from 'cc';

const { ccclass } = _decorator;
type Mood = 'village' | 'road' | 'night' | 'dream' | 'danger' | 'city';
type AudioLevel = 'full' | 'low' | 'off';
type SfxCue = 'interact' | 'pickup' | 'discover' | 'reward' | 'alert' | 'qte-fail' | 'qte-success';

@ccclass('AudioController')
export class AudioController extends Component {
    private context: AudioContext | null = null;
    private master: GainNode | null = null;
    private windGain: GainNode | null = null;
    private padGain: GainNode | null = null;
    private padA: OscillatorNode | null = null;
    private padB: OscillatorNode | null = null;
    private level: AudioLevel = 'full';
    private mood: Mood = 'village';
    private currentPhase = 'village';
    private battleActive = false;
    private battlePulseTimer: number | null = null;
    private battlePulseStep = 0;
    private lastCue: SfxCue | '' = '';
    private cueCount = 0;
    private bound = false;

    public configure(): void {
        if (this.bound || typeof window === 'undefined') return;
        this.bound = true;
        const storedLevel = window.localStorage.getItem('datang-rpg-audio-level');
        this.level = storedLevel === 'full' || storedLevel === 'low' || storedLevel === 'off'
            ? storedLevel
            : window.localStorage.getItem('datang-rpg-audio-muted') === '1' ? 'off' : 'full';
        this.renderToggle();
        const unlock = () => this.ensureAudio();
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
        document.getElementById('audio-toggle')?.addEventListener('click', () => this.cycleLevel());
        document.addEventListener('datang:chapter-phase', (event) => {
            const phase = ((event as CustomEvent).detail as { phase?: string } | undefined)?.phase ?? 'village';
            this.currentPhase = phase;
            if (!this.battleActive) this.setMood(this.moodForPhase(phase));
        });
        document.addEventListener('datang:cinematic-tone', (event) => {
            if (this.battleActive) return;
            const tone = ((event as CustomEvent).detail as { tone?: string } | undefined)?.tone ?? 'road';
            this.setMood(this.moodForTone(tone));
        });
        document.addEventListener('datang:cinematic-ended', () => {
            if (!this.battleActive) this.setMood(this.moodForPhase(this.currentPhase));
        });
        document.addEventListener('datang:interaction', (event) => {
            const kind = ((event as CustomEvent).detail as { kind?: string } | undefined)?.kind;
            this.playCue(kind === 'pickup' ? 'pickup' : 'interact');
        });
        document.addEventListener('datang:story-map-action', () => this.playCue('discover'));
        document.addEventListener('datang:story-map-mark-complete', () => this.playCue('reward'));
        document.addEventListener('datang:forest-alert', () => this.playCue('alert'));
        document.addEventListener('datang:qte-result', (event) => {
            const result = ((event as CustomEvent).detail as { result?: string } | undefined)?.result;
            this.playCue(result === 'success' ? 'qte-success' : 'qte-fail');
        });
        document.addEventListener('datang:battle-started', (event) => {
            const scenario = ((event as CustomEvent).detail as { scenario?: string } | undefined)?.scenario;
            this.battleActive = true;
            this.setMood(scenario === 'ambush' || scenario === 'bounty' ? 'danger' : 'road');
            this.startBattlePulse(scenario ?? 'story');
            this.chime([110, 147, 196], .16);
        });
        document.addEventListener('datang:battle-finished', () => {
            this.battleActive = false;
            this.stopBattlePulse();
            this.chime([196, 247, 294], .12);
            window.setTimeout(() => this.setMood(this.moodForPhase(this.currentPhase)), 80);
        });
    }

    onDestroy(): void {
        this.stopBattlePulse();
        void this.context?.close();
        this.context = null;
    }

    private ensureAudio(): void {
        if (this.context) {
            if (this.context.state === 'suspended') void this.context.resume();
            return;
        }
        try {
            this.context = new AudioContext();
            this.master = this.context.createGain();
            this.master.gain.value = this.outputGain();
            this.master.connect(this.context.destination);
            this.padGain = this.context.createGain();
            this.padGain.gain.value = .045;
            this.padGain.connect(this.master);
            this.padA = this.context.createOscillator();
            this.padB = this.context.createOscillator();
            this.padA.type = 'sine';
            this.padB.type = 'triangle';
            this.padA.detune.value = -5;
            this.padB.detune.value = 7;
            this.padA.connect(this.padGain);
            const secondGain = this.context.createGain();
            secondGain.gain.value = .32;
            this.padB.connect(secondGain).connect(this.padGain);
            this.padA.start();
            this.padB.start();
            const buffer = this.context.createBuffer(1, this.context.sampleRate * 3, this.context.sampleRate);
            const data = buffer.getChannelData(0);
            for (let index = 0; index < data.length; index += 1) data[index] = Math.random() * 2 - 1;
            const wind = this.context.createBufferSource();
            const filter = this.context.createBiquadFilter();
            this.windGain = this.context.createGain();
            wind.buffer = buffer;
            wind.loop = true;
            filter.type = 'lowpass';
            filter.frequency.value = 720;
            filter.Q.value = .45;
            this.windGain.gain.value = .045;
            wind.connect(filter).connect(this.windGain).connect(this.master);
            wind.start();
            this.applyMood(false);
        } catch {
            this.context = null;
        }
    }

    private setMood(mood: Mood): void {
        if (this.mood === mood) { this.renderToggle(); return; }
        this.mood = mood;
        this.renderToggle();
        if (this.context) this.applyMood(true);
    }

    private applyMood(announce: boolean): void {
        if (!this.context || !this.padA || !this.padB || !this.padGain || !this.windGain) return;
        const now = this.context.currentTime;
        const settings: Record<Mood, [number, number, number, number]> = {
            village: [110, 165, .036, .05], road: [98, 147, .041, .06], night: [82, 123, .032, .075],
            dream: [174, 261, .048, .025], danger: [73, 109, .054, .085], city: [130, 195, .044, .035],
        };
        const [a, b, pad, wind] = settings[this.mood];
        this.padA.frequency.cancelScheduledValues(now);
        this.padB.frequency.cancelScheduledValues(now);
        this.padA.frequency.linearRampToValueAtTime(a, now + 1.6);
        this.padB.frequency.linearRampToValueAtTime(b, now + 1.6);
        this.padGain.gain.linearRampToValueAtTime(pad, now + 1.2);
        this.windGain.gain.linearRampToValueAtTime(wind, now + 1.2);
        if (announce) this.chime(this.mood === 'dream' ? [349, 440] : this.mood === 'danger' ? [98, 82] : [196, 247], .1);
    }

    private startBattlePulse(scenario: string): void {
        this.stopBattlePulse();
        this.battlePulseStep = 0;
        const interval = scenario === 'ambush' ? 560 : scenario === 'bounty' ? 650 : 760;
        this.battlePulseTimer = window.setInterval(() => this.battleBeat(scenario), interval);
        this.battleBeat(scenario);
        this.renderToggle();
    }

    private stopBattlePulse(): void {
        if (this.battlePulseTimer !== null) window.clearInterval(this.battlePulseTimer);
        this.battlePulseTimer = null;
        this.battlePulseStep = 0;
        this.renderToggle();
    }

    private battleBeat(scenario: string): void {
        if (!this.context || !this.master || this.level === 'off') return;
        const now = this.context.currentTime;
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        const urgent = scenario === 'ambush' || scenario === 'bounty';
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(urgent ? 72 : 64, now);
        oscillator.frequency.exponentialRampToValueAtTime(urgent ? 39 : 34, now + .16);
        gain.gain.setValueAtTime(.0001, now);
        gain.gain.exponentialRampToValueAtTime(this.level === 'low' ? .025 : .052, now + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, now + .22);
        oscillator.connect(gain).connect(this.master);
        oscillator.start(now);
        oscillator.stop(now + .24);
        this.battlePulseStep += 1;
        if (this.battlePulseStep % 4 === 0) this.chime(urgent ? [147, 110] : [165], .07);
    }

    private chime(notes: number[], duration: number): void {
        if (!this.context || !this.master || this.level === 'off') return;
        notes.forEach((note, index) => {
            const oscillator = this.context!.createOscillator();
            const gain = this.context!.createGain();
            const start = this.context!.currentTime + index * .11;
            oscillator.type = 'sine';
            oscillator.frequency.value = note;
            gain.gain.setValueAtTime(.0001, start);
            gain.gain.exponentialRampToValueAtTime(.08, start + .018);
            gain.gain.exponentialRampToValueAtTime(.0001, start + duration + .18);
            oscillator.connect(gain).connect(this.master!);
            oscillator.start(start);
            oscillator.stop(start + duration + .22);
        });
    }

    private playCue(cue: SfxCue): void {
        this.lastCue = cue;
        this.cueCount += 1;
        this.renderToggle();
        this.ensureAudio();
        if (!this.context || !this.master || this.level === 'off') return;
        const cues: Record<Exclude<SfxCue, 'qte-success' | 'qte-fail' | 'alert'>, [number[], number]> = {
            interact: [[294], .055],
            pickup: [[392, 523], .075],
            discover: [[247, 330], .065],
            reward: [[392, 494, 659], .09],
        };
        if (cue === 'qte-success') {
            this.impactSweep(92, 46, .34, 'sawtooth');
            this.chime([392, 587, 784], .11);
            return;
        }
        if (cue === 'qte-fail') {
            this.impactSweep(196, 82, .24, 'triangle');
            return;
        }
        if (cue === 'alert') {
            this.impactSweep(160, 61, .28, 'square');
            return;
        }
        const [notes, duration] = cues[cue];
        this.chime(notes, duration);
    }

    private impactSweep(from: number, to: number, duration: number, type: OscillatorType): void {
        if (!this.context || !this.master || this.level === 'off') return;
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        const now = this.context.currentTime;
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(from, now);
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, to), now + duration);
        gain.gain.setValueAtTime(.0001, now);
        gain.gain.exponentialRampToValueAtTime(.16, now + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
        oscillator.connect(gain).connect(this.master);
        oscillator.start(now);
        oscillator.stop(now + duration + .02);
    }

    private cycleLevel(): void {
        this.ensureAudio();
        this.level = this.level === 'full' ? 'low' : this.level === 'low' ? 'off' : 'full';
        window.localStorage.setItem('datang-rpg-audio-level', this.level);
        window.localStorage.setItem('datang-rpg-audio-muted', this.level === 'off' ? '1' : '0');
        if (this.master && this.context) this.master.gain.linearRampToValueAtTime(this.outputGain(), this.context.currentTime + .12);
        this.renderToggle();
        if (this.level !== 'off') this.chime([247, 330], .1);
    }

    private renderToggle(): void {
        const button = document.getElementById('audio-toggle');
        if (!button) return;
        button.textContent = this.level === 'full' ? '声音：标准' : this.level === 'low' ? '声音：轻' : '声音：关';
        button.setAttribute('aria-pressed', String(this.level !== 'off'));
        button.dataset.level = this.level;
        button.dataset.mood = this.mood;
        button.dataset.battle = String(this.battleActive);
        button.dataset.lastCue = this.lastCue;
        button.dataset.cueCount = String(this.cueCount);
        const moodNames: Record<Mood, string> = { village: '村落', road: '行旅', night: '夜色', dream: '梦境', danger: '危机', city: '洛阳' };
        button.title = `${moodNames[this.mood]}氛围 · 点击切换音量`;
    }

    private outputGain(): number {
        return this.level === 'off' ? 0 : this.level === 'low' ? .1 : .22;
    }

    private moodForPhase(phase: string): Mood {
        if (phase === 'dream') return 'dream';
        if (['ambush', 'finisher'].includes(phase)) return 'danger';
        if (['camp', 'forest'].includes(phase)) return 'night';
        if (['luoyang', 'arrival', 'luoyang-city', 'wharf', 'complete'].includes(phase)) return 'city';
        if (['battle', 'rescue', 'escort'].includes(phase)) return 'road';
        return 'village';
    }

    private moodForTone(tone: string): Mood {
        if (tone === 'dream') return 'dream';
        if (tone === 'danger' || tone === 'ambush') return 'danger';
        if (tone === 'night' || tone === 'rest' || tone === 'wharf' || tone === 'prison') return 'night';
        if (tone === 'city') return 'city';
        if (tone === 'drought') return 'village';
        return 'road';
    }
}
