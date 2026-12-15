import { getGameConfig } from './config';
import { ALL_ENEMY_TYPES, CHARACTERS, RELICS, STAGES } from './data';
import {
  BeamEffect,
  Brazier,
  CharacterId,
  Enemy,
  EnemyType,
  FloatingText,
  FxLevel,
  LightningBolt,
  Particle,
  Pickup,
  PlayerState,
  Projectile,
  RelicShrine,
  SlashEffect,
  StageId,
  VoidPortal,
  ZoneEffect,
} from './types';

export interface RenderContextState {
  time: number;
  stageId: StageId;
  fxLevel: FxLevel;
  cameraX: number;
  cameraY: number;
  shakeX: number;
  shakeY: number;
  player: PlayerState;
  playerStars: number;
  huangBerserk: boolean;
  enemies: Enemy[];
  projectiles: Projectile[];
  beams: BeamEffect[];
  slashes: SlashEffect[];
  zones: ZoneEffect[];
  lightnings: LightningBolt[];
  particles: Particle[];
  texts: FloatingText[];
  pickups: Pickup[];
  braziers: Brazier[];
  relicShrines: RelicShrine[];
  voidPortals: VoidPortal[];
  arenaHalfSize: number;
  arenaBorderColor: string;
  orbitBlades: Array<{ x: number; y: number; angle: number; radius: number; evolved: boolean }>;
  sanctumRadius: number;
  sanctumEvolved: boolean;
  sanctumPulse: number;
  freezeFlash: number;
  ultFlash: number;
  ultColor: string;
}

export class GameRenderer {
  private floorImgs: Partial<Record<StageId, HTMLImageElement>> = {};
  private floorPatterns: Partial<Record<StageId, CanvasPattern | null>> = {};
  private portraits: Partial<Record<CharacterId, HTMLImageElement>> = {};
  private charSprites: Partial<Record<CharacterId, HTMLImageElement>> = {};
  private enemySprites: Partial<Record<EnemyType, HTMLImageElement>> = {};
  private ambientEmbers: Array<{ x: number; y: number; r: number; vx: number; vy: number; alpha: number; color: string }> = [];

  // Offscreen sprite & vignette caches (eliminates per-frame gradients, setLineDash & 2000+ vector calls)
  private zoneSprites = new Map<string, HTMLCanvasElement>();
  private pickupSprites = new Map<string, HTMLCanvasElement>();
  private defaultEnemySprites = new Map<string, HTMLCanvasElement>();
  private projectileSprites = new Map<string, HTMLCanvasElement>();
  private vignetteCache: { width: number; height: number; stageId: StageId; canvas: HTMLCanvasElement } | null = null;
  private readonly ENEMY_CACHE_SIZE = 96;
  private readonly ENEMY_CACHE_BASE_R = 26;

  constructor() {
    this.reloadCustomAssets();
    this.initOffscreenSprites();
    for (let i = 0; i < 30; i++) {
      this.ambientEmbers.push({
        x: Math.random() * 1920,
        y: Math.random() * 1080,
        r: 1.2 + Math.random() * 2.0,
        vx: -10 + Math.random() * 20,
        vy: -14 - Math.random() * 22,
        alpha: 0.16 + Math.random() * 0.4,
        color: i % 3 === 0 ? '#38bdf8' : i % 3 === 1 ? '#fbbf24' : '#f97316',
      });
    }
  }

  private initOffscreenSprites(): void {
    // 1. Pre-rendered ground zone discs (128x128) — zero per-frame createRadialGradient or setLineDash!
    const makeZone = (
      key: string,
      stops: Array<[number, string]>,
      ringColor: string,
      dash: number[] | null
    ) => {
      const size = 128;
      const half = size * 0.5;
      const r = half - 4;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      if (!octx) return;
      const grad = octx.createRadialGradient(half, half, 4, half, half, r);
      for (const [stop, color] of stops) grad.addColorStop(stop, color);
      octx.fillStyle = grad;
      octx.beginPath();
      octx.arc(half, half, r, 0, Math.PI * 2);
      octx.fill();

      octx.strokeStyle = ringColor;
      octx.lineWidth = 2.2;
      if (dash) octx.setLineDash(dash);
      octx.beginPath();
      octx.arc(half, half, r * 0.93, 0, Math.PI * 2);
      octx.stroke();
      this.zoneSprites.set(key, off);
    };

    makeZone(
      'magma',
      [
        [0, 'rgba(255, 200, 80, 0.42)'],
        [0.6, 'rgba(234, 88, 12, 0.34)'],
        [1, 'rgba(185, 28, 28, 0)'],
      ],
      'rgba(251, 146, 60, 0.62)',
      [10, 7]
    );
    makeZone(
      'lava_geyser_active',
      [
        [0, 'rgba(255, 210, 90, 0.65)'],
        [0.6, 'rgba(234, 88, 12, 0.52)'],
        [1, 'rgba(185, 28, 28, 0)'],
      ],
      'rgba(253, 186, 116, 0.78)',
      [10, 6]
    );
    makeZone(
      'poison_pool',
      [
        [0, 'rgba(163, 230, 53, 0.4)'],
        [0.7, 'rgba(34, 197, 94, 0.28)'],
        [1, 'rgba(21, 128, 61, 0)'],
      ],
      'rgba(163, 230, 53, 0.58)',
      [7, 7]
    );
    makeZone(
      'star_circle',
      [
        [0, 'rgba(56, 189, 248, 0.22)'],
        [0.75, 'rgba(129, 140, 248, 0.16)'],
        [1, 'rgba(56, 189, 248, 0)'],
      ],
      'rgba(125, 211, 252, 0.7)',
      null
    );
    makeZone(
      'void_well',
      [
        [0, 'rgba(15, 23, 42, 0.72)'],
        [0.45, 'rgba(99, 102, 241, 0.42)'],
        [0.8, 'rgba(126, 34, 206, 0.28)'],
        [1, 'rgba(76, 29, 149, 0)'],
      ],
      'rgba(165, 180, 252, 0.72)',
      [9, 6]
    );
    makeZone(
      'blizzard_zone',
      [
        [0, 'rgba(186, 230, 253, 0.34)'],
        [0.65, 'rgba(56, 189, 248, 0.24)'],
        [1, 'rgba(14, 116, 144, 0)'],
      ],
      'rgba(125, 211, 252, 0.68)',
      [12, 7]
    );

    // 2. Pre-rendered XP Gems, Gold & Chest sprites — 1 drawImage per pickup!
    const gemDefs: Array<[string, string, string, number]> = [
      ['xp_small', '#38bdf8', '#bae6fd', 6],
      ['xp_medium', '#34d399', '#a7f3d0', 7.5],
      ['xp_large', '#c084fc', '#f5d0fe', 9],
      ['xp_epic', '#fbbf24', '#fef08a', 11],
    ];
    for (const [key, main, light, r] of gemDefs) {
      const s = 32;
      const cx = s * 0.5;
      const cy = s * 0.5;
      const off = document.createElement('canvas');
      off.width = s;
      off.height = s;
      const octx = off.getContext('2d');
      if (!octx) continue;
      octx.fillStyle = main;
      octx.strokeStyle = '#0f172a';
      octx.lineWidth = 1.6;
      octx.beginPath();
      octx.moveTo(cx, cy - r * 1.25);
      octx.lineTo(cx + r * 0.85, cy);
      octx.lineTo(cx, cy + r * 1.25);
      octx.lineTo(cx - r * 0.85, cy);
      octx.closePath();
      octx.fill();
      octx.stroke();

      octx.fillStyle = light;
      octx.beginPath();
      octx.moveTo(cx, cy - r * 0.85);
      octx.lineTo(cx + r * 0.32, cy - r * 0.1);
      octx.lineTo(cx, cy + r * 0.12);
      octx.lineTo(cx - r * 0.35, cy - r * 0.12);
      octx.closePath();
      octx.fill();
      this.pickupSprites.set(key, off);
    }

    // Gold coin
    {
      const off = document.createElement('canvas');
      off.width = 24;
      off.height = 24;
      const octx = off.getContext('2d');
      if (octx) {
        octx.fillStyle = '#f59e0b';
        octx.strokeStyle = '#1c1917';
        octx.lineWidth = 2;
        octx.beginPath();
        octx.arc(12, 12, 8, 0, Math.PI * 2);
        octx.fill();
        octx.stroke();
        octx.fillStyle = '#fef08a';
        octx.beginPath();
        octx.arc(10, 10, 3, 0, Math.PI * 2);
        octx.fill();
        this.pickupSprites.set('gold', off);
      }
    }

    // Golden chest + light beam pre-baked once!
    {
      const off = document.createElement('canvas');
      off.width = 48;
      off.height = 148;
      const octx = off.getContext('2d');
      if (octx) {
        const cx = 24;
        const cy = 126;
        const beamGrad = octx.createLinearGradient(cx, cy - 120, cx, cy + 15);
        beamGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
        beamGrad.addColorStop(1, 'rgba(251, 191, 36, 0.35)');
        octx.fillStyle = beamGrad;
        octx.fillRect(cx - 18, cy - 120, 36, 135);

        octx.fillStyle = '#78350f';
        octx.strokeStyle = '#fbbf24';
        octx.lineWidth = 3;
        octx.beginPath();
        octx.roundRect(cx - 16, cy - 12, 32, 24, 5);
        octx.fill();
        octx.stroke();
        octx.fillStyle = '#fbbf24';
        octx.fillRect(cx - 16, cy - 2, 32, 4);
        octx.beginPath();
        octx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        octx.fill();
        this.pickupSprites.set('chest', off);
      }
    }

    // 3. Pre-render default vector enemies (normal / frozen / hit variants)
    const cachedTypes: EnemyType[] = [
      'hound',
      'skeleton',
      'bomber',
      'shielder',
      'assassin',
      'beholder',
      'golem',
      'frost_mage',
      'necromancer',
      'void_blinker',
      'butcher',
      'broodmother',
    ];
    const states: Array<'normal' | 'frozen' | 'hit'> = ['normal', 'frozen', 'hit'];
    const size = this.ENEMY_CACHE_SIZE;
    const half = size * 0.5;
    const r = this.ENEMY_CACHE_BASE_R;

    for (const type of cachedTypes) {
      for (const st of states) {
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const octx = off.getContext('2d');
        if (!octx) continue;
        octx.translate(half, half);
        const isHit = st === 'hit';
        const isFrozen = st === 'frozen';

        if (type === 'hound') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#2e1065';
          octx.strokeStyle = '#09080f';
          octx.lineWidth = 2.8;
          octx.beginPath();
          octx.ellipse(0, 0, r * 1.12, r * 0.78, 0, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.beginPath();
          octx.moveTo(r * 0.35, -r * 0.45);
          octx.lineTo(r * 0.75, -r * 1.15);
          octx.lineTo(r * 0.95, -r * 0.25);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#e879f9';
          octx.beginPath();
          octx.arc(r * 0.48, -r * 0.14, 3.6, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'skeleton') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#1e293b';
          octx.strokeStyle = '#09080f';
          octx.lineWidth = 2.8;
          octx.beginPath();
          octx.arc(0, 3, r * 0.95, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = isHit ? '#ffffff' : '#cbd5e1';
          octx.beginPath();
          octx.arc(0, -r * 0.28, r * 0.56, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#38bdf8';
          octx.beginPath();
          octx.arc(r * 0.18, -r * 0.28, 3.2, 0, Math.PI * 2);
          octx.arc(-r * 0.18, -r * 0.28, 3.2, 0, Math.PI * 2);
          octx.fill();
          octx.strokeStyle = '#94a3b8';
          octx.lineWidth = 3.2;
          octx.beginPath();
          octx.moveTo(r * 0.7, 2);
          octx.lineTo(r * 1.3, -r * 0.7);
          octx.stroke();
        } else if (type === 'bomber') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#7c2d12';
          octx.strokeStyle = '#fb923c';
          octx.lineWidth = 3.0;
          octx.beginPath();
          octx.arc(0, 0, r, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#fef08a';
          octx.beginPath();
          octx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'shielder') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#334155';
          octx.strokeStyle = '#09080f';
          octx.lineWidth = 3;
          octx.beginPath();
          octx.arc(-2, 0, r * 0.9, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#475569';
          octx.strokeStyle = '#eab308';
          octx.lineWidth = 2.8;
          octx.beginPath();
          octx.roundRect(r * 0.2, -r * 0.95, r * 0.65, r * 1.9, 5);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#f87171';
          octx.beginPath();
          octx.arc(0, -r * 0.25, 3.4, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'assassin') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#18181b';
          octx.strokeStyle = '#f43f5e';
          octx.lineWidth = 2.5;
          octx.beginPath();
          octx.moveTo(r * 1.2, 0);
          octx.lineTo(-r * 0.9, -r * 0.85);
          octx.lineTo(-r * 0.45, 0);
          octx.lineTo(-r * 0.9, r * 0.85);
          octx.closePath();
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#fb7185';
          octx.beginPath();
          octx.arc(r * 0.35, -2, 3.0, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'beholder') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#3b0764';
          octx.strokeStyle = '#c084fc';
          octx.lineWidth = 2.8;
          octx.beginPath();
          octx.arc(0, -4, r, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#fae8ff';
          octx.beginPath();
          octx.ellipse(r * 0.15, -4, r * 0.52, r * 0.36, 0, 0, Math.PI * 2);
          octx.fill();
          octx.fillStyle = '#a21caf';
          octx.beginPath();
          octx.arc(r * 0.22, -4, r * 0.24, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'golem') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#292524';
          octx.strokeStyle = '#f97316';
          octx.lineWidth = 3;
          octx.beginPath();
          for (let k = 0; k < 7; k++) {
            const a = (k * Math.PI * 2) / 7;
            const rad = r * (k % 2 === 0 ? 1.05 : 0.88);
            const px = Math.cos(a) * rad;
            const py = Math.sin(a) * rad;
            if (k === 0) octx.moveTo(px, py);
            else octx.lineTo(px, py);
          }
          octx.closePath();
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#fb923c';
          octx.beginPath();
          octx.arc(r * 0.25, -r * 0.2, 4, 0, Math.PI * 2);
          octx.arc(-r * 0.25, -r * 0.2, 4, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'frost_mage') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#bae6fd' : '#0c4a6e';
          octx.strokeStyle = '#38bdf8';
          octx.lineWidth = 2.6;
          octx.beginPath();
          octx.moveTo(0, -r * 1.15);
          octx.lineTo(r * 0.92, r * 0.85);
          octx.lineTo(-r * 0.92, r * 0.85);
          octx.closePath();
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#e0f2fe';
          octx.beginPath();
          octx.arc(r * 0.22, -r * 0.15, 3.2, 0, Math.PI * 2);
          octx.arc(-r * 0.22, -r * 0.15, 3.2, 0, Math.PI * 2);
          octx.fill();
          octx.fillStyle = '#67e8f9';
          octx.beginPath();
          octx.moveTo(0, -r * 1.38);
          octx.lineTo(r * 0.24, -r * 0.92);
          octx.lineTo(-r * 0.24, -r * 0.92);
          octx.closePath();
          octx.fill();
        } else if (type === 'necromancer') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#14532d';
          octx.strokeStyle = '#a3e635';
          octx.lineWidth = 2.6;
          octx.beginPath();
          octx.arc(0, 2, r * 0.95, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = isHit ? '#ffffff' : '#0f172a';
          octx.beginPath();
          octx.arc(0, -r * 0.18, r * 0.56, 0, Math.PI * 2);
          octx.fill();
          octx.fillStyle = '#bef264';
          octx.beginPath();
          octx.arc(r * 0.18, -r * 0.2, 3.3, 0, Math.PI * 2);
          octx.arc(-r * 0.18, -r * 0.2, 3.3, 0, Math.PI * 2);
          octx.fill();
          octx.strokeStyle = '#d9f99d';
          octx.lineWidth = 2.8;
          octx.beginPath();
          octx.moveTo(r * 0.82, r * 0.7);
          octx.lineTo(r * 0.82, -r * 0.9);
          octx.stroke();
          octx.fillStyle = '#84cc16';
          octx.beginPath();
          octx.arc(r * 0.82, -r * 0.98, 5, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'void_blinker') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#312e81';
          octx.strokeStyle = '#c084fc';
          octx.lineWidth = 2.6;
          octx.beginPath();
          octx.moveTo(r * 1.25, 0);
          octx.lineTo(0, -r * 0.95);
          octx.lineTo(-r * 1.05, 0);
          octx.lineTo(0, r * 0.95);
          octx.closePath();
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#f0abfc';
          octx.beginPath();
          octx.arc(r * 0.24, 0, 4.4, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'butcher') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#450a0a';
          octx.strokeStyle = '#ef4444';
          octx.lineWidth = 3.2;
          octx.beginPath();
          octx.roundRect(-r * 0.95, -r * 0.88, r * 1.9, r * 1.76, 10);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#cbd5e1';
          octx.strokeStyle = '#1e293b';
          octx.lineWidth = 2;
          octx.beginPath();
          octx.rect(r * 0.65, -r * 1.05, r * 0.55, r * 1.2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#fde047';
          octx.beginPath();
          octx.arc(r * 0.16, -r * 0.25, 3.8, 0, Math.PI * 2);
          octx.arc(-r * 0.28, -r * 0.25, 3.8, 0, Math.PI * 2);
          octx.fill();
        } else if (type === 'broodmother') {
          octx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#1a2e05';
          octx.strokeStyle = '#84cc16';
          octx.lineWidth = 3;
          octx.beginPath();
          octx.ellipse(0, 0, r * 1.1, r * 0.9, 0, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.fillStyle = '#a3e635';
          for (const [px, py, pr] of [
            [-r * 0.35, -r * 0.25, 5],
            [r * 0.3, -r * 0.18, 4.5],
            [0, r * 0.28, 5.2],
            [-r * 0.45, r * 0.22, 3.8],
          ]) {
            octx.beginPath();
            octx.arc(px, py, pr, 0, Math.PI * 2);
            octx.fill();
          }
        }
        this.defaultEnemySprites.set(`${type}_${st}`, off);
      }
    }

    // 4. Pre-render player projectiles onto 48x48 offscreen canvases (zero per-frame path tessellation!)
    const makeProj = (key: string, drawFn: (octx: CanvasRenderingContext2D) => void) => {
      const off = document.createElement('canvas');
      off.width = 48;
      off.height = 48;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.translate(24, 24);
      drawFn(octx);
      this.projectileSprites.set(key, off);
    };

    const drawArrowSprite = (octx: CanvasRenderingContext2D, color: string, lw: number) => {
      octx.strokeStyle = '#ecfdf5';
      octx.lineWidth = lw;
      octx.beginPath();
      octx.moveTo(-14, 0);
      octx.lineTo(12, 0);
      octx.stroke();
      octx.fillStyle = color;
      octx.beginPath();
      octx.moveTo(18, 0);
      octx.lineTo(7, -5);
      octx.lineTo(10, 0);
      octx.lineTo(7, 5);
      octx.closePath();
      octx.fill();
    };
    makeProj('arrow', (o) => drawArrowSprite(o, '#34d399', 2.2));
    makeProj('arrow_evo', (o) => drawArrowSprite(o, '#bef264', 2.8));

    const drawFrostSprite = (octx: CanvasRenderingContext2D, fill: string) => {
      octx.fillStyle = fill;
      octx.strokeStyle = '#0369a1';
      octx.lineWidth = 1.8;
      octx.beginPath();
      octx.moveTo(20, 0);
      octx.lineTo(4, -5.5);
      octx.lineTo(-16, -2);
      octx.lineTo(-20, 0);
      octx.lineTo(-16, 2);
      octx.lineTo(4, 5.5);
      octx.closePath();
      octx.fill();
      octx.stroke();
    };
    makeProj('frost_lance', (o) => drawFrostSprite(o, '#7dd3fc'));
    makeProj('frost_lance_evo', (o) => drawFrostSprite(o, '#e0f2fe'));

    const drawStarSprite = (octx: CanvasRenderingContext2D, fill: string, s: number) => {
      octx.fillStyle = fill;
      octx.strokeStyle = '#e0f2fe';
      octx.lineWidth = 1.6;
      octx.beginPath();
      octx.moveTo(0, -s);
      octx.lineTo(s * 0.34, -s * 0.34);
      octx.lineTo(s, 0);
      octx.lineTo(s * 0.34, s * 0.34);
      octx.lineTo(0, s);
      octx.lineTo(-s * 0.34, s * 0.34);
      octx.lineTo(-s, 0);
      octx.lineTo(-s * 0.34, -s * 0.34);
      octx.closePath();
      octx.fill();
      octx.stroke();
    };
    makeProj('astral_bolt', (o) => drawStarSprite(o, '#38bdf8', 12));
    makeProj('astral_bolt_evo', (o) => drawStarSprite(o, '#c084fc', 15));

    makeProj('blizzard_orb', (o) => {
      o.fillStyle = '#38bdf8';
      o.strokeStyle = '#e0f2fe';
      o.lineWidth = 2.2;
      o.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI * 2) / 6;
        const rad = k % 2 === 0 ? 15 : 10;
        if (k === 0) o.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else o.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      o.closePath();
      o.fill();
      o.stroke();
    });

    makeProj('swarm', (o) => {
      o.fillStyle = '#a3e635';
      o.strokeStyle = '#14532d';
      o.lineWidth = 1.6;
      o.beginPath();
      o.moveTo(14, 0);
      o.lineTo(-4, -9);
      o.lineTo(-10, 0);
      o.lineTo(-4, 9);
      o.closePath();
      o.fill();
      o.stroke();
      o.fillStyle = '#fef08a';
      o.beginPath();
      o.arc(5, 0, 2.5, 0, Math.PI * 2);
      o.fill();
    });

    makeProj('frost_splinter', (o) => {
      o.fillStyle = '#bae6fd';
      o.strokeStyle = '#0284c7';
      o.lineWidth = 1.6;
      o.beginPath();
      o.moveTo(16, 0);
      o.lineTo(0, -6);
      o.lineTo(-14, 0);
      o.lineTo(0, 6);
      o.closePath();
      o.fill();
      o.stroke();
    });
  }

  public setStage(_stageId: StageId): void {
    // stageId passed directly into render()
  }

  public reloadCustomAssets(): void {
    const cfg = getGameConfig().customAssets;

    // 1. Stage floors
    (Object.keys(STAGES) as StageId[]).forEach((sid) => {
      const customUrl = cfg.stages[sid];
      const src = customUrl && customUrl.trim() ? customUrl : STAGES[sid].floorAsset;
      const img = new Image();
      img.src = src;
      img.onload = () => {
        this.floorImgs[sid] = img;
        this.floorPatterns[sid] = null;
      };
    });

    // 2. Characters (portrait + optional full-body custom sprite!)
    (Object.keys(CHARACTERS) as CharacterId[]).forEach((id) => {
      const cAsset = cfg.characters[id];
      const pSrc = cAsset?.portrait?.trim() ? cAsset.portrait : CHARACTERS[id].portrait;
      const pImg = new Image();
      pImg.src = pSrc;
      pImg.onload = () => {
        this.portraits[id] = pImg;
      };

      if (cAsset?.sprite?.trim()) {
        const sImg = new Image();
        sImg.src = cAsset.sprite;
        sImg.onload = () => {
          this.charSprites[id] = sImg;
        };
      } else {
        delete this.charSprites[id];
      }
    });

    // 3. Custom Enemy PNG Sprites (optional override per enemy/boss!)
    ALL_ENEMY_TYPES.forEach((etype) => {
      const eUrl = cfg.enemies[etype];
      if (eUrl && eUrl.trim()) {
        const img = new Image();
        img.src = eUrl;
        img.onload = () => {
          this.enemySprites[etype] = img;
        };
      } else {
        delete this.enemySprites[etype];
      }
    });
  }

  private getFxAlpha(fxLevel: FxLevel, projCount: number): number {
    const base = fxLevel === 'minimal' ? 0.34 : fxLevel === 'medium' ? 0.58 : 0.85;
    // Dynamic glare attenuation when many projectiles fill the late-game screen!
    const crowdDamp = projCount > 110 ? 0.78 : projCount > 60 ? 0.88 : 1;
    return base * crowdDamp;
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number, state: RenderContextState): void {
    ctx.save();
    ctx.fillStyle =
      state.stageId === 'molten_abyss'
        ? '#120809'
        : state.stageId === 'frost_sanctum'
        ? '#07111b'
        : state.stageId === 'void_rift'
        ? '#0b0716'
        : '#0c0b12';
    ctx.fillRect(0, 0, width, height);

    const camX = state.cameraX + state.shakeX;
    const camY = state.cameraY + state.shakeY;
    const fxAlpha = this.getFxAlpha(state.fxLevel, state.projectiles.length);

    ctx.save();
    ctx.translate(width * 0.5 - camX, height * 0.5 - camY);

    // LAYER 1: Floor & Bounded Arena Walls
    this.drawFloor(ctx, state.stageId, camX, camY, width, height, state.time);
    this.drawArenaBounds(ctx, state.arenaHalfSize, state.arenaBorderColor, state.time, camX, camY, width, height);

    // LAYER 2: Friendly ground zones (offscreen cached -> zero per-frame gradients!)
    this.drawZones(ctx, state.zones, state.time, fxAlpha, false, camX, camY, width, height);
    this.drawCrimsonSanctum(ctx, state, fxAlpha);

    // LAYER 3: Pickups, Braziers, Relic Shrines & Void Portals
    this.drawPickups(ctx, state.pickups, state.time, camX, camY, width, height);
    this.drawBraziers(ctx, state.braziers, state.time);
    this.drawRelicShrines(ctx, state.relicShrines, state.time);
    this.drawVoidPortals(ctx, state.voidPortals, state.time);

    // LAYER 4: Player Attack FX beneath entities (so enemies & player ALWAYS stay readable!)
    ctx.save();
    ctx.globalAlpha = fxAlpha;
    this.drawBeams(ctx, state.player, state.beams, state.time);
    this.drawOrbitBlades(ctx, state.orbitBlades, state.time);
    this.drawSlashes(ctx, state.slashes);
    this.drawProjectiles(ctx, state.projectiles, state.time, state.fxLevel, camX, camY, width, height);
    this.drawLightnings(ctx, state.lightnings);
    this.drawParticles(ctx, state.particles);
    ctx.restore();

    // LAYER 5: Enemies & Player (100% crisp & clear!)
    const visibleEnemies = state.enemies.filter(
      (e) =>
        !e.dead &&
        Math.abs(e.x - camX) < width * 0.6 + e.radius + 60 &&
        Math.abs(e.y - camY) < height * 0.6 + e.radius + 60
    );
    visibleEnemies.sort((a, b) => a.y - b.y);

    const py = state.player.y;
    let i = 0;
    while (i < visibleEnemies.length && visibleEnemies[i].y <= py) {
      this.drawEnemy(ctx, visibleEnemies[i], state.time);
      i++;
    }

    this.drawPlayer(ctx, state.player, state.playerStars, state.huangBerserk, state.time);

    while (i < visibleEnemies.length) {
      this.drawEnemy(ctx, visibleEnemies[i], state.time);
      i++;
    }

    // LAYER 6: DANGER ALWAYS ON TOP (100% crisp Enemy Bullets + Boss Red Telegraphs + Lava Warnings!)
    this.drawZones(ctx, state.zones, state.time, 1.0, true, camX, camY, width, height);
    this.drawEnemyProjectiles(ctx, state.projectiles, state.time);
    this.drawFloatingTexts(ctx, state.texts);

    ctx.restore();

    this.drawShrineIndicators(ctx, width, height, state);
    this.drawScreenAtmosphere(ctx, width, height, state);
    ctx.restore();
  }

  private drawFloor(
    ctx: CanvasRenderingContext2D,
    stageId: StageId,
    camX: number,
    camY: number,
    width: number,
    height: number,
    time: number
  ): void {
    const halfW = width * 0.5 + 120;
    const halfH = height * 0.5 + 120;
    const tileSize = 420;
    const img = this.floorImgs[stageId];

    if (img) {
      if (!this.floorPatterns[stageId]) {
        const off = document.createElement('canvas');
        off.width = tileSize;
        off.height = tileSize;
        const octx = off.getContext('2d');
        if (octx) {
          octx.drawImage(img, 0, 0, tileSize, tileSize);
          octx.fillStyle =
            stageId === 'molten_abyss'
              ? 'rgba(18, 6, 4, 0.36)'
              : stageId === 'frost_sanctum'
              ? 'rgba(6, 18, 32, 0.34)'
              : stageId === 'void_rift'
              ? 'rgba(12, 6, 26, 0.34)'
              : 'rgba(10, 9, 18, 0.38)';
          octx.fillRect(0, 0, tileSize, tileSize);
          this.floorPatterns[stageId] = ctx.createPattern(off, 'repeat');
        }
      }
      const pat = this.floorPatterns[stageId];
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(camX - halfW, camY - halfH, halfW * 2, halfH * 2);
      }
    } else {
      ctx.fillStyle =
        stageId === 'molten_abyss'
          ? '#1c0d0c'
          : stageId === 'frost_sanctum'
          ? '#0c1c2c'
          : stageId === 'void_rift'
          ? '#140b24'
          : '#14121d';
      ctx.fillRect(camX - halfW, camY - halfH, halfW * 2, halfH * 2);
    }

    const landmarkStep = 640;
    const lx0 = Math.floor((camX - halfW) / landmarkStep) * landmarkStep;
    const ly0 = Math.floor((camY - halfH) / landmarkStep) * landmarkStep;
    ctx.save();
    for (let x = lx0; x <= camX + halfW; x += landmarkStep) {
      for (let y = ly0; y <= camY + halfH; y += landmarkStep) {
        const pulse = 0.06 + 0.03 * Math.sin(time * 1.4 + (x + y) * 0.01);
        ctx.strokeStyle =
          stageId === 'molten_abyss'
            ? `rgba(249, 115, 22, ${pulse * 1.2})`
            : stageId === 'frost_sanctum'
            ? `rgba(56, 189, 248, ${pulse * 1.25})`
            : stageId === 'void_rift'
            ? `rgba(192, 132, 252, ${pulse * 1.25})`
            : `rgba(217, 174, 102, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 76, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawArenaBounds(
    ctx: CanvasRenderingContext2D,
    halfSize: number,
    borderColor: string,
    time: number,
    camX: number,
    camY: number,
    width: number,
    height: number
  ): void {
    const viewL = camX - width * 0.5 - 120;
    const viewR = camX + width * 0.5 + 120;
    const viewT = camY - height * 0.5 - 120;
    const viewB = camY + height * 0.5 + 120;
    // Fast skip when viewport is completely inside the arena
    if (viewL > -halfSize + 40 && viewR < halfSize - 40 && viewT > -halfSize + 40 && viewB < halfSize - 40) {
      return;
    }

    ctx.save();
    // Dark abyssal void mask outside the bounded arena
    ctx.fillStyle = 'rgba(4, 3, 10, 0.78)';
    if (viewL < -halfSize) ctx.fillRect(viewL, viewT, -halfSize - viewL, viewB - viewT);
    if (viewR > halfSize) ctx.fillRect(halfSize, viewT, viewR - halfSize, viewB - viewT);
    const midL = Math.max(viewL, -halfSize);
    const midR = Math.min(viewR, halfSize);
    if (midR > midL) {
      if (viewT < -halfSize) ctx.fillRect(midL, viewT, midR - midL, -halfSize - viewT);
      if (viewB > halfSize) ctx.fillRect(midL, halfSize, midR - midL, viewB - halfSize);
    }

    // Outer runic barrier wall
    const pulse = 0.75 + 0.25 * Math.sin(time * 3.2);
    ctx.strokeStyle = borderColor;
    ctx.globalAlpha = 0.85 * pulse;
    ctx.lineWidth = 8;
    ctx.strokeRect(-halfSize, -halfSize, halfSize * 2, halfSize * 2);

    ctx.strokeStyle = '#fef08a';
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.setLineDash([22, 16]);
    ctx.strokeRect(-halfSize + 10, -halfSize + 10, halfSize * 2 - 20, halfSize * 2 - 20);
    ctx.restore();
  }

  private drawRelicShrines(ctx: CanvasRenderingContext2D, shrines: RelicShrine[], time: number): void {
    for (let i = 0; i < shrines.length; i++) {
      const s = shrines[i];
      if (s.collected) continue;
      const relic = RELICS[s.relicId];
      const pulse = 1 + 0.1 * Math.sin(time * 4.5 + i * 2);
      const bob = Math.sin(time * 3.5 + i) * 5;

      ctx.save();
      ctx.translate(s.x, s.y);

      // Golden sky beacon beam
      const beamGrad = ctx.createLinearGradient(0, -170, 0, 22);
      beamGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
      beamGrad.addColorStop(1, `${relic.color}55`);
      ctx.fillStyle = beamGrad;
      ctx.fillRect(-30, -170, 60, 192);

      // Stone altar base
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = relic.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 12, 36 * pulse, 18 * pulse, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 12, 26, 12, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Floating Relic orb + icon
      ctx.fillStyle = 'rgba(10, 9, 20, 0.9)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, -14 + bob, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(relic.icon, 0, -13 + bob);

      // Shrine name label
      ctx.font = '800 12px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#09080f';
      ctx.fillText(`🏛 遗物祭坛 · ${relic.name}`, 1, -44);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(`🏛 遗物祭坛 · ${relic.name}`, 0, -45);

      ctx.restore();
    }
  }

  private drawVoidPortals(ctx: CanvasRenderingContext2D, portals: VoidPortal[], time: number): void {
    for (let i = 0; i < portals.length; i++) {
      const vp = portals[i];
      if (vp.dead) continue;
      ctx.save();
      ctx.translate(vp.x, vp.y);
      const pulse = 1 + 0.08 * Math.sin(time * 7 + vp.id);
      const r = 34 * pulse;

      // Swirling rift core
      ctx.fillStyle = vp.hitFlash > 0 ? '#ffffff' : 'rgba(24, 10, 48, 0.92)';
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(time * 2.8);
      ctx.strokeStyle = '#818cf8';
      ctx.lineWidth = 2.4;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (0.45 + k * 0.2), k * 2, k * 2 + Math.PI * 1.15);
        ctx.stroke();
      }
      ctx.restore();

      // HP bar above portal
      ctx.save();
      ctx.translate(vp.x, vp.y);
      const barW = 58;
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillRect(-barW * 0.5, -46, barW, 6);
      ctx.fillStyle = '#c084fc';
      ctx.fillRect(-barW * 0.5 + 1, -45, (barW - 2) * Math.max(0, vp.hp / vp.maxHp), 4);
      ctx.restore();
    }
  }

  private drawShrineIndicators(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: RenderContextState
  ): void {
    if (!state.relicShrines || state.relicShrines.length === 0) return;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const padX = Math.max(76, Math.min(cx - 48, cx - 72));
    const padY = Math.max(76, Math.min(cy - 48, cy - 72));

    for (let i = 0; i < state.relicShrines.length; i++) {
      const s = state.relicShrines[i];
      if (s.collected) continue;
      const sx = s.x - state.cameraX + cx;
      const sy = s.y - state.cameraY + cy;
      // Already visible on screen -> no edge indicator needed
      if (sx > 56 && sx < width - 56 && sy > 56 && sy < height - 56) continue;

      const dx = s.x - state.player.x;
      const dy = s.y - state.player.y;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const t = Math.min(
        Math.abs(cos) > 1e-4 ? padX / Math.abs(cos) : 9999,
        Math.abs(sin) > 1e-4 ? padY / Math.abs(sin) : 9999
      );
      const ix = cx + cos * t;
      const iy = cy + sin * t;
      const relic = RELICS[s.relicId];

      ctx.save();
      ctx.translate(ix, iy);

      // Golden direction chevron
      ctx.save();
      ctx.rotate(angle);
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#09080f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(26, 0);
      ctx.lineTo(14, -8);
      ctx.lineTo(14, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Badge pill
      ctx.fillStyle = 'rgba(15, 12, 26, 0.88)';
      ctx.strokeStyle = relic.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(relic.icon, 0, 0);

      ctx.font = '800 11px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#09080f';
      ctx.fillText(`${Math.round(dist / 10)}m`, 1, 26);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(`${Math.round(dist / 10)}m`, 0, 25);

      ctx.restore();
    }
  }

  private drawZones(
    ctx: CanvasRenderingContext2D,
    zones: ZoneEffect[],
    time: number,
    alphaScale: number,
    dangerOnly: boolean,
    camX: number,
    camY: number,
    width: number,
    height: number
  ): void {
    const halfW = width * 0.55;
    const halfH = height * 0.55;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const isDanger = z.kind === 'boss_telegraph' || z.kind === 'lava_geyser_warn';
      if (isDanger !== dangerOnly) continue;
      if (Math.abs(z.x - camX) > halfW + z.radius || Math.abs(z.y - camY) > halfH + z.radius) continue;

      const ratio = Math.max(0, Math.min(1, z.life / z.maxLife));
      if (
        z.kind === 'magma' ||
        z.kind === 'lava_geyser_active' ||
        z.kind === 'poison_pool' ||
        z.kind === 'blizzard_zone'
      ) {
        const sprite = this.zoneSprites.get(z.kind);
        if (sprite) {
          const prevAlpha = ctx.globalAlpha;
          ctx.globalAlpha = Math.max(0.05, ratio * alphaScale);
          const d = z.radius * 2;
          ctx.drawImage(sprite, z.x - z.radius, z.y - z.radius, d, d);
          ctx.globalAlpha = prevAlpha;
        }
      } else if (z.kind === 'void_well') {
        ctx.save();
        const sprite = this.zoneSprites.get('void_well');
        if (sprite) {
          ctx.globalAlpha = Math.max(0.08, ratio * alphaScale);
          const d = z.radius * 2;
          ctx.drawImage(sprite, z.x - z.radius, z.y - z.radius, d, d);
        }
        ctx.globalAlpha = Math.max(0.15, ratio * alphaScale);
        ctx.translate(z.x, z.y);
        ctx.rotate(-time * 2.2);
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.arc(0, 0, z.radius * (0.28 + k * 0.24), k * 2.1, k * 2.1 + Math.PI * 1.15);
          ctx.stroke();
        }
        ctx.restore();
      } else if (z.kind === 'star_circle') {
        ctx.save();
        const sprite = this.zoneSprites.get('star_circle');
        if (sprite) {
          ctx.globalAlpha = Math.max(0.05, ratio * alphaScale);
          const d = z.radius * 2;
          ctx.drawImage(sprite, z.x - z.radius, z.y - z.radius, d, d);
        }
        ctx.globalAlpha = 1;
        ctx.translate(z.x, z.y);
        ctx.rotate(time * 0.6);
        ctx.strokeStyle = `rgba(165, 180, 252, ${0.42 * alphaScale * ratio})`;
        ctx.lineWidth = 1.8;
        for (let tri = 0; tri < 2; tri++) {
          ctx.beginPath();
          for (let k = 0; k < 3; k++) {
            const a = (k * Math.PI * 2) / 3 + tri * (Math.PI / 3);
            const px = Math.cos(a) * z.radius * 0.88;
            const py = Math.sin(a) * z.radius * 0.88;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
        ctx.restore();
      } else if (isDanger) {
        // DANGER TELEGRAPHS: ALWAYS crisp, high-contrast, never hidden by FX!
        const fillProgress = 1 - ratio;
        const isLava = z.kind === 'lava_geyser_warn';
        ctx.fillStyle = isLava ? 'rgba(249, 115, 22, 0.18)' : 'rgba(225, 29, 72, 0.2)';
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isLava ? 'rgba(251, 146, 60, 0.42)' : 'rgba(244, 63, 94, 0.42)';
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius * fillProgress, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isLava ? '#fed7aa' : '#fda4af';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawCrimsonSanctum(ctx: CanvasRenderingContext2D, state: RenderContextState, fxAlpha: number): void {
    if (state.sanctumRadius <= 0) return;
    const { x, y } = state.player;
    const r = state.sanctumRadius;
    const evo = state.sanctumEvolved;

    ctx.save();
    const grad = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    grad.addColorStop(0, 'rgba(129, 140, 248, 0.02)');
    grad.addColorStop(0.75, `rgba(129, 140, 248, ${0.12 * fxAlpha})`);
    grad.addColorStop(1, evo ? `rgba(251, 191, 36, ${0.26 * fxAlpha})` : `rgba(192, 132, 252, ${0.22 * fxAlpha})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(x, y);
    ctx.rotate(state.time * (evo ? 0.85 : 0.4));
    ctx.strokeStyle = evo ? `rgba(251, 191, 36, ${0.65 * fxAlpha})` : `rgba(192, 132, 252, ${0.55 * fxAlpha})`;
    ctx.lineWidth = evo ? 2.6 : 1.8;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawBeams(ctx: CanvasRenderingContext2D, player: PlayerState, beams: BeamEffect[], time: number): void {
    if (beams.length === 0) return;
    ctx.save();
    ctx.translate(player.x, player.y);
    for (const b of beams) {
      const ex = Math.cos(b.angle) * b.length;
      const ey = Math.sin(b.angle) * b.length;
      const pulse = 0.88 + 0.12 * Math.sin(time * 18);

      ctx.strokeStyle = b.glowColor;
      ctx.lineWidth = b.width * 1.7 * pulse;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = b.width * 0.55 * pulse;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPickups(
    ctx: CanvasRenderingContext2D,
    pickups: Pickup[],
    time: number,
    camX: number,
    camY: number,
    width: number,
    height: number
  ): void {
    const halfW = width * 0.55 + 40;
    const halfH = height * 0.55 + 40;
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (Math.abs(p.x - camX) > halfW || Math.abs(p.y - camY) > halfH) continue;
      const bob = Math.sin(time * 5 + p.bobOffset) * 3;
      const py = p.y + bob;

      const cached = this.pickupSprites.get(p.type);
      if (cached) {
        if (p.type === 'chest') {
          ctx.drawImage(cached, p.x - 24, py - 126);
        } else {
          ctx.drawImage(cached, p.x - cached.width * 0.5, py - cached.height * 0.5);
        }
        continue;
      }

      ctx.save();
      if (p.type === 'meat') {
        ctx.fillStyle = '#e11d48';
        ctx.strokeStyle = '#fef2f2';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, py + 2, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(p.x - 3, py - 11, 6, 5);
      } else if (p.type === 'magnet') {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(p.x, py, 8, Math.PI, 0);
        ctx.lineTo(p.x + 8, py + 7);
        ctx.moveTo(p.x - 8, py);
        ctx.lineTo(p.x - 8, py + 7);
        ctx.stroke();
      } else if (p.type === 'freeze') {
        ctx.strokeStyle = '#cffafe';
        ctx.lineWidth = 2.5;
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(p.x - Math.cos(a) * 9, py - Math.sin(a) * 9);
          ctx.lineTo(p.x + Math.cos(a) * 9, py + Math.sin(a) * 9);
          ctx.stroke();
        }
      } else if (p.type === 'bomb') {
        ctx.fillStyle = '#292524';
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, py, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(p.x + 5, py - 9, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawBraziers(ctx: CanvasRenderingContext2D, braziers: Brazier[], time: number): void {
    for (const b of braziers) {
      if (b.dead) continue;
      ctx.save();
      const flicker = 0.85 + 0.15 * Math.sin(time * 11 + b.flickerOffset);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 12, 16, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : '#44403c';
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(b.x - 14, b.y - 2);
      ctx.lineTo(b.x + 14, b.y - 2);
      ctx.lineTo(b.x + 8, b.y + 11);
      ctx.lineTo(b.x - 8, b.y + 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(b.x - 9, b.y - 2);
      ctx.quadraticCurveTo(b.x - 4, b.y - 20 * flicker, b.x, b.y - 22 * flicker);
      ctx.quadraticCurveTo(b.x + 5, b.y - 18 * flicker, b.x + 9, b.y - 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(b.x - 4, b.y - 2);
      ctx.quadraticCurveTo(b.x, b.y - 14 * flicker, b.x + 4, b.y - 2);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    p: PlayerState,
    stars: number,
    huangBerserk: boolean,
    time: number
  ): void {
    const cfg = CHARACTERS[p.charId];
    const customChar = getGameConfig().customAssets.characters[p.charId];
    const moving = Math.hypot(p.vx, p.vy) > 10;
    const bob = moving ? Math.sin(time * 13) * 2.8 : Math.sin(time * 3.5) * 1.4;
    const baseRadius = p.charId === 'huanghongjia' ? 28 : 25;
    const radius = huangBerserk ? baseRadius * 1.16 : baseRadius;
    const poweredUp =
      p.ultActiveTimer > 0 || huangBerserk || (p.charId === 'wangping' && p.wangpingFrenzyTimer > 0);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Ground Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.beginPath();
    ctx.ellipse(0, radius * 0.78, radius * 0.92, radius * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle foot magic ring
    ctx.strokeStyle = poweredUp ? '#fde047' : `${cfg.accent}99`;
    ctx.lineWidth = poweredUp ? 2.4 : 1.5;
    ctx.save();
    ctx.translate(0, 10);
    ctx.scale(1, 0.56);
    ctx.rotate(time * (poweredUp ? 3.2 : 1.0));
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, radius + 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(0, bob);

    // Custom Full-Body Transparent PNG Sprite Mode!
    const fullSprite = this.charSprites[p.charId];
    if (customChar?.spriteMode === 'sprite' && fullSprite) {
      const scale = (customChar.spriteScale || 1) * (huangBerserk ? 1.16 : 1);
      const drawSize = radius * 2.75 * scale;
      const facingLeft = Math.cos(p.facingAngle) < -0.1;
      ctx.save();
      if (facingLeft) ctx.scale(-1, 1);
      ctx.drawImage(fullSprite, -drawSize / 2, -drawSize * 0.58, drawSize, drawSize);
      ctx.restore();
      if (p.hitFlash > 0) {
        ctx.fillStyle = `rgba(255, 80, 80, ${Math.min(0.5, p.hitFlash * 2.5)})`;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Ornate Hades Portrait Medallion Mode (default)
      const portrait = this.portraits[p.charId];
      ctx.save();
      ctx.shadowColor = huangBerserk ? '#ef4444' : poweredUp ? '#fde047' : cfg.accent;
      ctx.shadowBlur = poweredUp ? 18 : 10;
      ctx.fillStyle = '#0f0d16';
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      if (portrait) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, radius - 2.5, 0, Math.PI * 2);
        ctx.clip();
        const srcSize = Math.min(portrait.width, portrait.height) * 0.74;
        const sx = (portrait.width - srcSize) * 0.5;
        const sy = Math.min(portrait.height - srcSize, portrait.height * 0.05);
        ctx.drawImage(
          portrait,
          sx,
          sy,
          srcSize,
          srcSize,
          -(radius - 2),
          -(radius - 2),
          (radius - 2) * 2,
          (radius - 2) * 2
        );
        if (p.hitFlash > 0) {
          ctx.fillStyle = `rgba(255, 80, 80, ${Math.min(0.6, p.hitFlash * 3)})`;
          ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
        }
        ctx.restore();
      }

      ctx.strokeStyle = '#09080f';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = stars >= 5 ? '#fef08a' : poweredUp ? '#fde047' : '#eab308';
      ctx.lineWidth = stars >= 5 ? 3 : 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = huangBerserk ? '#ef4444' : cfg.accent;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Jia Tao Shield Bubble
    if (p.shield > 0) {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 5★ Golden Crown
    if (stars >= 5) {
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#09080f';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-9, -radius - 2);
      ctx.lineTo(-11, -radius - 11);
      ctx.lineTo(-4, -radius - 6);
      ctx.lineTo(0, -radius - 13);
      ctx.lineTo(4, -radius - 6);
      ctx.lineTo(11, -radius - 11);
      ctx.lineTo(9, -radius - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Aim chevron
    ctx.save();
    ctx.rotate(p.aimAngle);
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(radius + 9, 0);
    ctx.lineTo(radius + 2, -4.5);
    ctx.lineTo(radius + 2, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Compact In-World HP + Shield + Ult bar
    const barW = 56;
    const barH = 6;
    const barY = radius + 16;
    ctx.fillStyle = 'rgba(9, 8, 15, 0.85)';
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-barW / 2, barY, barW, barH, 3);
    ctx.fill();
    ctx.stroke();

    const hpPct = Math.max(0, Math.min(1, p.hp / p.maxHp));
    ctx.fillStyle = hpPct > 0.35 ? '#ef4444' : '#fb7185';
    ctx.beginPath();
    ctx.roundRect(-barW / 2 + 1, barY + 1, (barW - 2) * hpPct, barH - 2, 2);
    ctx.fill();

    if (p.shield > 0 && p.maxShield > 0) {
      const sPct = Math.min(1, p.shield / p.maxShield);
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(-barW / 2 + 1, barY, (barW - 2) * sPct, 2.2);
    }

    const ultPct = Math.max(0, Math.min(1, 1 - p.ultTimer / cfg.ultCooldown));
    ctx.fillStyle = ultPct >= 1 ? '#fde047' : `${cfg.accent}bb`;
    ctx.fillRect(-barW / 2 + 1, barY + barH + 2, (barW - 2) * ultPct, 2.5);

    ctx.restore();
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, time: number): void {
    ctx.save();
    ctx.translate(e.x, e.y);

    const wobble = Math.sin(time * 7 + e.animOffset);
    const squashX = 1 + wobble * 0.05;
    const squashY = 1 - wobble * 0.05;
    const r = e.radius;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.72, r * 0.9, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    if (e.isBoss || e.isElite) {
      ctx.strokeStyle = e.enraged
        ? '#fde047'
        : e.isBoss
        ? 'rgba(244, 63, 94, 0.85)'
        : 'rgba(251, 191, 36, 0.78)';
      ctx.lineWidth = e.isBoss ? 3.5 : 2.2;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.65, r * 1.3, r * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (e.vulnerableTimer > 0) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.scale(e.facing < 0 ? -squashX : squashX, squashY);

    const customImg = this.enemySprites[e.type];
    const isHit = e.hitFlash > 0;
    const isFrozen = e.freezeTimer > 0;
    const stateSuffix = isHit ? 'hit' : isFrozen ? 'frozen' : 'normal';
    const cachedSprite = !customImg ? this.defaultEnemySprites.get(`${e.type}_${stateSuffix}`) : undefined;

    if (customImg) {
      // Custom Transparent PNG/WebP Enemy / Boss Sprite with automatic animation & status tints!
      const drawSize = r * 2.55;
      ctx.drawImage(customImg, -drawSize / 2, -drawSize * 0.56, drawSize, drawSize);
      if (isHit) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (isFrozen) {
        ctx.fillStyle = 'rgba(103, 232, 249, 0.42)';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (cachedSprite) {
      // Fast offscreen-cached enemy sprite (1 GPU drawImage instead of 10+ vector strokes!)
      const pulse = e.type === 'bomber' ? 0.88 + 0.16 * Math.sin(time * 16 + e.id) : 1;
      const drawSize = (this.ENEMY_CACHE_SIZE * (r / this.ENEMY_CACHE_BASE_R)) * pulse;
      ctx.drawImage(cachedSprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
    } else if (e.type === 'bat') {
      const flap = Math.sin(time * 18 + e.animOffset) * r * 0.6;
      ctx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : '#4c0519';
      ctx.strokeStyle = '#09080f';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-r * 1.2, -r * 0.9 + flap, -r * 1.7, flap * 0.5);
      ctx.quadraticCurveTo(-r * 0.9, r * 0.5, 0, r * 0.25);
      ctx.quadraticCurveTo(r * 0.9, r * 0.5, r * 1.7, flap * 0.5);
      ctx.quadraticCurveTo(r * 1.2, -r * 0.9 + flap, 0, 0);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isHit ? '#ffffff' : '#881337';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.arc(r * 0.22, -2, 2.5, 0, Math.PI * 2);
      ctx.arc(-r * 0.22, -2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const bossMain =
        e.type === 'boss_reaper'
          ? '#1e1b4b'
          : e.type === 'boss_tyrant' || e.type === 'boss_sargeras'
          ? '#450a0a'
          : e.type === 'boss_vlad'
          ? '#4c0519'
          : e.type === 'boss_freya'
          ? '#0c4a6e'
          : e.type === 'boss_nzoth'
          ? '#1e1038'
          : '#2e1065';
      const bossTrim =
        e.type === 'boss_reaper'
          ? '#38bdf8'
          : e.type === 'boss_sargeras'
          ? '#fde047'
          : e.type === 'boss_tyrant'
          ? '#f97316'
          : e.type === 'boss_freya'
          ? '#67e8f9'
          : e.type === 'boss_nzoth'
          ? '#c084fc'
          : '#f43f5e';

      ctx.strokeStyle = e.enraged ? '#fde047' : bossTrim;
      ctx.lineWidth = e.enraged ? 4.5 : 3.2;
      ctx.beginPath();
      ctx.arc(0, -4, r * (e.enraged ? 1.26 + 0.05 * Math.sin(time * 14) : 1.18), 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = isHit ? '#ffffff' : isFrozen ? '#67e8f9' : bossMain;
      ctx.strokeStyle = '#09080f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle =
        e.type === 'boss_sargeras'
          ? '#f97316'
          : e.type === 'boss_freya'
          ? '#bae6fd'
          : e.type === 'boss_nzoth'
          ? '#a855f7'
          : '#eab308';
      ctx.beginPath();
      ctx.moveTo(-r * 0.45, -r * 0.6);
      ctx.quadraticCurveTo(-r * 1.15, -r * 1.25, -r * 0.65, -r * 1.48);
      ctx.quadraticCurveTo(-r * 0.65, -r * 0.95, -r * 0.15, -r * 0.78);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(r * 0.45, -r * 0.6);
      ctx.quadraticCurveTo(r * 1.15, -r * 1.25, r * 0.65, -r * 1.48);
      ctx.quadraticCurveTo(r * 0.65, -r * 0.95, r * 0.15, -r * 0.78);
      ctx.fill();
      ctx.stroke();

      if (e.type === 'boss_nzoth') {
        // Giant central cosmic eye
        ctx.fillStyle = '#fae8ff';
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.08, r * 0.56, r * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9333ea';
        ctx.beginPath();
        ctx.arc(0, -r * 0.08, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#09080f';
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.08, 4, r * 0.18, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = e.type === 'boss_freya' ? '#e0f2fe' : '#fef08a';
        ctx.beginPath();
        ctx.ellipse(-r * 0.28, -r * 0.15, 7, 4, -0.25, 0, Math.PI * 2);
        ctx.ellipse(r * 0.28, -r * 0.15, 7, 4, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    // Subtle status badges
    if (e.burnTimer > 0) {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.85)';
      ctx.beginPath();
      ctx.arc(Math.sin(time * 20 + e.id) * 5, -r * 0.85, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (e.poisonStacks > 0) {
      ctx.fillStyle = 'rgba(163, 230, 53, 0.9)';
      ctx.beginPath();
      ctx.arc(-6, -r * 0.85, 3.8 + Math.min(2.5, e.poisonStacks * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
    if (e.shockTimer > 0) {
      ctx.fillStyle = 'rgba(192, 132, 252, 0.9)';
      ctx.beginPath();
      ctx.arc(6, -r * 0.85, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (
      (e.isElite || e.type === 'golem' || e.type === 'shielder' || e.type === 'butcher' || e.type === 'broodmother') &&
      !e.isBoss &&
      e.hp < e.maxHp
    ) {
      const w = r * 1.8;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(-w / 2, -r - 12, w, 5);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-w / 2 + 1, -r - 11, (w - 2) * Math.max(0, e.hp / e.maxHp), 3);
    }

    ctx.restore();
  }

  private drawOrbitBlades(
    ctx: CanvasRenderingContext2D,
    blades: Array<{ x: number; y: number; angle: number; radius: number; evolved: boolean }>,
    time: number
  ): void {
    for (const b of blades) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle + time * 10);

      ctx.fillStyle = b.evolved ? '#fde047' : '#fb7185';
      ctx.strokeStyle = '#1f0714';
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.quadraticCurveTo(b.radius * 0.9, -b.radius * 0.65, b.radius * 1.22, 0);
        ctx.quadraticCurveTo(b.radius * 0.6, b.radius * 0.25, 0, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private drawSlashes(ctx: CanvasRenderingContext2D, slashes: SlashEffect[]): void {
    for (const s of slashes) {
      const t = Math.max(0, Math.min(1, s.life / s.maxLife));
      ctx.save();
      ctx.translate(s.x, s.y);

      if (s.is360) {
        const currentR = s.radius * (0.45 + 0.55 * (1 - t));
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 10 * t;
        ctx.beginPath();
        ctx.arc(0, 0, currentR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = s.glowColor;
        ctx.lineWidth = 3.5 * t;
        ctx.beginPath();
        ctx.arc(0, 0, currentR * 0.95, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const startA = s.angle - s.arc * 0.5;
        const endA = s.angle + s.arc * 0.5;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 20 * t;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, s.radius * (0.88 + (1 - t) * 0.14), startA, endA);
        ctx.stroke();

        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 6 * t;
        ctx.beginPath();
        ctx.arc(0, 0, s.radius * (0.94 + (1 - t) * 0.12), startA + 0.08, endA - 0.08);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawEnemyProjectiles(ctx: CanvasRenderingContext2D, projectiles: Projectile[], time: number): void {
    // ALWAYS 100% crisp, high-contrast with dark halo so player never misses incoming enemy bullets!
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p.fromEnemy) continue;
      const pulse = 1 + 0.12 * Math.sin(time * 18 + p.id);
      ctx.fillStyle = '#09080f';
      ctx.beginPath();
      ctx.arc(p.x, p.y, (p.radius + 3) * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    projectiles: Projectile[],
    time: number,
    fxLevel: FxLevel,
    camX: number,
    camY: number,
    width: number,
    height: number
  ): void {
    const halfW = width * 0.56 + 60;
    const halfH = height * 0.56 + 60;
    const drawTrails = fxLevel !== 'minimal' && projectiles.length <= 85;
    for (let idx = 0; idx < projectiles.length; idx++) {
      const p = projectiles[idx];
      if (p.fromEnemy) continue;
      if (Math.abs(p.x - camX) > halfW + p.radius || Math.abs(p.y - camY) > halfH + p.radius) continue;
      ctx.save();

      if (p.isTornado) {
        ctx.translate(p.x, p.y);
        for (let ring = 0; ring < 3; ring++) {
          ctx.save();
          ctx.rotate(time * (7 + ring * 2.5) + p.id + ring * 1.2);
          ctx.strokeStyle =
            ring === 0 ? '#e0f2fe' : ring === 2 && p.glowColor ? p.glowColor : p.color;
          ctx.lineWidth = (p.evolved ? 3.8 : 3.2) - ring * 0.7;
          const rr = p.radius * (0.36 + ring * 0.28);
          ctx.beginPath();
          ctx.arc(0, 0, rr, 0, Math.PI * 1.35);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
        continue;
      }

      if (p.isTeslaOrb) {
        ctx.translate(p.x, p.y);
        const pulse = 1 + 0.14 * Math.sin(time * 16 + p.id);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 0.72 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.rotate(time * 9 + p.id);
        ctx.strokeStyle = p.glowColor || '#c084fc';
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 2; k++) {
          ctx.beginPath();
          ctx.arc(0, 0, p.radius * (1.05 + k * 0.25), k * Math.PI, k * Math.PI + Math.PI * 0.85);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      if (p.isFlameWave) {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(8, p.radius * 0.32);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(-p.radius * 0.35, 0, p.radius * 0.92, -0.95, 0.95);
        ctx.stroke();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = Math.max(3, p.radius * 0.12);
        ctx.beginPath();
        ctx.arc(-p.radius * 0.32, 0, p.radius * 0.96, -0.72, 0.72);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      if (drawTrails && p.trail.length > 1) {
        ctx.strokeStyle = p.glowColor;
        ctx.lineWidth = Math.max(1.8, p.radius * 0.55);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        for (let i = 1; i < p.trail.length; i++) {
          ctx.lineTo(p.trail[i].x, p.trail[i].y);
        }
        ctx.stroke();
      }

      ctx.translate(p.x, p.y);

      if (p.isSwarm) {
        ctx.rotate(p.angle);
        const sp = this.projectileSprites.get('swarm');
        if (sp) ctx.drawImage(sp, -24, -24);
      } else if (p.isFrostSplinter) {
        ctx.rotate(p.angle);
        const sp = this.projectileSprites.get('frost_splinter');
        if (sp) ctx.drawImage(sp, -24, -24);
      } else if (p.weaponId === 'frost_lance') {
        ctx.rotate(p.angle);
        const sp = this.projectileSprites.get(p.evolved ? 'frost_lance_evo' : 'frost_lance');
        if (sp) ctx.drawImage(sp, -24, -24);
      } else if (p.weaponId === 'blizzard_orb') {
        ctx.rotate(time * 9 + p.id);
        const sp = this.projectileSprites.get('blizzard_orb');
        if (sp) ctx.drawImage(sp, -24, -24);
      } else if (
        p.weaponId === 'arrow_volley' ||
        p.weaponId === 'ult_arrow' ||
        p.weaponId === 'counter_arrow' ||
        p.weaponId === 'fusion_frostvenom'
      ) {
        ctx.rotate(p.angle);
        const sp = this.projectileSprites.get(p.evolved ? 'arrow_evo' : 'arrow');
        if (sp) ctx.drawImage(sp, -24, -24);
      } else if (p.weaponId === 'reaper_scythe') {
        ctx.rotate(time * 16 + p.id);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#083344';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, -Math.PI * 0.75, Math.PI * 0.55);
        ctx.arc(-4, 2, p.radius * 0.62, Math.PI * 0.5, -Math.PI * 0.7, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.rotate(time * 6);
        const sp = this.projectileSprites.get(p.evolved ? 'astral_bolt_evo' : 'astral_bolt');
        if (sp) ctx.drawImage(sp, -24, -24);
      }

      ctx.restore();
    }
  }

  private drawLightnings(ctx: CanvasRenderingContext2D, lightnings: LightningBolt[]): void {
    ctx.save();
    for (const l of lightnings) {
      if (l.points.length < 2) continue;
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.width * 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(l.points[0].x, l.points[0].y);
      for (let i = 1; i < l.points.length; i++) {
        ctx.lineTo(l.points[i].x, l.points[i].y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = l.width * 0.85;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]): void {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      if (p.shape === 'ring') {
        const curR = p.size * (1.7 - alpha * 1.0);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 3.2 * alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, curR), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'diamond') {
        const r = p.size * (0.4 + alpha * 0.65);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r * 0.7, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r * 0.7, p.y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, p.size * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, texts: FloatingText[]): void {
    if (texts.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let lastFont = '';
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      const alpha = Math.min(1, (t.life / t.maxLife) * 1.45);
      ctx.globalAlpha = Math.max(0, alpha);
      const font = `${t.bold ? '900' : '700'} ${t.size}px "Microsoft YaHei", sans-serif`;
      if (font !== lastFont) {
        ctx.font = font;
        lastFont = font;
      }
      // Fast shadow-offset fillText instead of slow strokeText!
      ctx.fillStyle = '#09080f';
      ctx.fillText(t.text, t.x + 1.4, t.y + 1.4);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  }

  private drawScreenAtmosphere(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: RenderContextState
  ): void {
    if (state.fxLevel !== 'minimal') {
      ctx.save();
      for (let i = 0; i < this.ambientEmbers.length; i++) {
        const e = this.ambientEmbers[i];
        const ex = (((e.x + state.time * e.vx - state.cameraX * 0.25) % width) + width) % width;
        const ey = (((e.y + state.time * e.vy - state.cameraY * 0.25) % height) + height) % height;
        ctx.fillStyle =
          state.stageId === 'molten_abyss'
            ? '#fb923c'
            : state.stageId === 'frost_sanctum'
            ? '#bae6fd'
            : state.stageId === 'void_rift'
            ? '#c084fc'
            : e.color;
        ctx.globalAlpha = e.alpha * 0.6;
        ctx.beginPath();
        ctx.arc(ex, ey, e.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Cached offscreen vignette — zero per-frame full-screen radial gradient allocation!
    if (
      !this.vignetteCache ||
      this.vignetteCache.width !== width ||
      this.vignetteCache.height !== height ||
      this.vignetteCache.stageId !== state.stageId
    ) {
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.floor(width));
      off.height = Math.max(1, Math.floor(height));
      const octx = off.getContext('2d');
      if (octx) {
        const vig = octx.createRadialGradient(
          width * 0.5,
          height * 0.5,
          Math.min(width, height) * 0.34,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.74
        );
        vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(
          1,
          state.stageId === 'molten_abyss'
            ? 'rgba(20, 4, 2, 0.54)'
            : state.stageId === 'frost_sanctum'
            ? 'rgba(4, 16, 28, 0.52)'
            : state.stageId === 'void_rift'
            ? 'rgba(12, 4, 24, 0.56)'
            : 'rgba(6, 4, 12, 0.52)'
        );
        octx.fillStyle = vig;
        octx.fillRect(0, 0, width, height);
      }
      this.vignetteCache = { width, height, stageId: state.stageId, canvas: off };
    }
    ctx.drawImage(this.vignetteCache.canvas, 0, 0, width, height);

    const hpRatio = state.player.hp / state.player.maxHp;
    if (hpRatio < 0.32) {
      const pulse = (0.32 - hpRatio) * (1.1 + 0.45 * Math.sin(state.time * 9));
      const lowGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.25,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.7
      );
      lowGrad.addColorStop(0, 'rgba(225, 29, 72, 0)');
      lowGrad.addColorStop(1, `rgba(225, 29, 72, ${Math.min(0.55, pulse)})`);
      ctx.fillStyle = lowGrad;
      ctx.fillRect(0, 0, width, height);
    }

    if (state.freezeFlash > 0) {
      ctx.fillStyle = `rgba(103, 232, 249, ${state.freezeFlash * 0.16})`;
      ctx.fillRect(0, 0, width, height);
    }

    if (state.ultFlash > 0 && state.fxLevel !== 'minimal') {
      ctx.fillStyle = state.ultColor;
      ctx.globalAlpha = state.ultFlash * 0.12;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }
}
