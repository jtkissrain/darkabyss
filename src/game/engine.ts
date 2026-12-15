import { SoundEngine } from './audio';
import { getGameConfig, PhaseMultiplierConfig } from './config';
import {
  ALL_ELEMENT_IDS,
  ALL_FUSION_IDS,
  ALL_PASSIVE_IDS,
  ALL_WEAPON_IDS,
  CHARACTERS,
  DIFFICULTIES,
  ELEMENTS,
  ENEMY_BASE_STATS,
  FUSIONS,
  PASSIVES,
  RELICS,
  STAGES,
  WEAPONS,
} from './data';
import { GameRenderer } from './renderer';
import {
  BeamEffect,
  Brazier,
  CharacterId,
  DamageNumberMode,
  DifficultyId,
  ElementType,
  Enemy,
  EnemyType,
  FloatingText,
  FusionId,
  FxLevel,
  GameHUDState,
  LightningBolt,
  Particle,
  PassiveId,
  Pickup,
  PickupType,
  PlayerState,
  Projectile,
  QualityMode,
  ReactionId,
  RelicId,
  RelicShrine,
  SaveData,
  ShakeLevel,
  SlashEffect,
  StageId,
  UpgradeChoice,
  VoidPortal,
  WeaponId,
  ZoneEffect,
} from './types';

export interface RunSummary {
  victory: boolean;
  charId: CharacterId;
  stageId: StageId;
  difficultyId: DifficultyId;
  time: number;
  level: number;
  kills: number;
  goldEarned: number;
  damageByWeapon: Record<string, number>;
}

export interface EngineCallbacks {
  onHUDUpdate: (hud: GameHUDState) => void;
  onLevelUp: (
    choices: UpgradeChoice[],
    level: number,
    rerollsLeft: number,
    banishesLeft: number,
    allMaxed: boolean
  ) => void;
  onChestOpened: (
    title: string,
    desc: string,
    icon: string,
    bonusGold: number,
    color: string,
    isMaxedChest: boolean
  ) => void;
  onUltimateCutIn: (charId: CharacterId, ultName: string, quote: string) => void;
  onRelicUnlocked?: (relicId: RelicId) => void;
  onGameOver: (summary: RunSummary) => void;
}

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public renderer: GameRenderer;
  public sound: SoundEngine;
  private callbacks: EngineCallbacks;
  private saveData: SaveData;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private running = false;
  private paused = false;

  private width = 1280;
  private height = 720;
  private dpr = 1;

  private keys = new Set<string>();
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private autoAim = true;

  private stageId: StageId = 'blood_citadel';
  private difficultyId: DifficultyId = 'normal';
  private time = 0;
  private cameraX = 0;
  private cameraY = 0;
  private shakeMag = 0;
  private freezeFlash = 0;
  private ultFlash = 0;
  private ultColor = '#38bdf8';

  private nextId = 1;
  private player!: PlayerState;
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private slashes: SlashEffect[] = [];
  private zones: ZoneEffect[] = [];
  private lightnings: LightningBolt[] = [];
  private particles: Particle[] = [];
  private texts: FloatingText[] = [];
  private pickups: Pickup[] = [];
  private braziers: Brazier[] = [];
  private relicShrines: RelicShrine[] = [];
  private voidPortals: VoidPortal[] = [];

  private orbitAngle = 0;
  private orbitHitCooldown = new Map<number, number>();
  private beamAngle = 0;
  private trackedBeamAngle = 0;
  private beamTickTimer = 0;
  private ramHitCooldown = new Map<number, number>();
  private sanctumTimer = 0;
  private sanctumPulse = 0;
  private lastRingBurstTime = 0;
  private thornCooldown = 0;
  private bastionPulseTimer = 0;
  private shieldNovaCooldown = 0;
  private siphonTimer = 14;
  private chainDepth = 0;

  private spawnTimer = 0;
  private brazierTimer = 0;
  private eventTimer = 46;
  private hazardTimer = 8;
  private bossSpawnedFlags = { b1: false, b2: false, b3: false, b4: false };
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private hudTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private pendingUpgradeCount = 0;
  private wangPingTauntCooldown = 0;
  private huangShockwaveCooldown = 0;
  private huangUltSlamsLeft = 0;
  private huangUltSlamTimer = 0;
  private jiataoUltMeteorsLeft = 0;
  private jiataoUltMeteorTimer = 0;
  private victoryTimeout: number | null = null;

  // Performance: Spatial hash grid & per-frame cached stats
  private readonly GRID_CELL = 92;
  private enemyGrid = new Map<number, Enemy[]>();
  private usedGridCells: Enemy[][] = [];
  private frameElementCounts: Record<ElementType, number> = {
    arcane: 0,
    poison: 0,
    fire: 0,
    ice: 0,
    lightning: 0,
  };
  private framePhase: { cfg: PhaseMultiplierConfig; label: string } = {
    cfg: { hpMult: 1, damageMult: 1, speedMult: 1, spawnMult: 1, knockbackResist: 0 },
    label: '前期 · 试炼',
  };
  private eliteChestCooldown = 20;

  constructor(
    canvas: HTMLCanvasElement,
    sound: SoundEngine,
    saveData: SaveData,
    callbacks: EngineCallbacks
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not initialize 2D canvas context');
    this.ctx = context;
    this.renderer = new GameRenderer();
    this.sound = sound;
    this.saveData = saveData;
    this.callbacks = callbacks;

    this.handleResize = this.handleResize.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handleBlur = this.handleBlur.bind(this);
    this.handleMouseMove = this.handleMouseMove.bind(this);
    this.loop = this.loop.bind(this);

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    canvas.addEventListener('mousemove', this.handleMouseMove);
    this.handleResize();
  }

  public updateSaveData(save: SaveData): void {
    this.saveData = save;
  }

  public refreshCustomAssets(): void {
    this.renderer.reloadCustomAssets();
  }

  public toggleAutoAim(): boolean {
    this.autoAim = !this.autoAim;
    return this.autoAim;
  }

  public cycleShakeLevel(): ShakeLevel {
    const order: ShakeLevel[] = ['off', 'low', 'normal'];
    const idx = order.indexOf(this.saveData.shakeLevel || 'low');
    const next = order[(idx + 1) % order.length];
    this.saveData.shakeLevel = next;
    return next;
  }

  public cycleFxLevel(): FxLevel {
    const order: FxLevel[] = ['medium', 'minimal', 'high'];
    const idx = order.indexOf(this.saveData.fxLevel || 'medium');
    const next = order[(idx + 1) % order.length];
    this.saveData.fxLevel = next;
    return next;
  }

  public cycleDamageNumbers(): DamageNumberMode {
    const order: DamageNumberMode[] = ['all', 'crits', 'off'];
    const idx = order.indexOf(this.saveData.damageNumbers || 'all');
    const next = order[(idx + 1) % order.length];
    this.saveData.damageNumbers = next;
    return next;
  }

  public cycleQualityMode(): QualityMode {
    const next: QualityMode = this.saveData.qualityMode === 'smooth' ? 'high' : 'smooth';
    this.saveData.qualityMode = next;
    this.handleResize();
    return next;
  }

  private addShake(baseMag: number): void {
    const level = this.saveData.shakeLevel || 'low';
    if (level === 'off') return;
    const mult = level === 'low' ? 0.34 : 0.78;
    this.shakeMag = Math.max(this.shakeMag, baseMag * mult);
  }

  public destroy(): void {
    this.stop();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
  }

  private handleBlur(): void {
    this.keys.clear();
  }

  private handleResize(): void {
    const maxDpr = this.saveData.qualityMode === 'smooth' ? 1 : 1.5;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    this.keys.add(code);
    if (this.running && !this.paused) {
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
        e.preventDefault();
        this.tryCastUltimate();
      } else if (code === 'Tab') {
        e.preventDefault();
        this.toggleAutoAim();
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseMove(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
  }

  public startRun(charId: CharacterId, stageId: StageId, difficultyId: DifficultyId): void {
    this.sound.unlock();
    this.sound.playBGMTrack(stageId);
    this.stageId = stageId;
    this.difficultyId = difficultyId;
    this.renderer.setStage(stageId);
    this.handleResize();

    const cfg = CHARACTERS[charId];
    const stage = STAGES[stageId];
    const diff = DIFFICULTIES[difficultyId];
    const meta = this.saveData.upgrades;
    const stars = this.saveData.charStars[charId] || 0;

    const activeRelics: RelicId[] = [...(this.saveData.equippedRelics || [])];
    const hasBloodFrenzy = activeRelics.includes('blood_frenzy');
    const hasShieldNova = activeRelics.includes('shield_nova');

    let maxHp = Math.round(cfg.stats.maxHp + meta.maxHp * 22);
    if (charId === 'huanghongjia') {
      if (stars >= 1) maxHp += 35;
      if (stars >= 5) maxHp += 50;
    }
    if (hasBloodFrenzy) {
      maxHp = Math.round(maxHp * 1.6);
    }

    let maxShield =
      (charId === 'jiatao' ? 28 + stars * 8 + (stars >= 1 ? 20 : 0) : 0) +
      (meta.startShield || 0) * 12 +
      (hasShieldNova ? 35 : 0);
    if (hasBloodFrenzy) maxShield = 0;

    const weapons = {} as Record<WeaponId, number>;
    const weaponCooldowns = {} as Record<WeaponId, number>;
    ALL_WEAPON_IDS.forEach((w) => {
      weapons[w] = w === cfg.starterWeapon ? (stars >= 5 ? 2 : 1) : 0;
      weaponCooldowns[w] = 0.2;
    });

    const fusions = {} as Record<FusionId, number>;
    const fusionCooldowns = {} as Record<FusionId, number>;
    ALL_FUSION_IDS.forEach((f) => {
      fusions[f] = 0;
      fusionCooldowns[f] = 0.25;
    });

    const passives = {} as Record<PassiveId, number>;
    ALL_PASSIVE_IDS.forEach((p) => {
      passives[p] = 0;
    });

    this.player = {
      charId,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      facingAngle: 0,
      aimAngle: 0,
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      shieldRegenDelay: 0,
      xp: 0,
      xpToNext: 56,
      level: 1,
      gold: 0,
      goldFrac: 0,
      kills: 0,
      invulnTimer: 0,
      hitFlash: 0,
      animTime: 0,
      ultTimer: 0,
      ultActiveTimer: 0,
      ultPulseAccum: 0,
      revivesLeft: meta.revival,
      speedBoostTimer: 0,
      jiataoMarks: 0,
      wangpingSwagger: 0,
      wangpingFrenzyTimer: 0,
      dodgeCooldown: 0,
      huangRage: 0,
      rerollsLeft: meta.reroll,
      banishesLeft: meta.banish,
      bannedIds: new Set<string>(),
      weapons,
      weaponCooldowns,
      fusions,
      fusionCooldowns,
      limitBreaks: {},
      passives,
      activeRelics,
      standStillTimer: 0,
      moveDistAccum: 0,
      shieldWasAboveZero: maxShield > 0,
      damageByWeapon: {},
    };

    this.time = 0;
    this.cameraX = 0;
    this.cameraY = 0;
    this.shakeMag = 0;
    this.freezeFlash = 0;
    this.ultFlash = 0;
    this.enemies = [];
    this.projectiles = [];
    this.slashes = [];
    this.zones = [];
    this.lightnings = [];
    this.particles = [];
    this.texts = [];
    this.pickups = [];
    this.braziers = [];
    this.relicShrines = [];
    this.voidPortals = [];
    this.orbitHitCooldown.clear();
    this.ramHitCooldown.clear();
    this.beamAngle = 0;
    this.trackedBeamAngle = 0;
    this.beamTickTimer = 0;
    this.thornCooldown = 0;
    this.bastionPulseTimer = 0;
    this.shieldNovaCooldown = 0;
    this.siphonTimer = 14;
    this.chainDepth = 0;

    // Spawn the 2 stage-specific Relic Shrines in opposite exploration quadrants!
    const baseAngle = Math.random() * Math.PI * 2;
    const arenaLimit = stage.arenaHalfSize - 240;
    stage.relics.forEach((rid, idx) => {
      const a = baseAngle + idx * Math.PI + (Math.random() - 0.5) * 0.7;
      const dist = Math.min(arenaLimit, 820 + Math.random() * 340);
      const unlocked = (this.saveData.unlockedRelics || []).includes(rid);
      this.relicShrines.push({
        id: this.nextId++,
        relicId: rid,
        x: Math.max(-arenaLimit, Math.min(arenaLimit, Math.cos(a) * dist)),
        y: Math.max(-arenaLimit, Math.min(arenaLimit, Math.sin(a) * dist)),
        collected: false,
        alreadyUnlocked: unlocked,
        pulseOffset: idx * 2.1,
      });
    });
    this.spawnTimer = 0.12;
    this.brazierTimer = 2;
    this.eventTimer = 46;
    this.hazardTimer = 6.5;
    this.bossSpawnedFlags = { b1: false, b2: false, b3: false, b4: false };
    this.pendingUpgradeCount = 0;
    this.wangPingTauntCooldown = 0;
    this.huangShockwaveCooldown = 0;
    this.huangUltSlamsLeft = 0;
    this.jiataoUltMeteorsLeft = 0;
    this.eliteChestCooldown = 20;
    this.enemyGrid.clear();
    this.usedGridCells.length = 0;
    this.refreshElementCounts();
    this.framePhase = this.computeCurrentPhase();
    this.keys.clear();
    if (this.victoryTimeout !== null) {
      clearTimeout(this.victoryTimeout);
      this.victoryTimeout = null;
    }

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6 + 0.3;
      const dist = 330 + Math.random() * 240;
      this.braziers.push({
        id: this.nextId++,
        x: Math.cos(a) * dist,
        y: Math.sin(a) * dist,
        hp: 24,
        hitFlash: 0,
        flickerOffset: Math.random() * 10,
      });
    }

    const initPool = getGameConfig().stageEnemyPools[this.stageId]?.enemies;
    const initType1: EnemyType = initPool && initPool.length > 0 ? initPool[0] : 'hound';
    const initType2: EnemyType = initPool && initPool.length > 1 ? initPool[1] : initType1;
    const initBatch = Math.round(12 * diff.spawnMult);
    for (let i = 0; i < initBatch; i++) {
      this.spawnEnemyAroundPlayer(i % 3 === 0 ? initType2 : initType1, false);
    }

    this.showBanner(`${stage.name} [${diff.name}] · ${cfg.name}（${cfg.affinityName}）出战！`, 3.4);
    this.running = true;
    this.paused = false;
    this.lastTimestamp = performance.now();
    this.emitHUD();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.loop);
  }

  public setPaused(val: boolean): void {
    this.paused = val;
    if (!val && this.running) {
      this.lastTimestamp = performance.now();
    }
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public stop(): void {
    this.running = false;
    this.paused = false;
    this.sound.stopBGM();
    this.keys.clear();
    if (this.victoryTimeout !== null) {
      clearTimeout(this.victoryTimeout);
      this.victoryTimeout = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public resumeAfterChest(): void {
    if (this.pendingUpgradeCount > 0) {
      this.triggerNextLevelUp();
    } else {
      this.setPaused(false);
      this.emitHUD();
    }
  }

  // ==================== SPATIAL HASH GRID (O(1) LOCAL ENEMY QUERIES) ====================
  private gridKey(gx: number, gy: number): number {
    return (gx + 32768) * 65536 + (gy + 32768);
  }

  private rebuildEnemyGrid(): void {
    for (let i = 0; i < this.usedGridCells.length; i++) {
      this.usedGridCells[i].length = 0;
    }
    this.usedGridCells.length = 0;
    if (this.enemyGrid.size > 600) {
      this.enemyGrid.clear();
    }
    const cs = this.GRID_CELL;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e || e.dead) continue;
      const key = this.gridKey(Math.floor(e.x / cs), Math.floor(e.y / cs));
      let cell = this.enemyGrid.get(key);
      if (!cell) {
        cell = [];
        this.enemyGrid.set(key, cell);
      }
      if (cell.length === 0) {
        this.usedGridCells.push(cell);
      }
      cell.push(e);
    }
  }

  private forEachEnemyNear(x: number, y: number, radius: number, cb: (e: Enemy) => boolean | void): void {
    const cs = this.GRID_CELL;
    const pad = radius + 58;
    const minGx = Math.floor((x - pad) / cs);
    const maxGx = Math.floor((x + pad) / cs);
    const minGy = Math.floor((y - pad) / cs);
    const maxGy = Math.floor((y + pad) / cs);
    for (let gx = minGx; gx <= maxGx; gx++) {
      const rowBase = (gx + 32768) * 65536;
      for (let gy = minGy; gy <= maxGy; gy++) {
        const cell = this.enemyGrid.get(rowBase + (gy + 32768));
        if (!cell || cell.length === 0) continue;
        for (let i = 0; i < cell.length; i++) {
          const e = cell[i];
          if (!e || e.dead) continue;
          if (cb(e) === true) return;
        }
      }
    }
  }

  private addGroundZone(zone: ZoneEffect): void {
    let groundCount = 0;
    let oldestIdx = -1;
    let oldestLife = Infinity;
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z.kind === 'magma' || z.kind === 'poison_pool') {
        groundCount++;
        if (z.life < oldestLife) {
          oldestLife = z.life;
          oldestIdx = i;
        }
      }
    }
    if (groundCount >= 16 && oldestIdx !== -1) {
      this.zones[oldestIdx] = zone;
    } else {
      this.zones.push(zone);
    }
  }

  // ==================== 3-PHASE DIFFICULTY CURVE (EARLY / MID / LATE) ====================
  private computeCurrentPhase(): { cfg: PhaseMultiplierConfig; label: string } {
    const dp = getGameConfig().difficultyPhases;
    const t = this.time;
    const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
    const blend = (p1: PhaseMultiplierConfig, p2: PhaseMultiplierConfig, f: number): PhaseMultiplierConfig => ({
      hpMult: lerp(p1.hpMult, p2.hpMult, f),
      damageMult: lerp(p1.damageMult, p2.damageMult, f),
      speedMult: lerp(p1.speedMult, p2.speedMult, f),
      spawnMult: lerp(p1.spawnMult, p2.spawnMult, f),
      knockbackResist: lerp(p1.knockbackResist, p2.knockbackResist, f),
    });

    if (t < dp.earlyEndSec) {
      const f = Math.max(0, Math.min(1, t / Math.max(1, dp.earlyEndSec)));
      return { cfg: blend(dp.early, dp.mid, f * 0.28), label: '前期 · 试炼' };
    }
    if (t < dp.midEndSec) {
      const f = Math.max(0, Math.min(1, (t - dp.earlyEndSec) / Math.max(1, dp.midEndSec - dp.earlyEndSec)));
      return { cfg: blend(dp.mid, dp.late, f * 0.45), label: '中期 · 压境' };
    }
    const f = Math.max(0, Math.min(1, (t - dp.midEndSec) / Math.max(1, 600 - dp.midEndSec)));
    return {
      cfg: {
        hpMult: dp.late.hpMult * (1 + f * 0.85),
        damageMult: dp.late.damageMult * (1 + f * 0.4),
        speedMult: dp.late.speedMult * (1 + f * 0.14),
        spawnMult: dp.late.spawnMult,
        knockbackResist: Math.min(0.92, dp.late.knockbackResist + f * 0.1),
      },
      label: '后期 · 绝境',
    };
  }

  private getCurrentPhase(): { cfg: PhaseMultiplierConfig; label: string } {
    return this.framePhase;
  }

  // ==================== ELEMENT RESONANCE COUNTS & AFFINITY ====================
  private refreshElementCounts(): void {
    const counts = this.frameElementCounts;
    counts.arcane = 0;
    counts.poison = 0;
    counts.fire = 0;
    counts.ice = 0;
    counts.lightning = 0;
    for (let i = 0; i < ALL_WEAPON_IDS.length; i++) {
      const wid = ALL_WEAPON_IDS[i];
      if (this.player.weapons[wid] > 0) {
        counts[WEAPONS[wid].element]++;
      }
    }
    // Tier-3 Fusions contribute BOTH of their fused elements so resonances never drop on fusion!
    for (let i = 0; i < ALL_FUSION_IDS.length; i++) {
      const fid = ALL_FUSION_IDS[i];
      if (this.player.fusions[fid] > 0) {
        const [e1, e2] = FUSIONS[fid].elements;
        counts[e1]++;
        counts[e2]++;
      }
    }
  }

  private hasRelic(id: RelicId): boolean {
    return this.player.activeRelics.includes(id);
  }

  private isPureSingleElement(): ElementType | null {
    const ec = this.frameElementCounts;
    let found: ElementType | null = null;
    for (let i = 0; i < ALL_ELEMENT_IDS.length; i++) {
      const el = ALL_ELEMENT_IDS[i];
      if (ec[el] > 0) {
        if (found !== null) return null;
        found = el;
      }
    }
    return found;
  }

  private getLimitBreakPowerMult(): number {
    return 1 + (this.saveData.upgrades.limitBreakPower || 0) * 0.2;
  }

  private getWeaponDamageScale(id: string): number {
    const combat = getGameConfig().combat;
    const perWeapon = (combat.weaponDamageMults as Record<string, number | undefined>)[id] ?? 1;
    const lbRank = this.player.limitBreaks[id] || 0;
    const lbBonus = lbRank * 0.06 * this.getLimitBreakPowerMult();
    const overclockPenalty = this.hasRelic('elemental_overclock') ? 0.75 : 1;
    return combat.globalWeaponDamageMult * overclockPenalty * perWeapon * (1 + lbBonus);
  }

  private getTotalLimitBreaks(): number {
    let sum = 0;
    for (const k in this.player.limitBreaks) {
      sum += this.player.limitBreaks[k] || 0;
    }
    return sum;
  }

  private getElementCounts(): Record<ElementType, number> {
    return this.frameElementCounts;
  }

  private getStars(): number {
    return this.saveData.charStars[this.player.charId] || 0;
  }

  private getMight(element?: ElementType): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    const meta = this.saveData.upgrades;
    const ec = this.getElementCounts();

    let bonus = 1 + this.player.passives.blood_chalice * 0.14 + meta.might * 0.07;

    if (this.player.charId === 'jiatao' && stars >= 4) bonus += 0.12;
    if (this.player.charId === 'wangping' && stars >= 4) bonus += 0.12;
    if (this.player.charId === 'huanghongjia') {
      if (stars >= 2) bonus += 0.1;
      const missingHpRatio = Math.max(0, 1 - this.player.hp / Math.max(1, this.player.maxHp));
      bonus += missingHpRatio * 0.48 + (this.player.huangRage / 100) * 0.24;
    }

    // Relic: Blood Frenzy (+1.2% damage per 1% missing HP!)
    if (this.hasRelic('blood_frenzy')) {
      const missingHpRatio = Math.max(0, 1 - this.player.hp / Math.max(1, this.player.maxHp));
      bonus += missingHpRatio * 1.2;
    }

    // Relic: Pure Sigil (+75% damage when only equipping 1 element!)
    if (this.hasRelic('pure_sigil') && element && this.isPureSingleElement() === element) {
      bonus += 0.75;
    }

    // Hero Elemental Affinity (+25% damage for affinity element + 10% at 1★!)
    if (element && element === cfg.affinity) {
      bonus += 0.25 + (stars >= 1 ? 0.1 : 0);
    }

    // Same-Element Resonance damage multipliers (Build-First: strongly rewarded!)
    if (element === 'fire') {
      if (ec.fire >= 3) bonus += 0.56;
      else if (ec.fire >= 2) bonus += 0.26;
    } else if (element === 'lightning') {
      if (ec.lightning >= 3) bonus += 0.56;
      else if (ec.lightning >= 2) bonus += 0.26;
    } else if (element === 'poison') {
      if (ec.poison >= 3) bonus += 0.42;
      else if (ec.poison >= 2) bonus += 0.2;
    } else if (element === 'ice') {
      if (ec.ice >= 3) bonus += 0.32;
      else if (ec.ice >= 2) bonus += 0.14;
    } else if (element === 'arcane') {
      if (ec.arcane >= 3) bonus += 0.28;
      else if (ec.arcane >= 2) bonus += 0.12;
    }

    return cfg.stats.might * bonus;
  }

  private getCooldownMult(element?: ElementType): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    const meta = this.saveData.upgrades;
    const ec = this.getElementCounts();

    let reduction =
      this.player.passives.arcane_tome * 0.09 +
      this.player.passives.gale_emblem * 0.05 +
      meta.cooldown * 0.035;
    if (ec.arcane >= 3) reduction += 0.2;
    else if (ec.arcane >= 2) reduction += 0.1;

    if (this.player.charId === 'jiatao') {
      if (stars >= 2) reduction += 0.07;
      if (element === 'arcane') reduction += 0.12;
    }
    if (this.player.charId === 'wangping' && this.player.wangpingFrenzyTimer > 0) reduction += 0.28;
    if (this.player.charId === 'huanghongjia' && this.isHuangBerserk()) reduction += 0.24;
    if (this.hasRelic('spell_surge')) reduction += 0.22;
    if (this.hasRelic('pure_sigil') && element && this.isPureSingleElement() === element) reduction += 0.22;

    return Math.max(0.24, cfg.stats.cooldown * (1 - Math.min(0.76, reduction)));
  }

  private getUltChargeSpeed(): number {
    const meta = this.saveData.upgrades;
    const tome = this.player.passives.arcane_tome * 0.06;
    return 1 + meta.ultHaste * 0.06 + tome;
  }

  private getAreaMult(): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    const meta = this.saveData.upgrades;
    const ec = this.getElementCounts();

    let mult =
      1 +
      this.player.passives.astral_prism * 0.14 +
      this.player.passives.gale_emblem * 0.1 +
      this.getTotalLimitBreaks() * 0.015 * this.getLimitBreakPowerMult() +
      meta.area * 0.06;
    if (this.hasRelic('spell_surge')) mult += 0.22;
    if (this.hasRelic('pure_sigil') && this.isPureSingleElement() !== null) mult += 0.2;
    if (ec.arcane >= 3) mult += 0.28;
    else if (ec.arcane >= 2) mult += 0.14;
    if (this.player.charId === 'jiatao' && stars >= 2) mult += 0.1;
    if (this.player.charId === 'huanghongjia' && stars >= 4) mult += 0.15;
    return cfg.stats.area * mult;
  }

  private getBonusAmount(): number {
    const lv = this.player.passives.astral_prism;
    const prismAmt = lv >= 5 ? 2 : lv >= 3 ? 1 : 0;
    return prismAmt + this.saveData.upgrades.amount;
  }

  private getCritChance(): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    let chance =
      cfg.stats.critChance +
      this.player.passives.eagle_eye * 0.08 +
      this.saveData.upgrades.critChance * 0.03;
    if (this.player.charId === 'wangping') {
      if (stars >= 1) chance += 0.05;
      if (this.player.wangpingFrenzyTimer > 0) chance += 0.25;
    }
    if (this.hasRelic('spell_surge')) chance -= 0.2;
    return Math.max(0.02, Math.min(0.95, chance));
  }

  private getCritMult(): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    let mult =
      cfg.stats.critMult +
      this.player.passives.eagle_eye * 0.22 +
      this.saveData.upgrades.critMult * 0.12;
    if (this.player.charId === 'wangping' && stars >= 2) mult += 0.2;
    return mult;
  }

  private getArmor(): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    return (
      cfg.stats.armor +
      this.player.passives.titan_heart * 1 +
      this.player.passives.mithril_plate * 2 +
      (this.hasRelic('iron_bastion') ? 6 : 0) +
      this.saveData.upgrades.armor +
      (this.player.charId === 'huanghongjia' && stars >= 1 ? 2 : 0)
    );
  }

  private getRegen(): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    return (
      cfg.stats.regen +
      this.player.passives.titan_heart * 0.7 +
      this.saveData.upgrades.regen * 0.5 +
      (this.player.charId === 'huanghongjia' && stars >= 2 ? 0.8 : 0)
    );
  }

  private getMoveSpeed(): number {
    const cfg = CHARACTERS[this.player.charId];
    const stars = this.getStars();
    let speed =
      cfg.stats.speed *
      (1 +
        this.player.passives.wind_boots * 0.1 +
        this.player.passives.gale_emblem * 0.05 +
        this.saveData.upgrades.speed * 0.04 +
        (this.player.charId === 'wangping' && stars >= 2 ? 0.08 : 0));
    if (this.player.speedBoostTimer > 0) speed *= 1.18;
    if (this.player.wangpingFrenzyTimer > 0) speed *= 1.18;
    if (this.player.ultActiveTimer > 0 && this.player.charId === 'wangping') speed *= 1.24;
    if (this.isHuangBerserk()) speed *= 1.12;
    if (this.hasRelic('iron_bastion')) speed *= 0.85;
    if (this.hasRelic('windrunner')) speed *= 1.15;
    return speed;
  }

  private getPickupRadius(): number {
    const cfg = CHARACTERS[this.player.charId];
    return (
      cfg.stats.pickupRadius *
      (1 + this.player.passives.wind_boots * 0.24 + this.saveData.upgrades.magnet * 0.15)
    );
  }

  private getGoldMultiplier(): number {
    const econ = getGameConfig().economy;
    return (
      econ.goldGainMult *
      (1 + this.saveData.upgrades.greed * 0.1) *
      (this.hasRelic('greed_pact') ? 1.55 : 1) *
      STAGES[this.stageId].goldBonus *
      DIFFICULTIES[this.difficultyId].goldMult
    );
  }

  private addRunGold(rawBaseGold: number, showFloat = false): number {
    const exact = rawBaseGold * this.getGoldMultiplier();
    this.player.goldFrac += exact;
    const whole = Math.floor(this.player.goldFrac);
    if (whole > 0) {
      this.player.goldFrac -= whole;
      this.player.gold += whole;
      if (showFloat) {
        this.addFloatingText(this.player.x, this.player.y - 30, `+${whole} 金币`, '#fbbf24', 15, true, true);
      }
    }
    return whole;
  }

  private isHuangBerserk(): boolean {
    if (this.player.charId !== 'huanghongjia') return false;
    const threshold = this.getStars() >= 3 ? 50 : 60;
    return this.player.huangRage >= threshold;
  }

  private showBanner(text: string, duration = 3.0): void {
    this.bannerText = text;
    this.bannerTimer = duration;
  }

  private loop(timestamp: number): void {
    if (!this.running) return;
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    try {
      if (!this.paused) {
        this.update(dt);
      }
      if (this.running) {
        this.renderFrame();
      }
    } catch (err) {
      console.error('[GameEngine] Recovered from frame error:', err);
    }

    if (this.running) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private update(dt: number): void {
    this.time += dt;
    this.player.animTime += dt;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerText = null;
    }
    if (this.shakeMag > 0) this.shakeMag = Math.max(0, this.shakeMag - dt * 32);
    if (this.freezeFlash > 0) this.freezeFlash = Math.max(0, this.freezeFlash - dt * 0.7);
    if (this.ultFlash > 0) this.ultFlash = Math.max(0, this.ultFlash - dt * 1.4);
    if (this.wangPingTauntCooldown > 0) this.wangPingTauntCooldown -= dt;
    if (this.huangShockwaveCooldown > 0) this.huangShockwaveCooldown -= dt;
    if (this.eliteChestCooldown > 0) this.eliteChestCooldown -= dt;
    if (this.thornCooldown > 0) this.thornCooldown -= dt;
    if (this.shieldNovaCooldown > 0) this.shieldNovaCooldown -= dt;

    // Soul Siphon passive: periodic automatic full-map XP, Gold & Chest magnet (NEVER pulls meat!)
    const siphonLv = this.player.passives.soul_siphon;
    if (siphonLv > 0) {
      this.siphonTimer -= dt;
      if (this.siphonTimer <= 0) {
        this.siphonTimer = Math.max(7.5, 17.5 - siphonLv * 2);
        this.spawnRingBurst(this.player.x, this.player.y, '#a78bfa', 130, 8);
        this.addFloatingText(this.player.x, this.player.y - 40, '🧲 灵魂虹吸！', '#c4b5fd', 15, true, true);
        for (let pi = 0; pi < this.pickups.length; pi++) {
          const pk = this.pickups[pi];
          if (pk.type.startsWith('xp_') || pk.type === 'gold' || pk.type === 'chest') pk.magnetized = true;
        }
      }
    }

    this.framePhase = this.computeCurrentPhase();
    this.rebuildEnemyGrid();

    this.updatePlayerMovement(dt);
    this.updateHeroMechanics(dt);
    this.updateRelicMechanics(dt);
    this.updateUltimates(dt);
    this.updateWeapons(dt);
    this.updateFusions(dt);
    this.updateWaveSpawner(dt);
    this.updateStageHazards(dt);
    this.updateEnemies(dt);
    this.rebuildEnemyGrid();
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updatePickups(dt);
    this.cleanupDeadEntities();
    this.updateEffects(dt);

    this.cameraX += (this.player.x - this.cameraX) * Math.min(1, dt * 8.5);
    this.cameraY += (this.player.y - this.cameraY) * Math.min(1, dt * 8.5);

    const stageDur = STAGES[this.stageId].durationSec;
    if (this.time >= stageDur) {
      this.finishRun(true);
      return;
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.06) {
      this.hudTimer = 0;
      this.emitHUD();
    }
  }

  private updatePlayerMovement(dt: number): void {
    let ix = 0;
    let iy = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iy -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iy += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

    const len = Math.hypot(ix, iy);
    let speed = this.getMoveSpeed();
    // Stage 3 Blizzard Zone mild player chill
    if (this.stageId === 'frost_sanctum') {
      for (let zi = 0; zi < this.zones.length; zi++) {
        const z = this.zones[zi];
        if (z.kind === 'blizzard_zone') {
          const dx = this.player.x - z.x;
          const dy = this.player.y - z.y;
          if (dx * dx + dy * dy <= z.radius * z.radius) {
            speed *= 0.82;
            break;
          }
        }
      }
    }
    if (len > 0) {
      ix /= len;
      iy /= len;
      this.player.vx = ix * speed;
      this.player.vy = iy * speed;
      this.player.facingAngle = Math.atan2(iy, ix);
    } else {
      this.player.vx *= Math.max(0, 1 - dt * 14);
      this.player.vy *= Math.max(0, 1 - dt * 14);
    }

    const prevX = this.player.x;
    const prevY = this.player.y;
    const bound = STAGES[this.stageId].arenaHalfSize - 30;
    this.player.x = Math.max(-bound, Math.min(bound, this.player.x + this.player.vx * dt));
    this.player.y = Math.max(-bound, Math.min(bound, this.player.y + this.player.vy * dt));
    this.player.moveDistAccum += Math.hypot(this.player.x - prevX, this.player.y - prevY);

    if (this.autoAim) {
      const nearest = this.findNearestEnemy(this.player.x, this.player.y, 760);
      if (nearest) {
        this.player.aimAngle = Math.atan2(nearest.y - this.player.y, nearest.x - this.player.x);
      } else if (len > 0) {
        this.player.aimAngle = this.player.facingAngle;
      }
    } else {
      const worldMouseX = this.mouseScreenX - this.width * 0.5 + this.cameraX;
      const worldMouseY = this.mouseScreenY - this.height * 0.5 + this.cameraY;
      this.player.aimAngle = Math.atan2(worldMouseY - this.player.y, worldMouseX - this.player.x);
    }

    if (this.player.invulnTimer > 0) this.player.invulnTimer -= dt;
    if (this.player.hitFlash > 0) this.player.hitFlash -= dt;
    if (this.player.speedBoostTimer > 0) this.player.speedBoostTimer -= dt;
    if (this.player.dodgeCooldown > 0) this.player.dodgeCooldown -= dt;
    if (this.player.ultTimer > 0) {
      this.player.ultTimer = Math.max(0, this.player.ultTimer - dt * this.getUltChargeSpeed());
    }

    if (this.player.hp < this.player.maxHp) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.getRegen() * dt);
    }
  }

  private updateHeroMechanics(dt: number): void {
    const stars = this.getStars();

    // Magic Shield regen for Jia Tao, Start Shield altar, Shield Nova relic & Void Barrier passive!
    if (this.player.maxShield > 0) {
      const wasFull = this.player.shield >= this.player.maxShield - 0.5;
      if (this.player.shieldRegenDelay > 0) {
        this.player.shieldRegenDelay -= dt;
      } else if (this.player.shield < this.player.maxShield) {
        const vbLv = this.player.passives.void_barrier;
        const baseRate = this.player.charId === 'jiatao' ? (stars >= 5 ? 9 : 5.5) : 4.2;
        const rate = baseRate + vbLv * 2.6;
        this.player.shield = Math.min(this.player.maxShield, this.player.shield + rate * dt);
        if (!wasFull && this.player.shield >= this.player.maxShield - 0.5 && this.hasRelic('shield_nova')) {
          this.triggerShieldNova('🛡 晶盾满溢核爆！');
        }
      }
      if (this.player.shield > 0) this.player.shieldWasAboveZero = true;
    }

    if (this.player.charId === 'wangping') {
      if (this.player.wangpingFrenzyTimer > 0) {
        this.player.wangpingFrenzyTimer = Math.max(0, this.player.wangpingFrenzyTimer - dt);
        this.player.wangpingSwagger = (this.player.wangpingFrenzyTimer / (stars >= 3 ? 6.5 : 5.0)) * 100;
      } else if (this.player.wangpingSwagger > 0) {
        this.player.wangpingSwagger = Math.max(0, this.player.wangpingSwagger - dt * 3.5);
      }
    }

    if (this.player.charId === 'huanghongjia') {
      this.player.huangRage = Math.max(0, this.player.huangRage - dt * 4.5);

      for (const [id, cd] of this.ramHitCooldown.entries()) {
        if (cd - dt <= 0) this.ramHitCooldown.delete(id);
        else this.ramHitCooldown.set(id, cd - dt);
      }

      if (this.isHuangBerserk() && Math.hypot(this.player.vx, this.player.vy) > 90) {
        const ramR = 46;
        const ramDmg = (stars >= 3 ? 62 : 34) * this.getMight('fire');
        this.forEachEnemyNear(this.player.x, this.player.y, ramR, (e) => {
          if (e.isBoss || this.ramHitCooldown.has(e.id)) return;
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = ramR + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.ramHitCooldown.set(e.id, 0.45);
            this.damageEnemy(e, ramDmg, 'huang_ram', 400, 'fire');
          }
        });
      }
    }
  }

  private triggerShieldNova(label: string): void {
    if (this.shieldNovaCooldown > 0) return;
    this.shieldNovaCooldown = 1.4;
    const r = 265 * this.getAreaMult();
    const dmg = (90 + this.player.level * 14) * this.getMight('arcane');
    this.sound.playExplosion();
    this.slashes.push({
      x: this.player.x,
      y: this.player.y,
      angle: 0,
      arc: Math.PI * 2,
      radius: r,
      life: 0.34,
      maxLife: 0.34,
      color: '#38bdf8',
      glowColor: '#e0f2fe',
      is360: true,
    });
    this.spawnRingBurst(this.player.x, this.player.y, '#38bdf8', r, 14);
    this.addFloatingText(this.player.x, this.player.y - 46, label, '#7dd3fc', 18, true, true);
    this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
      const dx = e.x - this.player.x;
      const dy = e.y - this.player.y;
      const lim = r + e.radius;
      if (dx * dx + dy * dy <= lim * lim) {
        this.damageEnemy(e, dmg, 'relic_shield_nova', 240, 'arcane');
      }
    });
  }

  private updateRelicMechanics(dt: number): void {
    // 1. Check In-Map Relic Shrine Discovery!
    for (let i = 0; i < this.relicShrines.length; i++) {
      const sh = this.relicShrines[i];
      if (sh.collected) continue;
      const dx = this.player.x - sh.x;
      const dy = this.player.y - sh.y;
      if (dx * dx + dy * dy <= 52 * 52) {
        sh.collected = true;
        const rdef = RELICS[sh.relicId];
        this.sound.playChest();
        this.spawnRingBurst(sh.x, sh.y, rdef.color, 180, 18);
        if (!sh.alreadyUnlocked) {
          this.callbacks.onRelicUnlocked?.(sh.relicId);
        }
        if (!this.player.activeRelics.includes(sh.relicId)) {
          this.player.activeRelics.push(sh.relicId);
          // Apply immediate passive stat effects of the newly acquired relic!
          if (sh.relicId === 'shield_nova' && !this.hasRelic('blood_frenzy')) {
            this.player.maxShield += 35;
            this.player.shield = Math.min(this.player.maxShield, this.player.shield + 35);
          } else if (sh.relicId === 'blood_frenzy') {
            this.player.maxShield = 0;
            this.player.shield = 0;
            const addHp = Math.round(this.player.maxHp * 0.6);
            this.player.maxHp += addHp;
            this.player.hp += addHp;
          }
          this.showBanner(
            sh.alreadyUnlocked
              ? `🏛 激活地图遗物：${rdef.icon} ${rdef.name}（本局即刻生效！）`
              : `🏛 发现远古遗物：${rdef.icon} ${rdef.name}！（已永久收录至遗物库！）`,
            4.2
          );
          this.addFloatingText(sh.x, sh.y - 36, `🏛 ${rdef.name}`, rdef.color, 18, true, true);
        } else {
          // Already equipped -> reward with bonus treasure burst!
          this.spawnPickup('chest', sh.x, sh.y, 1);
          for (let k = 0; k < 5; k++) {
            const a = (k * Math.PI * 2) / 5;
            this.spawnPickup('xp_epic', sh.x + Math.cos(a) * 32, sh.y + Math.sin(a) * 32, 24);
          }
          this.showBanner(`🏛 远古遗物共鸣：赐予鎏金秘宝与大量灵石！`, 3.4);
        }
      }
    }

    // 2. Relic: Iron Bastion (stand still >= 0.7s -> periodic thorn bastion pulse!)
    if (this.hasRelic('iron_bastion')) {
      const spd = Math.hypot(this.player.vx, this.player.vy);
      if (spd < 28) {
        this.player.standStillTimer += dt;
        if (this.player.standStillTimer >= 0.7) {
          this.bastionPulseTimer -= dt;
          if (this.bastionPulseTimer <= 0) {
            this.bastionPulseTimer = 0.95;
            const r = 215 * this.getAreaMult();
            const dmg = (65 + this.player.level * 9) * this.getMight('fire');
            this.slashes.push({
              x: this.player.x,
              y: this.player.y,
              angle: 0,
              arc: Math.PI * 2,
              radius: r,
              life: 0.26,
              maxLife: 0.26,
              color: '#f59e0b',
              glowColor: '#fef08a',
              is360: true,
            });
            this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
              const dx = e.x - this.player.x;
              const dy = e.y - this.player.y;
              const lim = r + e.radius;
              if (dx * dx + dy * dy <= lim * lim) {
                this.damageEnemy(e, dmg, 'relic_iron_bastion', 210, 'fire');
              }
            });
          }
        }
      } else {
        this.player.standStillTimer = 0;
        this.bastionPulseTimer = 0.25;
      }
    }

    // 3. Relic: Windrunner (every 260px moved -> fire 6 elemental homing arrows!)
    if (this.hasRelic('windrunner') && this.player.moveDistAccum >= 260) {
      this.player.moveDistAccum -= 260;
      const elems: ElementType[] = ['fire', 'ice', 'lightning', 'poison', 'arcane'];
      const elem = elems[Math.floor(Math.random() * elems.length)];
      const elInfo = ELEMENTS[elem];
      const dmg = (36 + this.player.level * 4.5) * this.getMight(elem);
      this.sound.playArrowVolley();
      for (let i = 0; i < 6; i++) {
        const a = this.player.aimAngle + (i * Math.PI * 2) / 6;
        this.spawnProjectile({
          weaponId: 'arrow_volley',
          x: this.player.x,
          y: this.player.y,
          vx: Math.cos(a) * 720,
          vy: Math.sin(a) * 720,
          radius: 8.5,
          damage: dmg,
          pierce: 2,
          life: 0.85,
          color: elInfo.color,
          glowColor: elInfo.glowColor,
          element: elem,
          homing: true,
          homingStrength: 7,
          angle: a,
        });
      }
    }
  }

  private addJiaTaoMark(): void {
    if (this.player.charId !== 'jiatao') return;
    const needed = this.getStars() >= 3 ? 6 : 8;
    this.player.jiataoMarks++;
    if (this.player.jiataoMarks >= needed) {
      this.player.jiataoMarks = 0;
      const target = this.findNearestEnemy(this.player.x, this.player.y, 620) || {
        x: this.player.x + Math.cos(this.player.aimAngle) * 180,
        y: this.player.y + Math.sin(this.player.aimAngle) * 180,
      };
      const r = (this.getStars() >= 3 ? 170 : 132) * this.getAreaMult();
      const dmg = (66 + this.player.level * 5.2) * this.getMight('arcane');
      this.sound.playArcaneBolt();
      this.spawnRingBurst(target.x, target.y, '#38bdf8', r, 14);
      this.addFloatingText(target.x, target.y - 26, '✦ 星界余震！', '#7dd3fc', 17, true, true);
      this.forEachEnemyNear(target.x, target.y, r, (e) => {
        const dx = e.x - target.x;
        const dy = e.y - target.y;
        const lim = r + e.radius;
        if (dx * dx + dy * dy <= lim * lim) {
          this.damageEnemy(e, dmg, 'jiatao_aftershock', 130, 'arcane');
        }
      });
    }
  }

  public tryCastUltimate(): void {
    if (!this.running || this.paused) return;
    if (this.player.ultTimer > 0) return;

    const cfg = CHARACTERS[this.player.charId];
    this.player.ultTimer = cfg.ultCooldown;
    this.ultFlash = 1.0;
    this.ultColor = cfg.accent;
    this.addShake(8);
    this.sound.playUltimate();

    const quote = cfg.quotes[Math.floor(Math.random() * cfg.quotes.length)];
    this.callbacks.onUltimateCutIn(this.player.charId, cfg.ultName, quote);

    if (this.player.charId === 'jiatao') {
      this.player.ultActiveTimer = 4.0;
      this.player.shield = this.player.maxShield;
      this.zones.push({
        x: this.player.x,
        y: this.player.y,
        radius: 360 * this.getAreaMult(),
        damage: 34 * this.getMight('arcane'),
        tickInterval: 0.34,
        tickTimer: 0,
        life: 5.5,
        maxLife: 5.5,
        color: '#38bdf8',
        kind: 'star_circle',
        weaponId: 'ult_jiatao',
      });
      this.jiataoUltMeteorsLeft = 16;
      this.jiataoUltMeteorTimer = 0.05;
      this.spawnRingBurst(this.player.x, this.player.y, '#38bdf8', 340, 20);
    } else if (this.player.charId === 'wangping') {
      this.player.ultActiveTimer = 4.5;
      this.player.ultPulseAccum = 0;
      this.player.wangpingFrenzyTimer = Math.max(this.player.wangpingFrenzyTimer, 5.0);
      this.spawnRingBurst(this.player.x, this.player.y, '#34d399', 240, 20);
      this.addFloatingText(this.player.x, this.player.y - 46, '终极·万箭齐发！！', '#fde047', 22, true, true);
    } else {
      this.player.ultActiveTimer = 2.6;
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 2.8);
      this.player.huangRage = 100;
      this.huangUltSlamsLeft = 4;
      this.huangUltSlamTimer = 0.02;
      this.addFloatingText(this.player.x, this.player.y - 46, '天崩地裂斩！！', '#fb923c', 22, true, true);
    }
  }

  private updateUltimates(dt: number): void {
    if (this.player.ultActiveTimer > 0) {
      this.player.ultActiveTimer = Math.max(0, this.player.ultActiveTimer - dt);
    }

    if (this.player.charId === 'wangping' && this.player.ultActiveTimer > 0) {
      this.player.ultPulseAccum += dt;
      if (this.player.ultPulseAccum >= 0.15) {
        this.player.ultPulseAccum -= 0.15;
        this.sound.playArrowVolley();
        const dmgBase = (28 + this.player.level * 2.8) * this.getMight('poison');
        const fanCount = 13;
        const spread = 1.0;
        for (let i = 0; i < fanCount; i++) {
          const offset = -spread / 2 + (spread * i) / (fanCount - 1);
          const angle = this.player.aimAngle + offset;
          this.spawnProjectile({
            weaponId: 'ult_arrow',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * 800,
            vy: Math.sin(angle) * 800,
            radius: 10,
            damage: dmgBase,
            pierce: 4,
            life: 1.0,
            color: '#a3e635',
            glowColor: '#34d399',
            element: 'poison',
            angle,
            evolved: true,
          });
        }
        const novaCount = 8;
        const baseA = this.time * 4.5;
        for (let i = 0; i < novaCount; i++) {
          const angle = baseA + (i * Math.PI * 2) / novaCount;
          this.spawnProjectile({
            weaponId: 'ult_arrow',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * 680,
            vy: Math.sin(angle) * 680,
            radius: 9,
            damage: dmgBase * 0.85,
            pierce: 3,
            life: 0.85,
            color: '#34d399',
            glowColor: '#a3e635',
            element: 'poison',
            angle,
          });
        }
      }
    }

    if (this.jiataoUltMeteorsLeft > 0) {
      this.jiataoUltMeteorTimer -= dt;
      if (this.jiataoUltMeteorTimer <= 0) {
        this.jiataoUltMeteorsLeft--;
        this.jiataoUltMeteorTimer = 0.15;
        const target = this.pickRandomVisibleEnemy();
        const tx = target ? target.x + (Math.random() - 0.5) * 40 : this.player.x + (Math.random() - 0.5) * 460;
        const ty = target ? target.y + (Math.random() - 0.5) * 40 : this.player.y + (Math.random() - 0.5) * 320;
        this.detonateStarMeteor(tx, ty, (105 + this.player.level * 10) * this.getMight('arcane'), 135 * this.getAreaMult());
      }
    }

    if (this.huangUltSlamsLeft > 0) {
      this.huangUltSlamTimer -= dt;
      if (this.huangUltSlamTimer <= 0) {
        this.huangUltSlamsLeft--;
        this.huangUltSlamTimer = 0.48;
        this.sound.playExplosion();
        this.addShake(6);
        const r = 340 * this.getAreaMult();
        this.slashes.push({
          x: this.player.x,
          y: this.player.y,
          angle: 0,
          arc: Math.PI * 2,
          radius: r,
          life: 0.34,
          maxLife: 0.34,
          color: '#f97316',
          glowColor: '#fef08a',
          is360: true,
        });
        this.spawnRingBurst(this.player.x, this.player.y, '#f97316', r, 18);
        let hits = 0;
        const dmg = (130 + this.player.level * 12) * this.getMight('fire');
        this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = r + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            hits++;
            this.damageEnemy(e, dmg, 'ult_huang', 360, 'fire');
          }
        });
        if (hits > 0) {
          const heal = Math.min(34, hits * 2.4);
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
          this.addFloatingText(this.player.x, this.player.y - 34, `+${Math.round(heal)} HP`, '#4ade80', 16, true, true);
        }
      }
    }
  }

  private detonateStarMeteor(x: number, y: number, dmg: number, radius: number): void {
    this.sound.playExplosion();
    this.lightnings.push({
      points: [
        { x: x + 70, y: y - 420 },
        { x: x + 28, y: y - 200 },
        { x, y },
      ],
      life: 0.22,
      maxLife: 0.22,
      color: '#38bdf8',
      width: 4.5,
    });
    this.spawnRingBurst(x, y, '#818cf8', radius, 12);
    this.forEachEnemyNear(x, y, radius, (e) => {
      const dx = e.x - x;
      const dy = e.y - y;
      const lim = radius + e.radius;
      if (dx * dx + dy * dy <= lim * lim) {
        this.damageEnemy(e, dmg, 'ult_jiatao', 140, 'arcane');
      }
    });
  }

  private getActiveBeams(): BeamEffect[] {
    const out: BeamEffect[] = [];
    const area = this.getAreaMult();

    // Tier-3 Fusion: 终焉星穹矩阵 (2 auto-tracking + 2 rotating wide prism beams!)
    if (this.player.fusions.fusion_omnimatrix > 0) {
      const length = 430 * area;
      const width = 18;
      out.push(
        {
          angle: this.trackedBeamAngle,
          length,
          width,
          color: '#38bdf8',
          glowColor: '#c084fc',
          evolved: true,
        },
        {
          angle: this.trackedBeamAngle + Math.PI,
          length,
          width: 15,
          color: '#818cf8',
          glowColor: '#e879f9',
          evolved: true,
        },
        {
          angle: this.beamAngle,
          length: length * 0.92,
          width: 14,
          color: '#60a5fa',
          glowColor: '#38bdf8',
          evolved: true,
        },
        {
          angle: this.beamAngle + Math.PI,
          length: length * 0.92,
          width: 14,
          color: '#60a5fa',
          glowColor: '#38bdf8',
          evolved: true,
        }
      );
      return out;
    }

    const lv = this.player.weapons.arcane_beam;
    if (lv <= 0) return out;
    const evolved = lv >= 6;
    const count = evolved ? 4 : lv >= 5 ? 3 : lv >= 3 ? 2 : 1;
    const length = (evolved ? 400 : [245, 290, 310, 340, 368][lv - 1]) * area;
    const width = evolved ? 18 : 12 + lv * 1.1;

    // Beam #0 smoothly auto-tracks the nearest enemy! Remaining beams orbit around player.
    out.push({
      angle: this.trackedBeamAngle,
      length,
      width: width * 1.12,
      color: evolved ? '#38bdf8' : '#7dd3fc',
      glowColor: evolved ? '#c084fc' : '#818cf8',
      evolved,
    });
    const rotCount = count - 1;
    for (let i = 0; i < rotCount; i++) {
      out.push({
        angle: this.beamAngle + (i * Math.PI * 2) / rotCount,
        length,
        width,
        color: evolved ? '#38bdf8' : '#60a5fa',
        glowColor: evolved ? '#c084fc' : '#818cf8',
        evolved,
      });
    }
    return out;
  }

  private refractElementFromBeam(
    source: Enemy,
    beamDmg: number,
    maxTargets: number,
    refractRange: number,
    sourceKey: string
  ): void {
    // Only refract when the struck enemy currently carries an elemental status!
    const hasFire = source.burnTimer > 0;
    const hasIce = source.freezeTimer > 0;
    const hasPoison = source.poisonStacks > 0;
    const hasShock = source.shockTimer > 0;
    if (!hasFire && !hasIce && !hasPoison && !hasShock) return;

    const color = hasFire ? '#fb923c' : hasIce ? '#67e8f9' : hasPoison ? '#a3e635' : '#e879f9';
    let count = 0;
    this.forEachEnemyNear(source.x, source.y, refractRange, (other) => {
      if (count >= maxTargets) return true;
      if (other.id === source.id) return;
      const dx = other.x - source.x;
      const dy = other.y - source.y;
      if (dx * dx + dy * dy <= refractRange * refractRange) {
        count++;
        if (this.lightnings.length < 22) {
          this.spawnLightning(source.x, source.y, other.x, other.y, color, 2.0);
        }
        // Spread the elemental affliction onto the refracted target!
        if (hasFire) {
          other.burnTimer = Math.max(other.burnTimer, 3.0);
          other.burnDps = Math.max(other.burnDps, source.burnDps || 12 * this.getMight('fire'));
        }
        if (hasIce) {
          other.freezeTimer = Math.max(other.freezeTimer, other.isBoss ? 0.35 : 0.95);
        }
        if (hasPoison) {
          this.applyPoison(other, 1, source.poisonDps || 10 * this.getMight('poison'));
        }
        if (hasShock) {
          other.shockTimer = Math.max(other.shockTimer, 3.0);
        }
        this.damageEnemyRaw(other, beamDmg * 0.48, sourceKey, color);
      }
    });
  }

  private updateWeapons(dt: number): void {
    const area = this.getAreaMult();
    const bonusAmt = this.getBonusAmount();

    // 1. Astral Bolt (✦ Arcane)
    const astralLv = this.player.weapons.astral_bolt;
    if (astralLv > 0) {
      this.player.weaponCooldowns.astral_bolt -= dt;
      if (this.player.weaponCooldowns.astral_bolt <= 0) {
        const evolved = astralLv >= 6;
        const baseCd = evolved ? 0.58 : [1.15, 1.08, 0.96, 0.9, 0.82][astralLv - 1];
        this.player.weaponCooldowns.astral_bolt = baseCd * this.getCooldownMult('arcane');
        this.addJiaTaoMark();

        const count = (evolved ? 6 : [2, 3, 4, 4, 5][astralLv - 1]) + bonusAmt;
        const dmg = (evolved ? 60 : [24, 31, 37, 47, 56][astralLv - 1]) * this.getMight('arcane');
        const expR = (evolved ? 105 : [48, 58, 64, 76, 86][astralLv - 1]) * area;
        const pierce = evolved ? 2 : astralLv >= 3 ? 1 : 0;

        this.sound.playArcaneBolt();
        const targets = this.findClosestEnemies(this.player.x, this.player.y, count, 680);
        for (let i = 0; i < count; i++) {
          const t = targets[i % Math.max(1, targets.length)];
          const angle = t
            ? Math.atan2(t.y - this.player.y, t.x - this.player.x) + (Math.random() - 0.5) * 0.25
            : this.player.aimAngle + (i - (count - 1) / 2) * 0.35;
          this.spawnProjectile({
            weaponId: 'astral_bolt',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * (evolved ? 540 : 450),
            vy: Math.sin(angle) * (evolved ? 540 : 450),
            radius: evolved ? 11 : 8.5,
            damage: dmg,
            pierce,
            life: 2.0,
            color: evolved ? '#c084fc' : '#38bdf8',
            glowColor: evolved ? '#38bdf8' : '#818cf8',
            element: 'arcane',
            homing: true,
            homingStrength: evolved ? 7.5 : 5.2,
            explodeRadius: expR,
            evolved,
            angle,
          });
        }
      }
    }

    // 2. Crimson Sanctum / 星界圣域 (✦ Arcane: Strong Knockback + Reaction Vulnerability Aura!)
    const sanctumLv = this.player.weapons.crimson_sanctum;
    if (sanctumLv > 0) {
      const evolved = sanctumLv >= 6;
      const interval = (evolved ? 0.3 : [0.58, 0.54, 0.45, 0.42, 0.37][sanctumLv - 1]) * this.getCooldownMult('arcane');
      this.sanctumTimer -= dt;
      if (this.sanctumPulse > 0) this.sanctumPulse = Math.max(0, this.sanctumPulse - dt * 3.5);
      if (this.sanctumTimer <= 0) {
        this.sanctumTimer = interval;
        this.sanctumPulse = 1;
        const r = this.getSanctumRadius();
        const dmg = (evolved ? 34 : [12, 16, 20, 24, 29][sanctumLv - 1]) * this.getMight('arcane');
        const kb = evolved ? 310 : [145, 175, 205, 235, 265][sanctumLv - 1];
        let hitCount = 0;
        this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = r + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            hitCount++;
            // Mark enemy with Sanctum Reaction Vulnerability Aura (+18%..+48% reaction dmg!)
            e.sanctumVulnTimer = 1.4;
            if (e.burnTimer > 0) e.burnTimer = Math.min(6, e.burnTimer + 0.35);
            if (e.poisonTimer > 0) e.poisonTimer = Math.min(6, e.poisonTimer + 0.35);
            if (e.shockTimer > 0) e.shockTimer = Math.min(6, e.shockTimer + 0.35);
            this.damageEnemy(e, dmg, 'crimson_sanctum', kb, 'arcane');
          }
        });
        if (evolved && hitCount > 0) {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.min(4, hitCount * 0.25));
        }
      }
    }

    // 3. Arcane Prism Beam / 奥术棱镜射线 (✦ Arcane: Auto-Tracking + Elemental Refraction Contagion!)
    const beamLv = this.player.weapons.arcane_beam;
    const hasOmniFusion = this.player.fusions.fusion_omnimatrix > 0;
    if (beamLv > 0 || hasOmniFusion) {
      const evolved = hasOmniFusion || beamLv >= 6;
      const rotSpd = evolved ? 1.65 : beamLv >= 4 ? 1.3 : 1.0;
      this.beamAngle += rotSpd * dt;

      // Smoothly steer the primary tracking beam toward the closest enemy!
      const lockTarget = this.findNearestEnemy(this.player.x, this.player.y, 480);
      if (lockTarget) {
        const desired = Math.atan2(lockTarget.y - this.player.y, lockTarget.x - this.player.x);
        let diff = desired - this.trackedBeamAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.trackedBeamAngle += diff * Math.min(1, dt * 7.5);
      } else {
        this.trackedBeamAngle += rotSpd * dt;
      }

      this.beamTickTimer -= dt;
      if (this.beamTickTimer <= 0) {
        const baseTick = hasOmniFusion ? 0.19 : evolved ? 0.22 : beamLv >= 4 ? 0.26 : 0.3;
        this.beamTickTimer = baseTick * this.getCooldownMult('arcane');
        const beams = this.getActiveBeams();
        const sourceKey = hasOmniFusion ? 'fusion_omnimatrix' : 'arcane_beam';
        const baseDmg = hasOmniFusion ? 56 : evolved ? 44 : [16, 21, 25, 32, 38][beamLv - 1];
        const dmg = baseDmg * this.getMight('arcane');
        const refractCount = hasOmniFusion ? 4 : beamLv >= 4 || evolved ? 3 : 2;
        const refractRange = (hasOmniFusion ? 235 : 175 + beamLv * 10) * area;
        const hitThisTick = new Set<number>();

        for (const b of beams) {
          const cos = Math.cos(b.angle);
          const sin = Math.sin(b.angle);
          this.forEachEnemyNear(this.player.x, this.player.y, b.length, (e) => {
            if (hitThisTick.has(e.id)) return;
            const dx = e.x - this.player.x;
            const dy = e.y - this.player.y;
            const proj = dx * cos + dy * sin;
            if (proj < 0 || proj > b.length) return;
            const perp = Math.abs(-dx * sin + dy * cos);
            if (perp <= b.width * 0.72 + e.radius) {
              hitThisTick.add(e.id);
              this.refractElementFromBeam(e, dmg, refractCount, refractRange, sourceKey);
              this.damageEnemy(e, dmg, sourceKey, 35, 'arcane');
            }
          });
        }
      }
    }

    // 4. Arrow Volley / 万箭齐发 (☠ Poison)
    const arrowLv = this.player.weapons.arrow_volley;
    if (arrowLv > 0) {
      this.player.weaponCooldowns.arrow_volley -= dt;
      if (this.player.weaponCooldowns.arrow_volley <= 0) {
        const evolved = arrowLv >= 6;
        const baseCd = evolved ? 0.56 : [1.05, 0.98, 0.88, 0.82, 0.74][arrowLv - 1];
        this.player.weaponCooldowns.arrow_volley = baseCd * this.getCooldownMult('poison');
        this.addJiaTaoMark();

        const count = (evolved ? 17 : [5, 7, 9, 12, 15][arrowLv - 1]) + bonusAmt * 2;
        const dmg = (evolved ? 40 : [17, 21, 25, 29, 34][arrowLv - 1]) * this.getMight('poison');
        const pierce = evolved ? 5 : [1, 2, 2, 3, 4][arrowLv - 1];
        const spread = evolved ? 1.35 : Math.min(1.15, 0.52 + arrowLv * 0.11);

        this.sound.playArrowVolley();
        for (let i = 0; i < count; i++) {
          const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
          const angle = this.player.aimAngle + frac * spread;
          this.spawnProjectile({
            weaponId: 'arrow_volley',
            x: this.player.x + Math.cos(angle) * 16,
            y: this.player.y + Math.sin(angle) * 16,
            vx: Math.cos(angle) * (evolved ? 800 : 690),
            vy: Math.sin(angle) * (evolved ? 800 : 690),
            radius: evolved ? 9.5 : 8,
            damage: dmg,
            pierce,
            life: 1.0,
            color: evolved ? '#bef264' : '#34d399',
            glowColor: '#a3e635',
            element: 'poison',
            evolved,
            splitOnHit: evolved,
            angle,
          });
        }

        if (arrowLv >= 4) {
          const rearCount = evolved ? 9 : 5;
          for (let i = 0; i < rearCount; i++) {
            const frac = i / (rearCount - 1) - 0.5;
            const angle = this.player.aimAngle + Math.PI + frac * 0.75;
            this.spawnProjectile({
              weaponId: 'arrow_volley',
              x: this.player.x,
              y: this.player.y,
              vx: Math.cos(angle) * 650,
              vy: Math.sin(angle) * 650,
              radius: 8,
              damage: dmg * 0.82,
              pierce: Math.max(1, pierce - 1),
              life: 0.82,
              color: '#34d399',
              glowColor: '#a3e635',
              element: 'poison',
              evolved,
              angle,
            });
          }
        }
      }
    }

    // 5. Plague Flask / 蚀骨毒瓶 (☠ Poison)
    const plagueLv = this.player.weapons.plague_flask;
    if (plagueLv > 0) {
      this.player.weaponCooldowns.plague_flask -= dt;
      if (this.player.weaponCooldowns.plague_flask <= 0) {
        const evolved = plagueLv >= 6;
        const baseCd = evolved ? 1.65 : [2.75, 2.55, 2.38, 2.2, 2.0][plagueLv - 1];
        this.player.weaponCooldowns.plague_flask = baseCd * this.getCooldownMult('poison');
        this.addJiaTaoMark();

        const count = (evolved ? 5 : [1, 2, 2, 3, 4][plagueLv - 1]) + bonusAmt;
        const rad = (evolved ? 120 : [72, 86, 92, 100, 110][plagueLv - 1]) * area;
        const tickDmg = (evolved ? 28 : [11, 14, 18, 22, 26][plagueLv - 1]) * this.getMight('poison');

        this.sound.playClick();
        for (let i = 0; i < count; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x + (Math.random() - 0.5) * 65 : this.player.x + (Math.random() - 0.5) * 340;
          const ty = target ? target.y + (Math.random() - 0.5) * 65 : this.player.y + (Math.random() - 0.5) * 260;
          this.spawnRingBurst(tx, ty, '#a3e635', rad * 0.65, 6);
          this.addGroundZone({
            x: tx,
            y: ty,
            radius: rad,
            damage: tickDmg,
            tickInterval: 0.44,
            tickTimer: 0.05,
            life: evolved ? 6.0 : 4.0 + plagueLv * 0.35,
            maxLife: evolved ? 6.0 : 4.0 + plagueLv * 0.35,
            color: '#84cc16',
            kind: 'poison_pool',
            weaponId: 'plague_flask',
          });
        }
      }
    }

    // 6. Reaper Scythe / 噬魂毒镰 (☠ Poison)
    const scytheLv = this.player.weapons.reaper_scythe;
    if (scytheLv > 0) {
      this.player.weaponCooldowns.reaper_scythe -= dt;
      if (this.player.weaponCooldowns.reaper_scythe <= 0) {
        const evolved = scytheLv >= 6;
        const baseCd = evolved ? 1.18 : [2.05, 1.9, 1.72, 1.6, 1.48][scytheLv - 1];
        this.player.weaponCooldowns.reaper_scythe = baseCd * this.getCooldownMult('poison');
        this.addJiaTaoMark();

        const count = (evolved ? 5 : [1, 2, 2, 3, 4][scytheLv - 1]) + bonusAmt;
        const dmg = (evolved ? 76 : [32, 40, 46, 54, 65][scytheLv - 1]) * this.getMight('poison');
        const rad = (evolved ? 28 : [18, 20, 23, 24, 26][scytheLv - 1]) * area;

        this.sound.playAxeCleave();
        for (let i = 0; i < count; i++) {
          const angle = this.player.aimAngle + (i - (count - 1) / 2) * 0.42;
          this.spawnProjectile({
            weaponId: 'reaper_scythe',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * 520,
            vy: Math.sin(angle) * 520,
            radius: rad,
            damage: dmg,
            pierce: 999,
            life: 2.25,
            color: evolved ? '#bef264' : '#2dd4bf',
            glowColor: '#a3e635',
            element: 'poison',
            boomerang: true,
            evolved,
            angle,
          });
        }
      }
    }

    // 7. Earthshaker Cleave / 裂地重斩 (🔥 Fire, ZERO screen shake!)
    const cleaveLv = this.player.weapons.earth_cleave;
    if (cleaveLv > 0) {
      this.player.weaponCooldowns.earth_cleave -= dt;
      if (this.player.weaponCooldowns.earth_cleave <= 0) {
        const evolved = cleaveLv >= 6;
        const baseCd = evolved ? 0.9 : [1.32, 1.25, 1.2, 1.12, 1.02][cleaveLv - 1];
        this.player.weaponCooldowns.earth_cleave = baseCd * this.getCooldownMult('fire');
        this.addJiaTaoMark();

        const radius = (evolved ? 220 : [132, 156, 166, 180, 196][cleaveLv - 1]) * area;
        const dmg = (evolved ? 98 : [36, 48, 56, 72, 86][cleaveLv - 1]) * this.getMight('fire');
        const arc = evolved ? Math.PI * 2 : Math.PI * (cleaveLv >= 5 ? 1.28 : 0.98);

        this.sound.playAxeCleave();
        const performSlash = (angle: number, full360: boolean) => {
          this.slashes.push({
            x: this.player.x,
            y: this.player.y,
            angle,
            arc: full360 ? Math.PI * 2 : arc,
            radius,
            life: 0.24,
            maxLife: 0.24,
            color: evolved ? '#ef4444' : '#f97316',
            glowColor: '#fde047',
            is360: full360,
          });
          let hitAny = 0;
          this.forEachEnemyNear(this.player.x, this.player.y, radius, (e) => {
            const dx = e.x - this.player.x;
            const dy = e.y - this.player.y;
            const lim = radius + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              if (full360 || this.angleDiff(Math.atan2(dy, dx), angle) <= arc * 0.55) {
                hitAny++;
                this.damageEnemy(e, dmg, 'earth_cleave', evolved ? 300 : 200, 'fire');
              }
            }
          });
          for (const b of this.braziers) {
            if (b.dead) continue;
            if (Math.hypot(b.x - this.player.x, b.y - this.player.y) <= radius + 16) {
              this.damageBrazier(b, dmg);
            }
          }
          if (hitAny > 0) {
            if (this.player.charId === 'huanghongjia') {
              this.player.huangRage = Math.min(100, this.player.huangRage + Math.min(18, hitAny * 3.2));
              if (this.isHuangBerserk()) {
                const leech = Math.min(5, hitAny * (this.getStars() >= 4 ? 0.65 : 0.38));
                this.player.hp = Math.min(this.player.maxHp, this.player.hp + leech);
              }
            }
            if (evolved) {
              this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.min(5, hitAny * 0.45));
            }
          }
        };

        if (evolved) {
          performSlash(this.player.aimAngle, true);
          this.spawnRingBurst(this.player.x, this.player.y, '#f97316', radius, 10);
        } else {
          performSlash(this.player.aimAngle, false);
          if (cleaveLv >= 3) performSlash(this.player.aimAngle + Math.PI, false);
        }
      }
    }

    // 8. Hellfire Orbitals / 冥火环刃 (🔥 Fire)
    const orbitLv = this.player.weapons.hellfire_orbit;
    if (orbitLv > 0) {
      const evolved = orbitLv >= 6;
      const rotSpeed = evolved ? 4.4 : 2.3 + orbitLv * 0.34;
      this.orbitAngle += rotSpeed * dt;

      for (const [id, cd] of this.orbitHitCooldown.entries()) {
        if (cd - dt <= 0) this.orbitHitCooldown.delete(id);
        else this.orbitHitCooldown.set(id, cd - dt);
      }

      const blades = this.getOrbitBladePositions();
      const dmg = (evolved ? 48 : [19, 24, 30, 36, 44][orbitLv - 1]) * this.getMight('fire');
      for (const b of blades) {
        this.forEachEnemyNear(b.x, b.y, b.radius, (e) => {
          if (this.orbitHitCooldown.has(e.id)) return;
          const dx = e.x - b.x;
          const dy = e.y - b.y;
          const lim = b.radius + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.orbitHitCooldown.set(e.id, evolved ? 0.24 : 0.35);
            this.damageEnemy(e, dmg, 'hellfire_orbit', 120, 'fire');
          }
        });
        for (const br of this.braziers) {
          if (br.dead) continue;
          if (Math.hypot(br.x - b.x, br.y - b.y) <= b.radius + 16) {
            this.damageBrazier(br, dmg);
          }
        }
      }
    }

    // 9. Inferno Meteor / 炼狱陨石 (🔥 Fire)
    const meteorLv = this.player.weapons.inferno_meteor;
    if (meteorLv > 0) {
      this.player.weaponCooldowns.inferno_meteor -= dt;
      if (this.player.weaponCooldowns.inferno_meteor <= 0) {
        const evolved = meteorLv >= 6;
        const baseCd = evolved ? 1.9 : [3.1, 2.88, 2.68, 2.45, 2.2][meteorLv - 1];
        this.player.weaponCooldowns.inferno_meteor = baseCd * this.getCooldownMult('fire');
        this.addJiaTaoMark();

        const count = (evolved ? 5 : [1, 2, 2, 3, 4][meteorLv - 1]) + bonusAmt;
        const dmg = (evolved ? 88 : [44, 52, 60, 72, 80][meteorLv - 1]) * this.getMight('fire');
        const rad = (evolved ? 118 : [74, 88, 94, 100, 110][meteorLv - 1]) * area;

        for (let i = 0; i < count; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x + (Math.random() - 0.5) * 60 : this.player.x + (Math.random() - 0.5) * 380;
          const ty = target ? target.y + (Math.random() - 0.5) * 60 : this.player.y + (Math.random() - 0.5) * 280;
          this.sound.playExplosion();
          this.spawnRingBurst(tx, ty, '#fb923c', rad, 10);
          this.forEachEnemyNear(tx, ty, rad, (e) => {
            const dx = e.x - tx;
            const dy = e.y - ty;
            const lim = rad + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.damageEnemy(e, dmg, 'inferno_meteor', 100, 'fire');
            }
          });
          this.addGroundZone({
            x: tx,
            y: ty,
            radius: rad * 0.9,
            damage: (evolved ? 28 : 13 + meteorLv * 3.2) * this.getMight('fire'),
            tickInterval: 0.42,
            tickTimer: 0.15,
            life: evolved ? 5.0 : 3.2 + meteorLv * 0.35,
            maxLife: evolved ? 5.0 : 3.2 + meteorLv * 0.35,
            color: '#f97316',
            kind: 'magma',
            weaponId: 'inferno_meteor',
          });
        }
      }
    }

    // 10. Frost Lance / 极寒冰枪 (❄ Ice)
    const frostLv = this.player.weapons.frost_lance;
    if (frostLv > 0) {
      this.player.weaponCooldowns.frost_lance -= dt;
      if (this.player.weaponCooldowns.frost_lance <= 0) {
        const evolved = frostLv >= 6;
        const baseCd = evolved ? 0.8 : [1.45, 1.38, 1.22, 1.15, 1.05][frostLv - 1];
        this.player.weaponCooldowns.frost_lance = baseCd * this.getCooldownMult('ice');
        this.addJiaTaoMark();

        const count = (evolved ? 7 : [2, 3, 3, 4, 5][frostLv - 1]) + bonusAmt;
        const dmg = (evolved ? 54 : [24, 30, 35, 44, 50][frostLv - 1]) * this.getMight('ice');
        const pierce = evolved ? 6 : [2, 3, 3, 4, 5][frostLv - 1];
        const expR = evolved ? 80 * area : frostLv >= 3 ? 46 * area : 0;

        this.sound.playArcaneBolt();
        const targets = this.findClosestEnemies(this.player.x, this.player.y, count, 700);
        for (let i = 0; i < count; i++) {
          const t = targets[i % Math.max(1, targets.length)];
          const angle = t
            ? Math.atan2(t.y - this.player.y, t.x - this.player.x) + (Math.random() - 0.5) * 0.16
            : this.player.aimAngle + (i - (count - 1) / 2) * 0.28;
          this.spawnProjectile({
            weaponId: 'frost_lance',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * (evolved ? 780 : 660),
            vy: Math.sin(angle) * (evolved ? 780 : 660),
            radius: evolved ? 11 : 9,
            damage: dmg,
            pierce,
            life: 1.2,
            color: evolved ? '#e0f2fe' : '#67e8f9',
            glowColor: '#0284c7',
            element: 'ice',
            explodeRadius: expR,
            evolved,
            angle,
          });
        }
      }
    }

    // 11. NEW! Frost Nova / 凛冬霜环 (❄ Ice)
    const novaLv = this.player.weapons.frost_nova;
    if (novaLv > 0) {
      this.player.weaponCooldowns.frost_nova -= dt;
      if (this.player.weaponCooldowns.frost_nova <= 0) {
        const evolved = novaLv >= 6;
        const baseCd = evolved ? 1.85 : [3.4, 3.2, 2.75, 2.55, 2.3][novaLv - 1];
        this.player.weaponCooldowns.frost_nova = baseCd * this.getCooldownMult('ice');
        this.addJiaTaoMark();

        const r = (evolved ? 260 : [135, 165, 180, 210, 235][novaLv - 1]) * area;
        const dmg = (evolved ? 72 : [26, 34, 44, 54, 64][novaLv - 1]) * this.getMight('ice');

        this.sound.playArcaneBolt();
        this.slashes.push({
          x: this.player.x,
          y: this.player.y,
          angle: 0,
          arc: Math.PI * 2,
          radius: r,
          life: 0.34,
          maxLife: 0.34,
          color: '#38bdf8',
          glowColor: '#e0f2fe',
          is360: true,
        });
        this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = r + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.damageEnemy(e, dmg, 'frost_nova', novaLv >= 4 ? 190 : 90, 'ice');
          }
        });
      }
    }

    // 12. NEW! Blizzard Orb / 寒霜游魂球 (❄ Ice - Bouncing ricochet orb!)
    const orbLv = this.player.weapons.blizzard_orb;
    if (orbLv > 0) {
      this.player.weaponCooldowns.blizzard_orb -= dt;
      if (this.player.weaponCooldowns.blizzard_orb <= 0) {
        const evolved = orbLv >= 6;
        const baseCd = evolved ? 1.35 : [2.4, 2.25, 2.05, 1.9, 1.7][orbLv - 1];
        this.player.weaponCooldowns.blizzard_orb = baseCd * this.getCooldownMult('ice');
        this.addJiaTaoMark();

        const count = (evolved ? 5 : [1, 2, 2, 3, 4][orbLv - 1]) + bonusAmt;
        const dmg = (evolved ? 58 : [26, 32, 40, 46, 54][orbLv - 1]) * this.getMight('ice');
        const bounces = evolved ? 10 : [4, 6, 6, 8, 9][orbLv - 1];

        this.sound.playArcaneBolt();
        const targets = this.findClosestEnemies(this.player.x, this.player.y, count, 620);
        for (let i = 0; i < count; i++) {
          const t = targets[i % Math.max(1, targets.length)];
          const angle = t
            ? Math.atan2(t.y - this.player.y, t.x - this.player.x)
            : this.player.aimAngle + i * 0.6;
          this.spawnProjectile({
            weaponId: 'blizzard_orb',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * (evolved ? 520 : 420),
            vy: Math.sin(angle) * (evolved ? 520 : 420),
            radius: evolved ? 14 : 11,
            damage: dmg,
            pierce: bounces,
            bouncesLeft: bounces,
            explodeRadius: evolved ? 68 * area : orbLv >= 3 ? 40 * area : 0,
            life: 3.4,
            color: '#7dd3fc',
            glowColor: '#0284c7',
            element: 'ice',
            evolved,
            angle,
          });
        }
      }
    }

    // 13. Thunder Judgement / 天雷引 (⚡ Lightning)
    const thunderLv = this.player.weapons.thunder_judgement;
    if (thunderLv > 0) {
      this.player.weaponCooldowns.thunder_judgement -= dt;
      if (this.player.weaponCooldowns.thunder_judgement <= 0) {
        const evolved = thunderLv >= 6;
        const baseCd = evolved ? 1.15 : [2.15, 2.0, 1.8, 1.65, 1.48][thunderLv - 1];
        this.player.weaponCooldowns.thunder_judgement = baseCd * this.getCooldownMult('lightning');
        this.addJiaTaoMark();

        const strikes = (evolved ? 8 : [2, 3, 4, 5, 7][thunderLv - 1]) + bonusAmt;
        const strikeR = (evolved ? 100 : [64, 76, 80, 86, 92][thunderLv - 1]) * area;
        const dmg = (evolved ? 92 : [40, 48, 56, 74, 84][thunderLv - 1]) * this.getMight('lightning');

        const visible = this.enemies.filter(
          (e) =>
            !e.dead &&
            Math.abs(e.x - this.player.x) < this.width * 0.48 &&
            Math.abs(e.y - this.player.y) < this.height * 0.48
        );
        if (visible.length > 0) {
          this.sound.playThunder();
          for (let s = 0; s < strikes; s++) {
            const target = visible[Math.floor(Math.random() * visible.length)];
            const tx = target.x;
            const ty = target.y;
            this.spawnLightning(tx, ty - 380, tx, ty, evolved ? '#fde047' : '#c084fc', evolved ? 3.8 : 2.8);
            this.spawnRingBurst(tx, ty, evolved ? '#fde047' : '#c084fc', strikeR, 7);

            this.forEachEnemyNear(tx, ty, strikeR, (e) => {
              const dx = e.x - tx;
              const dy = e.y - ty;
              const lim = strikeR + e.radius;
              if (dx * dx + dy * dy <= lim * lim) {
                this.damageEnemy(e, dmg, 'thunder_judgement', 55, 'lightning');
                if (thunderLv >= 3 && !e.isBoss && !e.dead) {
                  e.freezeTimer = Math.max(e.freezeTimer, 0.28);
                }
              }
            });
          }
        }
      }
    }

    // 14. Gale Tornado / 风雷龙卷 (⚡ Lightning)
    const galeLv = this.player.weapons.gale_tornado;
    if (galeLv > 0) {
      this.player.weaponCooldowns.gale_tornado -= dt;
      if (this.player.weaponCooldowns.gale_tornado <= 0) {
        const evolved = galeLv >= 6;
        const baseCd = evolved ? 2.5 : [4.2, 3.9, 3.6, 3.3, 3.0][galeLv - 1];
        this.player.weaponCooldowns.gale_tornado = baseCd * this.getCooldownMult('lightning');
        this.addJiaTaoMark();

        const count = (evolved ? 5 : [1, 2, 2, 3, 4][galeLv - 1]) + bonusAmt;
        const dmg = (evolved ? 38 : [16, 20, 26, 30, 35][galeLv - 1]) * this.getMight('lightning');
        const rad = (evolved ? 72 : [44, 52, 56, 62, 66][galeLv - 1]) * area;

        this.sound.playArrowVolley();
        for (let i = 0; i < count; i++) {
          const angle = this.player.aimAngle + (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.4;
          this.spawnProjectile({
            weaponId: 'gale_tornado',
            x: this.player.x + Math.cos(angle) * 40,
            y: this.player.y + Math.sin(angle) * 40,
            vx: Math.cos(angle) * 165,
            vy: Math.sin(angle) * 165,
            radius: rad,
            damage: dmg,
            pierce: 9999,
            life: evolved ? 6.5 : 4.5 + galeLv * 0.35,
            color: '#c084fc',
            glowColor: '#67e8f9',
            element: 'lightning',
            isTornado: true,
            tornadoTick: 0,
            evolved,
            angle,
          });
        }
      }
    }

    // 15. NEW! Chain Arc / 紫霄链电 (⚡ Lightning)
    const arcLv = this.player.weapons.chain_arc;
    if (arcLv > 0) {
      this.player.weaponCooldowns.chain_arc -= dt;
      if (this.player.weaponCooldowns.chain_arc <= 0) {
        const evolved = arcLv >= 6;
        const baseCd = evolved ? 0.72 : [1.45, 1.38, 1.2, 1.12, 0.98][arcLv - 1];
        this.player.weaponCooldowns.chain_arc = baseCd * this.getCooldownMult('lightning');
        this.addJiaTaoMark();

        const chains = (evolved ? 4 : arcLv >= 5 ? 3 : arcLv >= 3 ? 2 : 1) + Math.floor(bonusAmt * 0.5);
        const jumps = evolved ? 10 : [4, 6, 6, 8, 8][arcLv - 1];
        const dmg = (evolved ? 52 : [22, 28, 32, 42, 48][arcLv - 1]) * this.getMight('lightning');

        const starters = this.findClosestEnemies(this.player.x, this.player.y, chains, 520);
        if (starters.length > 0) {
          this.sound.playThunder();
          for (const first of starters) {
            let prevX = this.player.x;
            let prevY = this.player.y;
            let cur: Enemy | null = first;
            const visited = new Set<number>();
            for (let step = 0; step < jumps && cur; step++) {
              visited.add(cur.id);
              this.spawnLightning(prevX, prevY, cur.x, cur.y, evolved ? '#fde047' : '#e879f9', evolved ? 3 : 2.3);
              this.damageEnemy(cur, dmg * Math.pow(0.92, step), 'chain_arc', 25, 'lightning');
              prevX = cur.x;
              prevY = cur.y;
              cur = this.findNearestEnemy(prevX, prevY, 230, visited);
            }
          }
        }
      }
    }

    // 16. NEW! Void Well / 虚空引力井 (✦ Arcane: Black-hole gravity pull!)
    const wellLv = this.player.weapons.void_well;
    if (wellLv > 0) {
      this.player.weaponCooldowns.void_well -= dt;
      if (this.player.weaponCooldowns.void_well <= 0) {
        const evolved = wellLv >= 6;
        const baseCd = evolved ? 2.4 : [4.2, 3.9, 3.4, 3.1, 2.8][wellLv - 1];
        this.player.weaponCooldowns.void_well = baseCd * this.getCooldownMult('arcane');
        this.addJiaTaoMark();
        const count = (evolved ? 3 : wellLv >= 3 ? 2 : 1) + Math.floor(bonusAmt * 0.5);
        const rad = (evolved ? 168 : [105, 128, 134, 146, 156][wellLv - 1]) * area;
        const dmg = (evolved ? 36 : [14, 18, 22, 26, 31][wellLv - 1]) * this.getMight('arcane');
        this.sound.playArcaneBolt();
        for (let i = 0; i < count; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x : this.player.x + (Math.random() - 0.5) * 380;
          const ty = target ? target.y : this.player.y + (Math.random() - 0.5) * 280;
          this.addGroundZone({
            x: tx,
            y: ty,
            radius: rad,
            damage: dmg,
            tickInterval: 0.36,
            tickTimer: 0.05,
            life: evolved ? 5.2 : 3.4 + wellLv * 0.3,
            maxLife: evolved ? 5.2 : 3.4 + wellLv * 0.3,
            color: '#818cf8',
            kind: 'void_well',
            weaponId: 'void_well',
            pullStrength: evolved ? 225 : 145 + wellLv * 14,
          });
        }
      }
    }

    // 17. NEW! Plague Swarm / 瘟疫蚀骨蛊 (☠ Poison: Homing splitting parasites!)
    const swarmLv = this.player.weapons.plague_swarm;
    if (swarmLv > 0) {
      this.player.weaponCooldowns.plague_swarm -= dt;
      if (this.player.weaponCooldowns.plague_swarm <= 0) {
        const evolved = swarmLv >= 6;
        const baseCd = evolved ? 0.72 : [1.35, 1.25, 1.1, 1.0, 0.88][swarmLv - 1];
        this.player.weaponCooldowns.plague_swarm = baseCd * this.getCooldownMult('poison');
        this.addJiaTaoMark();
        const count = (evolved ? 6 : [2, 3, 3, 4, 5][swarmLv - 1]) + bonusAmt;
        const dmg = (evolved ? 48 : [20, 26, 31, 37, 43][swarmLv - 1]) * this.getMight('poison');
        this.sound.playClick();
        for (let i = 0; i < count; i++) {
          const a = this.player.aimAngle + (i - (count - 1) / 2) * 0.45;
          this.spawnProjectile({
            weaponId: 'plague_swarm',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(a) * (evolved ? 540 : 450),
            vy: Math.sin(a) * (evolved ? 540 : 450),
            radius: evolved ? 10 : 8,
            damage: dmg,
            pierce: evolved ? 3 : swarmLv >= 3 ? 2 : 1,
            life: 2.3,
            color: '#84cc16',
            glowColor: '#22c55e',
            element: 'poison',
            homing: true,
            homingStrength: 9.5,
            isSwarm: true,
            evolved,
            angle: a,
          });
        }
      }
    }

    // 18. NEW! Dragon Breath / 炎龙吐息 (🔥 Fire: Wide piercing flame wave!)
    const breathLv = this.player.weapons.dragon_breath;
    if (breathLv > 0) {
      this.player.weaponCooldowns.dragon_breath -= dt;
      if (this.player.weaponCooldowns.dragon_breath <= 0) {
        const evolved = breathLv >= 6;
        const baseCd = evolved ? 0.88 : [1.65, 1.55, 1.4, 1.18, 1.05][breathLv - 1];
        this.player.weaponCooldowns.dragon_breath = baseCd * this.getCooldownMult('fire');
        this.addJiaTaoMark();
        const count = (evolved ? 4 : breathLv >= 5 ? 3 : breathLv >= 3 ? 2 : 1) + Math.floor(bonusAmt * 0.5);
        const dmg = (evolved ? 68 : [28, 36, 44, 52, 60][breathLv - 1]) * this.getMight('fire');
        const rad = (evolved ? 38 : [24, 30, 32, 34, 36][breathLv - 1]) * area;
        this.sound.playAxeCleave();
        for (let i = 0; i < count; i++) {
          const offset = count === 1 ? 0 : (i / (count - 1) - 0.5) * 0.55;
          const a = this.player.aimAngle + offset;
          this.spawnProjectile({
            weaponId: 'dragon_breath',
            x: this.player.x + Math.cos(a) * 26,
            y: this.player.y + Math.sin(a) * 26,
            vx: Math.cos(a) * 440,
            vy: Math.sin(a) * 440,
            radius: rad,
            damage: dmg,
            pierce: 99,
            life: evolved ? 1.15 : 0.85 + breathLv * 0.05,
            color: '#ef4444',
            glowColor: '#fb923c',
            element: 'fire',
            isFlameWave: true,
            evolved,
            angle: a,
          });
        }
      }
    }

    // 19. NEW! Glacial Shard / 极地冰陨 (❄ Ice: Dropping ice pillar + 6 frost splinters!)
    const shardLv = this.player.weapons.glacial_shard;
    if (shardLv > 0) {
      this.player.weaponCooldowns.glacial_shard -= dt;
      if (this.player.weaponCooldowns.glacial_shard <= 0) {
        const evolved = shardLv >= 6;
        const baseCd = evolved ? 1.35 : [2.5, 2.3, 1.95, 1.75, 1.55][shardLv - 1];
        this.player.weaponCooldowns.glacial_shard = baseCd * this.getCooldownMult('ice');
        this.addJiaTaoMark();
        const drops = (evolved ? 5 : [1, 2, 2, 3, 4][shardLv - 1]) + bonusAmt;
        const dmg = (evolved ? 74 : [34, 44, 52, 60, 68][shardLv - 1]) * this.getMight('ice');
        const rad = (evolved ? 105 : [68, 76, 82, 92, 98][shardLv - 1]) * area;
        const splinters = evolved ? 8 : shardLv >= 3 ? 6 : 4;
        this.sound.playExplosion();
        for (let i = 0; i < drops; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x : this.player.x + (Math.random() - 0.5) * 380;
          const ty = target ? target.y : this.player.y + (Math.random() - 0.5) * 280;
          this.spawnRingBurst(tx, ty, '#67e8f9', rad, 8);
          this.forEachEnemyNear(tx, ty, rad, (e) => {
            const dx = e.x - tx;
            const dy = e.y - ty;
            const lim = rad + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.damageEnemy(e, dmg, 'glacial_shard', 90, 'ice');
            }
          });
          for (let s = 0; s < splinters; s++) {
            const sa = (s * Math.PI * 2) / splinters + i * 0.3;
            this.spawnProjectile({
              weaponId: 'glacial_shard',
              x: tx,
              y: ty,
              vx: Math.cos(sa) * 560,
              vy: Math.sin(sa) * 560,
              radius: 7.5,
              damage: dmg * 0.52,
              pierce: 2,
              life: 0.55,
              color: '#e0f2fe',
              glowColor: '#38bdf8',
              element: 'ice',
              isFrostSplinter: true,
              evolved,
              angle: sa,
            });
          }
        }
      }
    }

    // 20. NEW! Tesla Orb / 磁暴电球 (⚡ Lightning: Slow advancing orb continuously zapping foes!)
    const teslaLv = this.player.weapons.tesla_orb;
    if (teslaLv > 0) {
      this.player.weaponCooldowns.tesla_orb -= dt;
      if (this.player.weaponCooldowns.tesla_orb <= 0) {
        const evolved = teslaLv >= 6;
        const baseCd = evolved ? 2.2 : [3.8, 3.5, 3.2, 2.85, 2.55][teslaLv - 1];
        this.player.weaponCooldowns.tesla_orb = baseCd * this.getCooldownMult('lightning');
        this.addJiaTaoMark();
        const count = (evolved ? 4 : teslaLv >= 5 ? 3 : teslaLv >= 3 ? 2 : 1) + Math.floor(bonusAmt * 0.5);
        const dmg = (evolved ? 48 : [18, 24, 29, 36, 42][teslaLv - 1]) * this.getMight('lightning');
        const rad = (evolved ? 26 : 18 + teslaLv) * area;
        this.sound.playThunder();
        for (let i = 0; i < count; i++) {
          const a = this.player.aimAngle + (i - (count - 1) / 2) * 0.65;
          this.spawnProjectile({
            weaponId: 'tesla_orb',
            x: this.player.x + Math.cos(a) * 28,
            y: this.player.y + Math.sin(a) * 28,
            vx: Math.cos(a) * 145,
            vy: Math.sin(a) * 145,
            radius: rad,
            damage: dmg,
            pierce: 9999,
            life: evolved ? 5.2 : 3.4 + teslaLv * 0.3,
            color: '#c084fc',
            glowColor: '#fde047',
            element: 'lightning',
            isTeslaOrb: true,
            teslaTick: 0.05,
            evolved,
            angle: a,
          });
        }
      }
    }
  }

  // ==================== 5 CURATED TIER-3 DUAL-ELEMENT FUSIONS ====================
  private updateFusions(dt: number): void {
    const area = this.getAreaMult();
    const bonusAmt = this.getBonusAmount();

    // 1. 🌋 冰火纪元·灾厄天幕 (Fire + Ice: Frost Nova + Inferno Meteors -> massive Melt!)
    if (this.player.fusions.fusion_cataclysm > 0) {
      this.player.fusionCooldowns.fusion_cataclysm -= dt;
      if (this.player.fusionCooldowns.fusion_cataclysm <= 0) {
        this.player.fusionCooldowns.fusion_cataclysm = 1.45 * this.getCooldownMult('fire');
        this.addJiaTaoMark();
        const novaR = 275 * area;
        const iceDmg = 78 * this.getMight('ice');
        this.slashes.push({
          x: this.player.x,
          y: this.player.y,
          angle: 0,
          arc: Math.PI * 2,
          radius: novaR,
          life: 0.36,
          maxLife: 0.36,
          color: '#38bdf8',
          glowColor: '#fb923c',
          is360: true,
        });
        this.forEachEnemyNear(this.player.x, this.player.y, novaR, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = novaR + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.damageEnemy(e, iceDmg, 'fusion_cataclysm', 170, 'ice');
          }
        });

        const meteors = 4 + bonusAmt;
        const fireDmg = 105 * this.getMight('fire');
        const rad = 128 * area;
        for (let i = 0; i < meteors; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x + (Math.random() - 0.5) * 45 : this.player.x + (Math.random() - 0.5) * 380;
          const ty = target ? target.y + (Math.random() - 0.5) * 45 : this.player.y + (Math.random() - 0.5) * 280;
          this.sound.playExplosion();
          this.spawnRingBurst(tx, ty, '#fb923c', rad, 8);
          this.forEachEnemyNear(tx, ty, rad, (e) => {
            const dx = e.x - tx;
            const dy = e.y - ty;
            const lim = rad + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.damageEnemy(e, fireDmg, 'fusion_cataclysm', 100, 'fire');
            }
          });
          this.addGroundZone({
            x: tx,
            y: ty,
            radius: rad * 0.9,
            damage: 34 * this.getMight('fire'),
            tickInterval: 0.4,
            tickTimer: 0.12,
            life: 4.8,
            maxLife: 4.8,
            color: '#f97316',
            kind: 'magma',
            weaponId: 'fusion_cataclysm',
          });
        }
      }
    }

    // 2. ☣ 雷瘟天罚 (Lightning + Poison: Plague Pools + Sky Lightning -> Venom Conduct!)
    if (this.player.fusions.fusion_plague_storm > 0) {
      this.player.fusionCooldowns.fusion_plague_storm -= dt;
      if (this.player.fusionCooldowns.fusion_plague_storm <= 0) {
        this.player.fusionCooldowns.fusion_plague_storm = 1.05 * this.getCooldownMult('lightning');
        this.addJiaTaoMark();
        const strikes = 6 + bonusAmt;
        const strikeR = 112 * area;
        const lDmg = 96 * this.getMight('lightning');
        const pDmg = 34 * this.getMight('poison');
        this.sound.playThunder();
        for (let i = 0; i < strikes; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x : this.player.x + (Math.random() - 0.5) * 440;
          const ty = target ? target.y : this.player.y + (Math.random() - 0.5) * 320;
          this.spawnLightning(tx, ty - 380, tx, ty, '#a3e635', 3.6);
          this.spawnRingBurst(tx, ty, '#c084fc', strikeR, 6);
          this.forEachEnemyNear(tx, ty, strikeR, (e) => {
            const dx = e.x - tx;
            const dy = e.y - ty;
            const lim = strikeR + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.applyPoison(e, 2, 14 * this.getMight('poison'));
              this.damageEnemy(e, lDmg, 'fusion_plague_storm', 40, 'lightning');
            }
          });
          if (i < 3) {
            this.addGroundZone({
              x: tx,
              y: ty,
              radius: strikeR * 1.08,
              damage: pDmg,
              tickInterval: 0.42,
              tickTimer: 0.08,
              life: 5.5,
              maxLife: 5.5,
              color: '#84cc16',
              kind: 'poison_pool',
              weaponId: 'fusion_plague_storm',
            });
          }
        }
      }
    }

    // 3. 💥 炎雷碎星斩 (BUFFED & FIXED! 360° Cleave + 4+bonusAmt Giant Dual Fire+Lightning Tornadoes!)
    if (this.player.fusions.fusion_starbreaker > 0) {
      this.player.fusionCooldowns.fusion_starbreaker -= dt;
      if (this.player.fusionCooldowns.fusion_starbreaker <= 0) {
        this.player.fusionCooldowns.fusion_starbreaker = 0.85 * this.getCooldownMult('fire');
        this.addJiaTaoMark();
        const r = 265 * area;
        const dmg = 135 * this.getMight('fire');
        this.sound.playAxeCleave();
        this.slashes.push({
          x: this.player.x,
          y: this.player.y,
          angle: 0,
          arc: Math.PI * 2,
          radius: r,
          life: 0.28,
          maxLife: 0.28,
          color: '#f43f5e',
          glowColor: '#fde047',
          is360: true,
        });
        let hits = 0;
        this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = r + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            hits++;
            e.shockTimer = Math.max(e.shockTimer, 3.6);
            this.damageEnemy(e, dmg, 'fusion_starbreaker', 290, 'fire');
          }
        });
        if (hits > 0) {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.min(7, hits * 0.5));
        }
        // Launch giant Dual-Element Fire+Lightning Tornadoes scaling with bonusAmt!
        let activeTornadoes = 0;
        for (let pi = 0; pi < this.projectiles.length; pi++) {
          if (this.projectiles[pi].isTornado) activeTornadoes++;
        }
        const maxTornadoes = 10 + bonusAmt * 2;
        const spawnCount = Math.min(4 + bonusAmt, Math.max(1, maxTornadoes - activeTornadoes));
        const baseA = this.player.aimAngle;
        for (let t = 0; t < spawnCount; t++) {
          const a = baseA + (t * Math.PI * 2) / Math.max(1, spawnCount) + (Math.random() - 0.5) * 0.25;
          this.spawnProjectile({
            weaponId: 'fusion_starbreaker',
            x: this.player.x + Math.cos(a) * 44,
            y: this.player.y + Math.sin(a) * 44,
            vx: Math.cos(a) * 215,
            vy: Math.sin(a) * 215,
            radius: 84 * area,
            damage: 58 * this.getMight('lightning'),
            pierce: 9999,
            life: 6.2,
            color: '#f43f5e',
            glowColor: '#fde047',
            element: 'lightning',
            isTornado: true,
            isDualFireLightning: true,
            tornadoTick: 0,
            evolved: true,
            angle: a,
          });
        }
      }
    }

    // 4. 🧊 绝寒毒箭岚 (Ice + Poison: Alternating Piercing Frost Lances + Poison Volley -> Frostbite Blight!)
    if (this.player.fusions.fusion_frostvenom > 0) {
      this.player.fusionCooldowns.fusion_frostvenom -= dt;
      if (this.player.fusionCooldowns.fusion_frostvenom <= 0) {
        this.player.fusionCooldowns.fusion_frostvenom = 0.55 * this.getCooldownMult('poison');
        this.addJiaTaoMark();
        const count = 14 + bonusAmt * 2;
        const spread = 1.35;
        const pDmg = 48 * this.getMight('poison');
        const iDmg = 56 * this.getMight('ice');
        this.sound.playArrowVolley();
        for (let i = 0; i < count; i++) {
          const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
          const angle = this.player.aimAngle + frac * spread;
          const isIce = i % 2 === 0;
          this.spawnProjectile({
            weaponId: isIce ? 'frost_lance' : 'fusion_frostvenom',
            x: this.player.x + Math.cos(angle) * 16,
            y: this.player.y + Math.sin(angle) * 16,
            vx: Math.cos(angle) * 820,
            vy: Math.sin(angle) * 820,
            radius: isIce ? 11 : 9.5,
            damage: isIce ? iDmg : pDmg,
            pierce: 6,
            life: 1.05,
            color: isIce ? '#67e8f9' : '#a3e635',
            glowColor: isIce ? '#0284c7' : '#34d399',
            element: isIce ? 'ice' : 'poison',
            explodeRadius: isIce ? 62 * area : 0,
            evolved: true,
            angle,
          });
        }
      }
    }

    // 5. 🌌 终焉星穹矩阵 (Arcane + Arcane: Homing Star Barrage paired with Omni-Refracting Prism Beams!)
    if (this.player.fusions.fusion_omnimatrix > 0) {
      this.player.fusionCooldowns.fusion_omnimatrix -= dt;
      if (this.player.fusionCooldowns.fusion_omnimatrix <= 0) {
        this.player.fusionCooldowns.fusion_omnimatrix = 0.54 * this.getCooldownMult('arcane');
        this.addJiaTaoMark();
        const count = 7 + bonusAmt;
        const dmg = 68 * this.getMight('arcane');
        const expR = 115 * area;
        this.sound.playArcaneBolt();
        const targets = this.findClosestEnemies(this.player.x, this.player.y, count, 680);
        for (let i = 0; i < count; i++) {
          const t = targets[i % Math.max(1, targets.length)];
          const angle = t
            ? Math.atan2(t.y - this.player.y, t.x - this.player.x) + (Math.random() - 0.5) * 0.25
            : this.player.aimAngle + (i - (count - 1) / 2) * 0.35;
          this.spawnProjectile({
            weaponId: 'fusion_omnimatrix',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(angle) * 580,
            vy: Math.sin(angle) * 580,
            radius: 12,
            damage: dmg,
            pierce: 3,
            life: 1.9,
            color: '#c084fc',
            glowColor: '#38bdf8',
            element: 'arcane',
            homing: true,
            homingStrength: 8.5,
            explodeRadius: expR,
            evolved: true,
            angle,
          });
        }
      }
    }

    // 6. ❂ 霜火轮回盘 (Fire + Ice: 8 Dual Orbital Blades + Ricocheting Frostfire Orbs -> Melt!)
    if (this.player.fusions.fusion_frostfire_disc > 0) {
      this.orbitAngle += 5.0 * dt;
      for (const [id, cd] of this.orbitHitCooldown.entries()) {
        if (cd - dt <= 0) this.orbitHitCooldown.delete(id);
        else this.orbitHitCooldown.set(id, cd - dt);
      }
      const blades = this.getOrbitBladePositions();
      const bDmg = 62 * this.getMight('fire');
      for (let bi = 0; bi < blades.length; bi++) {
        const b = blades[bi];
        const elem: ElementType = bi % 2 === 0 ? 'fire' : 'ice';
        this.forEachEnemyNear(b.x, b.y, b.radius, (e) => {
          if (this.orbitHitCooldown.has(e.id)) return;
          const dx = e.x - b.x;
          const dy = e.y - b.y;
          const lim = b.radius + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.orbitHitCooldown.set(e.id, 0.2);
            this.damageEnemy(e, bDmg, 'fusion_frostfire_disc', 140, elem);
          }
        });
      }
      this.player.fusionCooldowns.fusion_frostfire_disc -= dt;
      if (this.player.fusionCooldowns.fusion_frostfire_disc <= 0) {
        this.player.fusionCooldowns.fusion_frostfire_disc = 1.05 * this.getCooldownMult('ice');
        const count = 4 + bonusAmt;
        const orbDmg = 72 * this.getMight('ice');
        const targets = this.findClosestEnemies(this.player.x, this.player.y, count, 620);
        for (let i = 0; i < count; i++) {
          const t = targets[i % Math.max(1, targets.length)];
          const a = t ? Math.atan2(t.y - this.player.y, t.x - this.player.x) : this.player.aimAngle + i * 0.7;
          this.spawnProjectile({
            weaponId: 'blizzard_orb',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(a) * 560,
            vy: Math.sin(a) * 560,
            radius: 15,
            damage: orbDmg,
            pierce: 10,
            bouncesLeft: 10,
            explodeRadius: 78 * area,
            life: 3.4,
            color: i % 2 === 0 ? '#67e8f9' : '#fb923c',
            glowColor: '#f43f5e',
            element: i % 2 === 0 ? 'ice' : 'fire',
            evolved: true,
            angle: a,
          });
        }
      }
    }

    // 7. ⚡ 虚空雷域 (Lightning + Arcane: Giant Knockback Reaction Sanctum + 10-jump Chain Arcs!)
    if (this.player.fusions.fusion_void_tempest > 0) {
      this.player.fusionCooldowns.fusion_void_tempest -= dt;
      if (this.sanctumPulse > 0) this.sanctumPulse = Math.max(0, this.sanctumPulse - dt * 3.5);
      if (this.player.fusionCooldowns.fusion_void_tempest <= 0) {
        this.player.fusionCooldowns.fusion_void_tempest = 0.42 * this.getCooldownMult('lightning');
        this.sanctumPulse = 1;
        this.addJiaTaoMark();
        const r = this.getSanctumRadius();
        const sDmg = 52 * this.getMight('arcane');
        let hitCount = 0;
        this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = r + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            hitCount++;
            e.sanctumVulnTimer = 1.8;
            this.damageEnemy(e, sDmg, 'fusion_void_tempest', 280, 'arcane');
          }
        });
        if (hitCount > 0) {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.min(5, hitCount * 0.3));
        }
        const starters = this.findClosestEnemies(this.player.x, this.player.y, 4 + Math.floor(bonusAmt * 0.5), 560);
        const lDmg = 66 * this.getMight('lightning');
        if (starters.length > 0) this.sound.playThunder();
        for (const first of starters) {
          let prevX = this.player.x;
          let prevY = this.player.y;
          let cur: Enemy | null = first;
          const visited = new Set<number>();
          for (let step = 0; step < 9 && cur; step++) {
            visited.add(cur.id);
            this.spawnLightning(prevX, prevY, cur.x, cur.y, '#c084fc', 3.0);
            this.damageEnemy(cur, lDmg * Math.pow(0.93, step), 'fusion_void_tempest', 30, 'lightning');
            prevX = cur.x;
            prevY = cur.y;
            cur = this.findNearestEnemy(prevX, prevY, 240, visited);
          }
        }
      }
    }

    // 8. 🐉 冥炎毒刃风暴 (Fire + Poison: Sweeping Flame Waves + Boomerang Poison Scythes -> Toxic Combustion!)
    if (this.player.fusions.fusion_plague_flame > 0) {
      this.player.fusionCooldowns.fusion_plague_flame -= dt;
      if (this.player.fusionCooldowns.fusion_plague_flame <= 0) {
        this.player.fusionCooldowns.fusion_plague_flame = 0.88 * this.getCooldownMult('fire');
        this.addJiaTaoMark();
        const waveCount = 3 + Math.floor(bonusAmt * 0.5);
        const wDmg = 82 * this.getMight('fire');
        const sDmg = 88 * this.getMight('poison');
        this.sound.playAxeCleave();
        for (let i = 0; i < waveCount; i++) {
          const offset = waveCount === 1 ? 0 : (i / (waveCount - 1) - 0.5) * 0.7;
          const a = this.player.aimAngle + offset;
          this.spawnProjectile({
            weaponId: 'dragon_breath',
            x: this.player.x + Math.cos(a) * 26,
            y: this.player.y + Math.sin(a) * 26,
            vx: Math.cos(a) * 480,
            vy: Math.sin(a) * 480,
            radius: 42 * area,
            damage: wDmg,
            pierce: 99,
            life: 1.25,
            color: '#f97316',
            glowColor: '#a3e635',
            element: 'fire',
            isFlameWave: true,
            evolved: true,
            angle: a,
          });
        }
        const scythes = 4 + bonusAmt;
        for (let i = 0; i < scythes; i++) {
          const a = this.player.aimAngle + (i - (scythes - 1) / 2) * 0.45;
          this.spawnProjectile({
            weaponId: 'reaper_scythe',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(a) * 560,
            vy: Math.sin(a) * 560,
            radius: 30 * area,
            damage: sDmg,
            pierce: 999,
            life: 2.2,
            color: '#bef264',
            glowColor: '#f97316',
            element: 'poison',
            boomerang: true,
            evolved: true,
            angle: a,
          });
        }
      }
    }

    // 9. 🌩 绝对超导天球 (Ice + Lightning: Giant Tesla Orbs + Falling Ice Shards -> Superconduct!)
    if (this.player.fusions.fusion_superconduct_orb > 0) {
      this.player.fusionCooldowns.fusion_superconduct_orb -= dt;
      if (this.player.fusionCooldowns.fusion_superconduct_orb <= 0) {
        this.player.fusionCooldowns.fusion_superconduct_orb = 1.4 * this.getCooldownMult('lightning');
        this.addJiaTaoMark();
        const orbCount = 2 + Math.floor(bonusAmt * 0.5);
        const lDmg = 64 * this.getMight('lightning');
        const iDmg = 86 * this.getMight('ice');
        this.sound.playThunder();
        for (let i = 0; i < orbCount; i++) {
          const a = this.player.aimAngle + (i - (orbCount - 1) / 2) * 0.7;
          this.spawnProjectile({
            weaponId: 'fusion_superconduct_orb',
            x: this.player.x + Math.cos(a) * 32,
            y: this.player.y + Math.sin(a) * 32,
            vx: Math.cos(a) * 155,
            vy: Math.sin(a) * 155,
            radius: 30 * area,
            damage: lDmg,
            pierce: 9999,
            life: 5.5,
            color: '#67e8f9',
            glowColor: '#c084fc',
            element: 'lightning',
            isTeslaOrb: true,
            teslaTick: 0.05,
            evolved: true,
            angle: a,
          });
        }
        const drops = 3 + bonusAmt;
        const rad = 115 * area;
        for (let i = 0; i < drops; i++) {
          const target = this.pickRandomVisibleEnemy();
          const tx = target ? target.x : this.player.x + (Math.random() - 0.5) * 400;
          const ty = target ? target.y : this.player.y + (Math.random() - 0.5) * 300;
          this.spawnRingBurst(tx, ty, '#67e8f9', rad, 8);
          this.forEachEnemyNear(tx, ty, rad, (e) => {
            const dx = e.x - tx;
            const dy = e.y - ty;
            const lim = rad + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.damageEnemy(e, iDmg, 'fusion_superconduct_orb', 70, 'ice');
            }
          });
        }
      }
    }

    // 10. 🕳 吞星瘟疫黑洞 (Arcane + Poison: Giant Pulling Black Hole + Splitting Parasite Swarm!)
    if (this.player.fusions.fusion_abyss_hive > 0) {
      this.player.fusionCooldowns.fusion_abyss_hive -= dt;
      if (this.player.fusionCooldowns.fusion_abyss_hive <= 0) {
        this.player.fusionCooldowns.fusion_abyss_hive = 1.2 * this.getCooldownMult('arcane');
        this.addJiaTaoMark();
        const rad = 195 * area;
        const target = this.pickRandomVisibleEnemy();
        const tx = target ? target.x : this.player.x + Math.cos(this.player.aimAngle) * 200;
        const ty = target ? target.y : this.player.y + Math.sin(this.player.aimAngle) * 200;
        this.addGroundZone({
          x: tx,
          y: ty,
          radius: rad,
          damage: 48 * this.getMight('arcane'),
          tickInterval: 0.32,
          tickTimer: 0.05,
          life: 5.5,
          maxLife: 5.5,
          color: '#818cf8',
          kind: 'void_well',
          weaponId: 'fusion_abyss_hive',
          pullStrength: 265,
        });
        const bugs = 6 + bonusAmt;
        const bDmg = 58 * this.getMight('poison');
        for (let i = 0; i < bugs; i++) {
          const a = (i * Math.PI * 2) / bugs;
          this.spawnProjectile({
            weaponId: 'fusion_abyss_hive',
            x: tx,
            y: ty,
            vx: Math.cos(a) * 560,
            vy: Math.sin(a) * 560,
            radius: 11,
            damage: bDmg,
            pierce: 3,
            life: 2.2,
            color: '#a3e635',
            glowColor: '#818cf8',
            element: 'poison',
            homing: true,
            homingStrength: 10,
            isSwarm: true,
            evolved: true,
            angle: a,
          });
        }
      }
    }
  }

  private getOrbitBladePositions(): Array<{ x: number; y: number; angle: number; radius: number; evolved: boolean }> {
    const hasFusion = this.player.fusions.fusion_frostfire_disc > 0;
    const lv = this.player.weapons.hellfire_orbit;
    if (!hasFusion && lv <= 0) return [];
    const evolved = hasFusion || lv >= 6;
    const count = (hasFusion ? 8 : evolved ? 6 : [2, 3, 4, 5, 5][lv - 1]) + this.getBonusAmount();
    const orbitDist = (hasFusion ? 148 : evolved ? 130 : 88 + lv * 8) * this.getAreaMult();
    const bladeRadius = (hasFusion ? 24 : evolved ? 21 : 16 + lv * 1.1) * this.getAreaMult();
    const out = [];
    for (let i = 0; i < count; i++) {
      const a = this.orbitAngle + (i * Math.PI * 2) / count;
      out.push({
        x: this.player.x + Math.cos(a) * orbitDist,
        y: this.player.y + Math.sin(a) * orbitDist,
        angle: a,
        radius: bladeRadius,
        evolved,
      });
    }
    return out;
  }

  private getSanctumRadius(): number {
    if (this.player.fusions.fusion_void_tempest > 0) {
      return 235 * this.getAreaMult();
    }
    const lv = this.player.weapons.crimson_sanctum;
    if (lv <= 0) return 0;
    const base = lv >= 6 ? 186 : [94, 114, 122, 144, 165][lv - 1];
    return base * this.getAreaMult();
  }

  private updateStageHazards(dt: number): void {
    const bound = STAGES[this.stageId].arenaHalfSize - 120;

    if (this.stageId === 'molten_abyss') {
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = Math.max(4.2, 8.0 - this.time * 0.005);
        const count = this.time > 300 ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = 110 + Math.random() * 260;
          this.zones.push({
            x: Math.max(-bound, Math.min(bound, this.player.x + Math.cos(a) * d)),
            y: Math.max(-bound, Math.min(bound, this.player.y + Math.sin(a) * d)),
            radius: 82 + Math.random() * 22,
            damage: 24 * DIFFICULTIES[this.difficultyId].damageMult * this.getCurrentPhase().cfg.damageMult,
            tickInterval: 99,
            tickTimer: 99,
            life: 1.5,
            maxLife: 1.5,
            color: '#f97316',
            kind: 'lava_geyser_warn',
          });
        }
      }
    } else if (this.stageId === 'frost_sanctum') {
      // Stage 3: Periodic Blizzard Frost Zones (chill player slightly, chill enemies & make them take 2x Melt!)
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = 7.5;
        const a = Math.random() * Math.PI * 2;
        const d = 140 + Math.random() * 280;
        this.zones.push({
          x: Math.max(-bound, Math.min(bound, this.player.x + Math.cos(a) * d)),
          y: Math.max(-bound, Math.min(bound, this.player.y + Math.sin(a) * d)),
          radius: 165,
          damage: 0,
          tickInterval: 0.6,
          tickTimer: 0.1,
          life: 8.5,
          maxLife: 8.5,
          color: '#38bdf8',
          kind: 'blizzard_zone',
        });
      }
    } else if (this.stageId === 'void_rift') {
      // Stage 4: Destructible Void Rift Portals!
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0 && this.voidPortals.length < 3) {
        this.hazardTimer = 18;
        const a = Math.random() * Math.PI * 2;
        const d = 340 + Math.random() * 260;
        const hp = 320 + this.time * 10;
        this.voidPortals.push({
          id: this.nextId++,
          x: Math.max(-bound, Math.min(bound, this.player.x + Math.cos(a) * d)),
          y: Math.max(-bound, Math.min(bound, this.player.y + Math.sin(a) * d)),
          hp,
          maxHp: hp,
          spawnTimer: 2.5,
          hitFlash: 0,
        });
        this.showBanner('✦ 虚空裂隙开启！击碎裂隙可阻止刷怪并爆出秘宝！', 3.0);
      }
      const maxCap = getGameConfig().difficultyPhases.maxEnemiesCap;
      for (let i = 0; i < this.voidPortals.length; i++) {
        const vp = this.voidPortals[i];
        if (vp.dead) continue;
        if (vp.hitFlash > 0) vp.hitFlash -= dt;
        vp.spawnTimer -= dt;
        if (vp.spawnTimer <= 0 && this.enemies.length < maxCap) {
          vp.spawnTimer = 4.2;
          const t = this.pickWaveEnemyType();
          this.spawnEnemyAt(t, vp.x + (Math.random() - 0.5) * 45, vp.y + (Math.random() - 0.5) * 45, false);
        }
      }
    }
  }

  private updateWaveSpawner(dt: number): void {
    const diff = DIFFICULTIES[this.difficultyId];
    const phase = this.getCurrentPhase().cfg;
    const maxCap = getGameConfig().difficultyPhases.maxEnemiesCap;

    // Recycle distant braziers (>1350px) so fresh braziers ALWAYS regenerate near the player!
    for (let bi = this.braziers.length - 1; bi >= 0; bi--) {
      const b = this.braziers[bi];
      const dx = b.x - this.player.x;
      const dy = b.y - this.player.y;
      if (dx * dx + dy * dy > 1350 * 1350) {
        this.braziers.splice(bi, 1);
      }
    }

    const bound = STAGES[this.stageId].arenaHalfSize - 90;
    this.brazierTimer -= dt;
    if (this.brazierTimer <= 0 && this.braziers.length < 8) {
      this.brazierTimer = 5.0;
      const moveAngle =
        Math.hypot(this.player.vx, this.player.vy) > 25 ? this.player.facingAngle : Math.random() * Math.PI * 2;
      const a = moveAngle + (Math.random() - 0.5) * 2.2;
      const d = Math.max(this.width, this.height) * 0.54 + 80 + Math.random() * 140;
      this.braziers.push({
        id: this.nextId++,
        x: Math.max(-bound, Math.min(bound, this.player.x + Math.cos(a) * d)),
        y: Math.max(-bound, Math.min(bound, this.player.y + Math.sin(a) * d)),
        hp: 25,
        hitFlash: 0,
        flickerOffset: Math.random() * 10,
      });
    }

    if (this.time >= 150 && !this.bossSpawnedFlags.b1) {
      this.bossSpawnedFlags.b1 = true;
      this.spawnBoss('boss_reaper', '冥渊收割者 · 卡戎', 1);
    } else if (this.time >= 300 && !this.bossSpawnedFlags.b2) {
      this.bossSpawnedFlags.b2 = true;
      this.spawnBoss('boss_tyrant', '炼狱熔岩暴君 · 伊格尼斯', 2);
    } else if (this.time >= 450 && !this.bossSpawnedFlags.b3) {
      this.bossSpawnedFlags.b3 = true;
      this.spawnBoss('boss_vlad', '血月魔将 · 弗拉德', 3);
    } else if (this.time >= 565 && !this.bossSpawnedFlags.b4) {
      this.bossSpawnedFlags.b4 = true;
      if (this.stageId === 'molten_abyss') {
        this.spawnBoss('boss_sargeras', '熔核炎魔皇 · 萨格拉斯', 4);
      } else if (this.stageId === 'frost_sanctum') {
        this.spawnBoss('boss_freya', '霜骸女皇 · 芙蕾雅', 4);
      } else if (this.stageId === 'void_rift') {
        this.spawnBoss('boss_nzoth', '虚空织梦者 · 恩佐斯', 4);
      } else {
        this.spawnBoss('boss_abyss', '深渊堕落领主 · 阿巴顿', 4);
      }
    }

    this.eventTimer -= dt;
    if (this.eventTimer <= 0) {
      this.eventTimer = this.difficultyId === 'inferno' ? 35 : 43;
      this.triggerSpecialWaveEvent();
    }

    const totalSpawnMult = diff.spawnMult * phase.spawnMult;
    const maxEnemies = Math.min(maxCap, Math.round((46 + this.time * 0.28) * totalSpawnMult));
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < maxEnemies) {
      const rate = Math.max(0.14, (0.52 - this.time * 0.00055) / totalSpawnMult);
      this.spawnTimer = rate;
      const baseBatch = this.time > 390 ? 5 : this.time > 180 ? 4 : 3;
      const batch = Math.round(baseBatch * Math.min(1.4, diff.spawnMult));
      for (let i = 0; i < batch; i++) {
        if (this.enemies.length >= maxEnemies) break;
        const type = this.pickWaveEnemyType();
        const eliteChance = this.time > 390 ? 0.036 : this.time > 180 ? 0.024 : this.time > 35 ? 0.015 : 0;
        this.spawnEnemyAroundPlayer(type, Math.random() < eliteChance);
      }
    }
  }

  private getStageAllowedEnemies(): EnemyType[] {
    const pool = getGameConfig().stageEnemyPools[this.stageId]?.enemies;
    return pool && pool.length > 0 ? pool : ['hound', 'skeleton'];
  }

  private triggerSpecialWaveEvent(): void {
    const stagePoolCfg = getGameConfig().stageEnemyPools[this.stageId];
    const allowed = this.getStageAllowedEnemies();
    const allowRush = stagePoolCfg ? stagePoolCfg.allowRushEvent : true;
    const pickAllowed = (preferred: EnemyType, fallbackIdx = 0): EnemyType =>
      allowed.includes(preferred) ? preferred : allowed[fallbackIdx % allowed.length];

    const roll = Math.random();
    if (roll < 0.42 || (!allowRush && roll < 0.65)) {
      this.showBanner('⭕ 警报：亡灵军团合围包围圈！杀出一条血路！', 3.4);
      const count = 22;
      const ringDist = Math.min(this.width, this.height) * 0.48 + 90;
      const t1 = pickAllowed('shielder', 0);
      const t2 = pickAllowed('skeleton', 1);
      for (let i = 0; i < count; i++) {
        const a = (i * Math.PI * 2) / count;
        const type: EnemyType = i % 3 === 0 ? t1 : t2;
        this.spawnEnemyAt(type, this.player.x + Math.cos(a) * ringDist, this.player.y + Math.sin(a) * ringDist, false);
      }
    } else if (allowRush && roll < 0.72) {
      this.showBanner('🦇 警报：血月蝠群与刺客高速冲锋潮来袭！', 3.4);
      const sideAngle = Math.random() * Math.PI * 2;
      const perp = sideAngle + Math.PI / 2;
      const dist = Math.hypot(this.width * 0.5, this.height * 0.5) + 90;
      const cx = this.player.x + Math.cos(sideAngle) * dist;
      const cy = this.player.y + Math.sin(sideAngle) * dist;
      const fastA = pickAllowed('assassin', 0);
      const fastB = pickAllowed('bat', 1);
      for (let i = 0; i < 26; i++) {
        const spread = (i - 13) * 24;
        const depth = (Math.random() - 0.5) * 140;
        this.spawnEnemyAt(
          i % 5 === 0 ? fastA : fastB,
          cx + Math.cos(perp) * spread + Math.cos(sideAngle) * depth,
          cy + Math.sin(perp) * spread + Math.sin(sideAngle) * depth,
          false
        );
      }
    } else {
      this.showBanner('👑 警报：深渊精英魔将率队突袭！', 3.4);
      const eliteCount = this.time > 390 ? 5 : 4;
      const eliteCandidates: EnemyType[] = (['shielder', 'golem', 'beholder', 'assassin'] as EnemyType[]).filter((t) =>
        allowed.includes(t)
      );
      const elitePool = eliteCandidates.length > 0 ? eliteCandidates : allowed;
      for (let i = 0; i < eliteCount; i++) {
        this.spawnEnemyAroundPlayer(elitePool[i % elitePool.length], true);
      }
      const escortType = pickAllowed('bomber', 0);
      for (let i = 0; i < 6; i++) {
        this.spawnEnemyAroundPlayer(escortType, false);
      }
    }
  }

  private pickWaveEnemyType(): EnemyType {
    const allowed = this.getStageAllowedEnemies();
    const t = this.time;
    const weighted: Array<[EnemyType, number]> =
      t < 45
        ? [
            ['hound', 42],
            ['skeleton', 34],
            ['bat', 14],
            ['frost_mage', 10],
          ]
        : t < 150
        ? [
            ['hound', 18],
            ['skeleton', 22],
            ['bat', 16],
            ['bomber', 12],
            ['shielder', 10],
            ['frost_mage', 12],
            ['necromancer', 10],
          ]
        : t < 330
        ? [
            ['hound', 10],
            ['skeleton', 12],
            ['bat', 10],
            ['beholder', 13],
            ['bomber', 10],
            ['shielder', 10],
            ['assassin', 8],
            ['frost_mage', 10],
            ['necromancer', 9],
            ['void_blinker', 9],
            ['broodmother', 9],
          ]
        : [
            ['skeleton', 7],
            ['bat', 7],
            ['beholder', 12],
            ['bomber', 10],
            ['shielder', 12],
            ['assassin', 10],
            ['golem', 10],
            ['frost_mage', 10],
            ['necromancer', 9],
            ['void_blinker', 11],
            ['butcher', 12],
            ['broodmother', 10],
          ];

    const filtered = weighted.filter(([type]) => allowed.includes(type));
    if (filtered.length === 0) {
      return allowed[Math.floor(Math.random() * allowed.length)];
    }
    let totalW = 0;
    for (let i = 0; i < filtered.length; i++) totalW += filtered[i][1];
    let r = Math.random() * totalW;
    for (let i = 0; i < filtered.length; i++) {
      r -= filtered[i][1];
      if (r <= 0) return filtered[i][0];
    }
    return filtered[filtered.length - 1][0];
  }

  private spawnEnemyAroundPlayer(type: EnemyType, isElite: boolean): void {
    const a = Math.random() * Math.PI * 2;
    const dist = Math.hypot(this.width * 0.5, this.height * 0.5) + 60 + Math.random() * 110;
    this.spawnEnemyAt(type, this.player.x + Math.cos(a) * dist, this.player.y + Math.sin(a) * dist, isElite);
  }

  private spawnEnemyAt(type: EnemyType, x: number, y: number, isElite: boolean): void {
    const stage = STAGES[this.stageId];
    const diff = DIFFICULTIES[this.difficultyId];
    const phase = this.getCurrentPhase().cfg;
    const baseTimeSlope = 1 + this.time * 0.012;

    const baseDef = ENEMY_BASE_STATS[type] || ENEMY_BASE_STATS.hound;
    const custom = getGameConfig().monsters[type];
    const baseHp = custom ? custom.hp : baseDef.hp;
    const baseDmg = custom ? custom.damage : baseDef.damage;
    const baseSpd = custom ? custom.speed : baseDef.speed;

    const mult = isElite ? 4.5 : 1;
    const greedHp = this.hasRelic('greed_pact') ? 1.25 : 1;
    const hp = baseHp * baseTimeSlope * phase.hpMult * mult * stage.hpMult * diff.hpMult * greedHp;
    const dmg = baseDmg * phase.damageMult * (isElite ? 1.45 : 1) * stage.damageMult * diff.damageMult;
    const bound = stage.arenaHalfSize - 36;
    const cx = Math.max(-bound, Math.min(bound, x));
    const cy = Math.max(-bound, Math.min(bound, y));

    this.enemies.push({
      id: this.nextId++,
      type,
      x: cx,
      y: cy,
      vx: 0,
      vy: 0,
      radius: baseDef.r * (isElite ? 1.34 : 1),
      hp,
      maxHp: hp,
      speed: baseSpd * phase.speedMult * (isElite ? 1.12 : 1) * (this.difficultyId === 'inferno' ? 1.12 : 1),
      damage: dmg,
      xpValue: baseDef.xp * (isElite ? 4 : 1),
      isElite,
      isBoss: false,
      hitFlash: 0,
      freezeTimer: 0,
      burnTimer: 0,
      burnDps: 0,
      shockTimer: 0,
      poisonStacks: 0,
      poisonTimer: 0,
      poisonDps: 0,
      vulnerableTimer: 0,
      sanctumVulnTimer: 0,
      reactionCooldown: 0,
      knockVx: 0,
      knockVy: 0,
      animOffset: Math.random() * Math.PI * 2,
      attackTimer: 1.5 + Math.random() * 2,
      facing: 1,
      scale: 1,
    });
  }

  private spawnBoss(type: EnemyType, bossName: string, tier: number): void {
    const stage = STAGES[this.stageId];
    const diff = DIFFICULTIES[this.difficultyId];
    const phase = this.getCurrentPhase().cfg;
    const cfg = getGameConfig();
    const bossHpMult = cfg.difficultyPhases.bossHpMult;

    const baseDef = ENEMY_BASE_STATS[type] || ENEMY_BASE_STATS.boss_reaper;
    const custom = cfg.monsters[type];
    const baseHp = custom ? custom.hp : baseDef.hp;
    const baseDmg = custom ? custom.damage : baseDef.damage;
    const baseSpd = custom ? custom.speed : baseDef.speed;

    const a = Math.random() * Math.PI * 2;
    const dist = Math.min(this.width, this.height) * 0.56 + 110;
    const greedHp = this.hasRelic('greed_pact') ? 1.25 : 1;
    const hp = baseHp * bossHpMult * stage.hpMult * diff.hpMult * greedHp;
    const dmg = baseDmg * Math.max(1, phase.damageMult * 0.78) * stage.damageMult * diff.damageMult;
    const bound = stage.arenaHalfSize - 70;

    this.enemies.push({
      id: this.nextId++,
      type,
      x: Math.max(-bound, Math.min(bound, this.player.x + Math.cos(a) * dist)),
      y: Math.max(-bound, Math.min(bound, this.player.y + Math.sin(a) * dist)),
      vx: 0,
      vy: 0,
      radius: tier >= 4 ? 54 : 45,
      hp,
      maxHp: hp,
      speed: baseSpd * Math.min(1.3, phase.speedMult),
      damage: dmg,
      xpValue: baseDef.xp,
      isElite: true,
      isBoss: true,
      bossName,
      hitFlash: 0,
      freezeTimer: 0,
      burnTimer: 0,
      burnDps: 0,
      shockTimer: 0,
      poisonStacks: 0,
      poisonTimer: 0,
      poisonDps: 0,
      vulnerableTimer: 0,
      sanctumVulnTimer: 0,
      reactionCooldown: 0,
      knockVx: 0,
      knockVy: 0,
      animOffset: 0,
      attackTimer: 2.3,
      facing: 1,
      scale: 1,
    });
    this.addShake(8);
    this.sound.playThunder();
    this.sound.playBGMTrack('boss');
    this.showBanner(`⚠ 首领降临：${bossName}！`, 4.0);
  }

  private updateEnemies(dt: number): void {
    const px = this.player.x;
    const py = this.player.y;
    const sanctumR = this.getSanctumRadius();
    const sanctumLv = this.player.weapons.crimson_sanctum;
    const sanctumSlowMult = sanctumLv >= 6 ? 0.52 : sanctumLv >= 3 ? 0.62 : sanctumLv >= 1 ? 0.78 : 1;
    const starZones = this.zones.filter((z) => z.kind === 'star_circle');

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e || e.dead) continue;
      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.freezeTimer > 0) e.freezeTimer -= dt;
      if (e.shockTimer > 0) e.shockTimer -= dt;
      if (e.vulnerableTimer > 0) e.vulnerableTimer -= dt;
      if (e.sanctumVulnTimer > 0) e.sanctumVulnTimer -= dt;
      if (e.reactionCooldown > 0) e.reactionCooldown -= dt;

      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.hp -= e.burnDps * dt;
        if (e.hp <= 0) {
          e.hp = 0;
          e.dead = true;
          this.onEnemyKilled(e);
          continue;
        }
      }

      if (e.poisonTimer > 0 && e.poisonStacks > 0) {
        e.poisonTimer -= dt;
        e.hp -= e.poisonDps * e.poisonStacks * dt;
        if (e.poisonTimer <= 0) e.poisonStacks = 0;
        if (e.hp <= 0) {
          e.hp = 0;
          e.dead = true;
          this.onEnemyKilled(e);
          continue;
        }
      }

      const dx = px - e.x;
      const dy = py - e.y;
      const dist = Math.hypot(dx, dy) || 1;

      if (!e.isBoss && dist > 1600) {
        e.dead = true;
        continue;
      }

      let spdMult = e.freezeTimer > 0 ? (e.isBoss ? 0.58 : 0.15) : 1;
      if (sanctumLv > 0 && dist < sanctumR) spdMult *= sanctumSlowMult;
      for (const sz of starZones) {
        if (Math.hypot(e.x - sz.x, e.y - sz.y) < sz.radius) spdMult *= 0.42;
      }

      const targetVx = (dx / dist) * e.speed * spdMult;
      const targetVy = (dy / dist) * e.speed * spdMult;
      e.vx = targetVx + e.knockVx;
      e.vy = targetVy + e.knockVy;
      e.knockVx *= Math.max(0, 1 - dt * 9);
      e.knockVy *= Math.max(0, 1 - dt * 9);

      const arenaBound = STAGES[this.stageId].arenaHalfSize - 24;
      e.x = Math.max(-arenaBound, Math.min(arenaBound, e.x + e.vx * dt));
      e.y = Math.max(-arenaBound, Math.min(arenaBound, e.y + e.vy * dt));
      if (Math.abs(dx) > 4) e.facing = dx >= 0 ? 1 : -1;

      if (e.type === 'frost_mage' && dist < 480 && e.freezeTimer <= 0) {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.9;
          const a = Math.atan2(dy, dx);
          this.spawnProjectile({
            weaponId: 'enemy_orb',
            x: e.x,
            y: e.y,
            vx: Math.cos(a) * 265,
            vy: Math.sin(a) * 265,
            radius: 8,
            damage: e.damage,
            pierce: 0,
            life: 3.1,
            color: '#38bdf8',
            glowColor: '#0284c7',
            fromEnemy: true,
            angle: a,
          });
        }
      } else if (e.type === 'necromancer' && dist < 560 && e.freezeTimer <= 0) {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 5.4;
          const maxCap = getGameConfig().difficultyPhases.maxEnemiesCap;
          for (let s = 0; s < 2; s++) {
            if (this.enemies.length >= maxCap) break;
            const sa = Math.random() * Math.PI * 2;
            this.spawnEnemyAt('skeleton', e.x + Math.cos(sa) * 44, e.y + Math.sin(sa) * 44, false);
          }
          this.spawnRingBurst(e.x, e.y, '#a855f7', 54, 4);
        }
      } else if (e.type === 'void_blinker' && dist < 480 && dist > 110 && e.freezeTimer <= 0) {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 3.6;
          this.spawnRingBurst(e.x, e.y, '#c084fc', 36, 4);
          e.x = Math.max(-arenaBound, Math.min(arenaBound, e.x + (dx / dist) * 180));
          e.y = Math.max(-arenaBound, Math.min(arenaBound, e.y + (dy / dist) * 180));
          this.spawnRingBurst(e.x, e.y, '#c084fc', 42, 4);
        }
      } else if (e.type === 'butcher' && dist < 155 && e.freezeTimer <= 0) {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 3.2;
          this.zones.push({
            x: e.x + (dx / dist) * 58,
            y: e.y + (dy / dist) * 58,
            radius: 86,
            damage: e.damage * 1.25,
            tickInterval: 99,
            tickTimer: 99,
            life: 0.85,
            maxLife: 0.85,
            color: '#ef4444',
            kind: 'boss_telegraph',
          });
        }
      }

      if (e.type === 'bomber' && dist < 85 && e.freezeTimer <= 0) {
        e.dead = true;
        this.zones.push({
          x: e.x,
          y: e.y,
          radius: 78,
          damage: e.damage * 1.35,
          tickInterval: 99,
          tickTimer: 99,
          life: 0.68,
          maxLife: 0.68,
          color: '#fb923c',
          kind: 'boss_telegraph',
        });
        this.addFloatingText(e.x, e.y - 20, '💣自爆!', '#fb923c', 15, true, true);
        continue;
      }

      if (e.type === 'beholder' && dist < 520 && e.freezeTimer <= 0) {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = this.time >= 150 ? 2.3 : 2.7;
          const baseA = Math.atan2(dy, dx);
          const offsets = this.time >= 150 ? [-0.24, 0, 0.24] : [0];
          for (const off of offsets) {
            const a = baseA + off;
            this.spawnProjectile({
              weaponId: 'enemy_orb',
              x: e.x,
              y: e.y,
              vx: Math.cos(a) * 290,
              vy: Math.sin(a) * 290,
              radius: 7.5,
              damage: e.damage,
              pierce: 0,
              life: 3.0,
              color: '#c084fc',
              glowColor: '#a21caf',
              fromEnemy: true,
              angle: a,
            });
          }
        }
      } else if (e.isBoss && e.freezeTimer <= 0) {
        if (!e.enraged && e.hp <= e.maxHp * 0.5) {
          e.enraged = true;
          e.speed *= 1.28;
          this.addShake(7);
          this.sound.playThunder();
          this.spawnRingBurst(e.x, e.y, '#f43f5e', 240, 18);
          this.showBanner(`🔥 首领狂暴：${e.bossName} 进入二阶段！召唤护卫！`, 4.0);
          for (let g = 0; g < 3; g++) {
            const ga = (g * Math.PI * 2) / 3;
            this.spawnEnemyAt('shielder', e.x + Math.cos(ga) * 95, e.y + Math.sin(ga) * 95, true);
          }
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          const baseInterval = e.type === 'boss_abyss' || e.type === 'boss_sargeras' ? 2.05 : 2.55;
          e.attackTimer = e.enraged ? baseInterval * 0.68 : baseInterval;
          const orbCount =
            (e.type === 'boss_sargeras' ? 16 : e.type === 'boss_abyss' ? 14 : 10) + (e.enraged ? 4 : 0);
          const baseA = Math.atan2(dy, dx) + (e.enraged ? this.time * 0.6 : 0);
          for (let k = 0; k < orbCount; k++) {
            const a = baseA + (k * Math.PI * 2) / orbCount;
            this.spawnProjectile({
              weaponId: 'enemy_orb',
              x: e.x,
              y: e.y,
              vx: Math.cos(a) * (e.enraged ? 325 : 290),
              vy: Math.sin(a) * (e.enraged ? 325 : 290),
              radius: 9,
              damage: e.damage * 0.88,
              pierce: 0,
              life: 3.2,
              color: e.enraged ? '#fde047' : e.type === 'boss_sargeras' ? '#f97316' : '#f43f5e',
              glowColor: '#e11d48',
              fromEnemy: true,
              angle: a,
            });
          }
          e.knockVx = (dx / dist) * (e.enraged ? 380 : 280);
          e.knockVy = (dy / dist) * (e.enraged ? 380 : 280);
          const slamR = e.type === 'boss_sargeras' || e.type === 'boss_abyss' ? 126 : 102;
          this.zones.push({
            x: px,
            y: py,
            radius: slamR,
            damage: e.damage * 1.4,
            tickInterval: 99,
            tickTimer: 99,
            life: 0.96,
            maxLife: 0.96,
            color: '#f43f5e',
            kind: 'boss_telegraph',
          });
          if (e.enraged) {
            this.zones.push({
              x: px + this.player.vx * 0.55,
              y: py + this.player.vy * 0.55,
              radius: slamR * 0.92,
              damage: e.damage * 1.4,
              tickInterval: 99,
              tickTimer: 99,
              life: 1.24,
              maxLife: 1.24,
              color: '#f43f5e',
              kind: 'boss_telegraph',
            });
          }
        }
      }

      if (dist < e.radius + 20) {
        this.damagePlayer(e.damage, false);
        if (!this.running) return;
      }
    }

    const sepCell = 52;
    const sepGrid = new Map<number, Enemy[]>();
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e || e.dead) continue;
      const key = (Math.floor(e.x / sepCell) + 32768) * 65536 + (Math.floor(e.y / sepCell) + 32768);
      let list = sepGrid.get(key);
      if (!list) {
        list = [];
        sepGrid.set(key, list);
      }
      list.push(e);
    }
    for (const list of sepGrid.values()) {
      const len = list.length;
      if (len < 2) continue;
      for (let i = 0; i < len; i++) {
        const a = list[i];
        for (let j = i + 1; j < len; j++) {
          const b = list[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minD = (a.radius + b.radius) * 0.76;
          const dSq = dx * dx + dy * dy;
          if (dSq < minD * minD) {
            const d = Math.sqrt(dSq) || 0.01;
            const push = (minD - d) * 0.34;
            const nx = dx / d;
            const ny = dy / d;
            if (!a.isBoss) {
              a.x -= nx * push;
              a.y -= ny * push;
            }
            if (!b.isBoss) {
              b.x += nx * push;
              b.y += ny * push;
            }
          }
        }
      }
    }
  }

  private damagePlayer(rawDamage: number, isFireDamage = false): void {
    if (this.player.invulnTimer > 0) return;

    const stars = this.getStars();

    if (this.player.charId === 'wangping' && this.player.dodgeCooldown <= 0) {
      const dodgeChance = 0.18 + (stars >= 1 ? 0.05 : 0) + (this.player.wangpingFrenzyTimer > 0 ? 0.08 : 0);
      if (Math.random() < dodgeChance) {
        this.player.dodgeCooldown = 1.2;
        this.player.invulnTimer = 0.36;
        this.player.speedBoostTimer = Math.max(this.player.speedBoostTimer, 0.9);
        this.sound.playArrowVolley();
        this.addFloatingText(this.player.x, this.player.y - 42, '闪避！打不着~', '#34d399', 18, true, true);
        if (stars >= 4) {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + 5);
        }
        const counterCount = stars >= 3 ? 10 : 6;
        const dmg = (28 + this.player.level * 2.5) * this.getMight('poison');
        for (let k = 0; k < counterCount; k++) {
          const a = (k * Math.PI * 2) / counterCount;
          this.spawnProjectile({
            weaponId: 'counter_arrow',
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(a) * 680,
            vy: Math.sin(a) * 680,
            radius: 8,
            damage: dmg,
            pierce: 2,
            life: 0.72,
            color: '#a3e635',
            glowColor: '#34d399',
            element: 'poison',
            angle: a,
          });
        }
        return;
      }
    }

    // Huang Hongjia Fire Affinity: -40% damage from lava/fire hazards!
    let adjusted = rawDamage;
    if (isFireDamage && this.player.charId === 'huanghongjia') {
      adjusted *= 0.6;
    }

    // Thorn Mail passive + Altar dmgReduction + Iron Bastion relic!
    const thornLv = this.player.passives.thorn_mail;
    if (thornLv > 0) {
      adjusted *= Math.max(0.55, 1 - thornLv * 0.06);
    }
    const altarDR = this.saveData.upgrades.dmgReduction || 0;
    if (altarDR > 0) {
      adjusted *= Math.max(0.5, 1 - altarDR * 0.02);
    }
    if (this.hasRelic('iron_bastion')) {
      adjusted *= 0.8;
    }

    let dmg = Math.max(3, Math.round(adjusted - this.getArmor()));
    this.player.invulnTimer = 0.34;
    this.player.hitFlash = 0.24;
    this.addShake(4);
    this.sound.playPlayerHurt();

    // Magic Shield absorption (works for Jia Tao, Start Shield altar, Shield Nova relic & Void Barrier!)
    if (this.player.maxShield > 0) {
      const vbLv = this.player.passives.void_barrier;
      const baseDelay = this.player.charId === 'jiatao' && stars >= 5 ? 4.5 : 6.0;
      this.player.shieldRegenDelay = Math.max(3.0, baseDelay - vbLv * 0.45);
      if (this.player.shield > 0) {
        const absorbed = Math.min(this.player.shield, dmg);
        this.player.shield -= absorbed;
        dmg -= absorbed;
        this.addFloatingText(this.player.x, this.player.y - 34, `护盾 -${Math.round(absorbed)}`, '#7dd3fc', 16, true, true);
        if (this.player.shield <= 0.1 && this.player.shieldWasAboveZero && this.hasRelic('shield_nova')) {
          this.player.shieldWasAboveZero = false;
          this.triggerShieldNova('💥 晶盾碎裂核爆！');
        }
      }
    }

    if (dmg > 0) {
      this.player.hp -= dmg;
      this.addFloatingText(this.player.x, this.player.y - 34, `-${dmg}`, '#fb7185', 18, true, true);
    }

    // Thorn Mail passive: retaliatory knockback shockwave!
    if (thornLv > 0 && this.thornCooldown <= 0) {
      this.thornCooldown = 1.25;
      const tr = (140 + thornLv * 22) * this.getAreaMult();
      const tdmg = (26 + thornLv * 18) * this.getMight();
      this.spawnRingBurst(this.player.x, this.player.y, '#f59e0b', tr, 8);
      this.forEachEnemyNear(this.player.x, this.player.y, tr, (e) => {
        const dx = e.x - this.player.x;
        const dy = e.y - this.player.y;
        const lim = tr + e.radius;
        if (dx * dx + dy * dy <= lim * lim) {
          this.damageEnemy(e, tdmg, 'thorn_mail', 260, 'fire');
        }
      });
    }

    if (this.player.charId === 'huanghongjia') {
      this.player.huangRage = Math.min(100, this.player.huangRage + 24);
      if (this.huangShockwaveCooldown <= 0) {
        this.huangShockwaveCooldown = 1.6;
        const r = 185 * this.getAreaMult();
        this.slashes.push({
          x: this.player.x,
          y: this.player.y,
          angle: 0,
          arc: Math.PI * 2,
          radius: r,
          life: 0.24,
          maxLife: 0.24,
          color: '#f97316',
          glowColor: '#fef08a',
          is360: true,
        });
        this.addFloatingText(this.player.x, this.player.y - 54, '这点挠痒痒？', '#fb923c', 16, true, true);
        const shockDmg = 44 * this.getMight('fire');
        this.forEachEnemyNear(this.player.x, this.player.y, r, (e) => {
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const lim = r + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.damageEnemy(e, shockDmg, 'earth_cleave', 290, 'fire');
          }
        });
      }
    }

    if (this.player.hp <= 0) {
      if (this.player.revivesLeft > 0) {
        this.player.revivesLeft--;
        this.player.hp = this.player.maxHp;
        this.player.invulnTimer = 2.6;
        this.sound.playUltimate();
        this.addShake(8);
        this.spawnRingBurst(this.player.x, this.player.y, '#fde047', 300, 22);
        this.showBanner('☀ 冥界复生触发！满血重返战场！', 3.0);
        for (const e of this.enemies) {
          if (e.dead) continue;
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < 360) {
            e.knockVx = (dx / d) * 520;
            e.knockVy = (dy / d) * 520;
          }
        }
      } else {
        this.player.hp = 0;
        this.finishRun(false);
      }
    }
  }

  private applyPoison(e: Enemy, stacks: number, dpsPerStack: number): void {
    if (e.dead) return;
    const ec = this.getElementCounts();
    const resBonus = ec.poison >= 3 ? 7 : ec.poison >= 2 ? 3 : 0;
    const affinityBonus = this.player.charId === 'wangping' ? 4 : 0;
    const grimoireBonus = this.player.passives.venom_grimoire;
    const maxStacks = 6 + resBonus + affinityBonus + grimoireBonus;
    e.poisonStacks = Math.min(maxStacks, e.poisonStacks + stacks);
    e.poisonTimer = 4.5;
    e.poisonDps = Math.max(e.poisonDps, dpsPerStack);
  }

  // ==================== PURE PLAN 2: INNATE ELEMENT APPLICATION + CROSS-ELEMENT REACTIONS ====================
  private getReactionParams(rxId: ReactionId, e: Enemy): { mult: number; cd: number; rangeMult: number } {
    const combat = getGameConfig().combat;
    const rc = combat.reactionConfigs[rxId] || { damageMult: 1.5, cooldownSec: 0.48 };
    const frostBoost = 1 + this.player.passives.frost_core * 0.16;
    const altarMastery = 1 + (this.saveData.upgrades.elemMastery || 0) * 0.08;
    const overclockMult = this.hasRelic('elemental_overclock') ? 2.0 : 1;
    const overclockCd = this.hasRelic('elemental_overclock') ? 0.75 : 1;
    const stoneLv = this.player.passives.resonance_stone;
    const hasTempest = this.player.fusions.fusion_void_tempest > 0;
    const sanctumLv = this.player.weapons.crimson_sanctum;
    const sanctumBonus =
      e.sanctumVulnTimer > 0
        ? hasTempest
          ? 1.55
          : sanctumLv > 0
          ? 1 + (sanctumLv >= 6 ? 0.48 : 0.12 + sanctumLv * 0.06)
          : 1
        : 1;
    const lbReactBonus = 1 + this.getTotalLimitBreaks() * 0.04 * this.getLimitBreakPowerMult();
    return {
      mult: combat.globalReactionDamageMult * rc.damageMult * frostBoost * altarMastery * overclockMult * sanctumBonus * lbReactBonus,
      cd: Math.max(0.14, rc.cooldownSec * overclockCd * Math.max(0.45, 1 - stoneLv * 0.1)),
      rangeMult: 1 + stoneLv * 0.15,
    };
  }

  private applyInnateElementAndReaction(e: Enemy, baseDamage: number, element: ElementType): number {
    if (e.dead) return 1;
    const ec = this.getElementCounts();
    const area = this.getAreaMult();
    const freezePassiveBoost = 1 + this.player.passives.frost_core * 0.22;
    const dotPassiveBoost = 1 + this.player.passives.venom_grimoire * 0.22;
    let mult = 1;

    // 1. Check Cross-Element Reaction (capped chain depth prevents exponential lag!)
    if (e.reactionCooldown <= 0 && this.chainDepth < 2) {
      this.chainDepth++;
      try {
        if ((element === 'fire' && e.freezeTimer > 0) || (element === 'ice' && e.burnTimer > 0)) {
          // 💨 MELT (Fire x Ice)
          const rp = this.getReactionParams('melt', e);
          e.reactionCooldown = rp.cd;
          if (element === 'fire') e.freezeTimer = Math.max(0, e.freezeTimer - 0.8);
          this.spawnRingBurst(e.x, e.y, '#fb923c', 82 * area * rp.rangeMult, 7);
          this.addFloatingText(e.x, e.y - e.radius - 20, '💨融化!', '#fdba74', 16, true, true);
          mult *= 1 + 0.72 * rp.mult;
        } else if ((element === 'lightning' && e.freezeTimer > 0) || (element === 'ice' && e.shockTimer > 0)) {
          // ⚡ SUPERCONDUCT (Lightning x Ice)
          const rp = this.getReactionParams('superconduct', e);
          e.reactionCooldown = rp.cd;
          e.vulnerableTimer = 5.5;
          const r = 116 * area * rp.rangeMult;
          const dmg = (baseDamage + 26 + this.player.level * 4) * rp.mult;
          this.spawnRingBurst(e.x, e.y, '#c084fc', r, 8);
          this.addFloatingText(e.x, e.y - e.radius - 20, '⚡超导破冰!', '#e879f9', 16, true, true);
          this.forEachEnemyNear(e.x, e.y, r, (other) => {
            if (other.id === e.id) return;
            const dx = other.x - e.x;
            const dy = other.y - e.y;
            const lim = r + other.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              other.vulnerableTimer = 4.5;
              this.damageEnemyRaw(other, dmg * 0.8, 'rx_superconduct', '#c084fc');
            }
          });
          this.damageEnemyRaw(e, dmg * 0.5, 'rx_superconduct', '#c084fc');
        } else if ((element === 'fire' && e.shockTimer > 0) || (element === 'lightning' && e.burnTimer > 0)) {
          // 💥 OVERLOAD (Fire x Lightning)
          const rp = this.getReactionParams('overload', e);
          e.reactionCooldown = rp.cd;
          const r = 126 * area * rp.rangeMult;
          const dmg = (baseDamage + 32 + this.player.level * 5) * rp.mult;
          this.spawnRingBurst(e.x, e.y, '#f43f5e', r, 9);
          this.addFloatingText(e.x, e.y - e.radius - 20, '💥烈焰超载!', '#fb7185', 16, true, true);
          this.forEachEnemyNear(e.x, e.y, r, (other) => {
            const dx = other.x - e.x;
            const dy = other.y - e.y;
            const lim = r + other.radius;
            const dSq = dx * dx + dy * dy;
            if (dSq <= lim * lim) {
              if (!other.isBoss && other.type !== 'shielder') {
                const d = Math.sqrt(dSq) || 1;
                other.knockVx = (dx / d) * 240;
                other.knockVy = (dy / d) * 240;
              }
              if (other.id !== e.id) this.damageEnemyRaw(other, dmg * 0.85, 'rx_overload', '#fb7185');
            }
          });
          mult *= 1 + 0.35 * rp.mult;
        } else if (element === 'fire' && e.poisonStacks >= 2) {
          // ☣ TOXIC COMBUSTION (Fire x Poison)
          const rp = this.getReactionParams('toxic_combustion', e);
          e.reactionCooldown = rp.cd;
          const stacks = e.poisonStacks;
          e.poisonStacks = Math.floor(stacks * 0.5);
          const r = 124 * area * rp.rangeMult;
          const dmg = (stacks * 28 * this.getMight('fire') + this.player.level * 6) * rp.mult;
          this.spawnRingBurst(e.x, e.y, '#a3e635', r, 9);
          this.addFloatingText(e.x, e.y - e.radius - 20, `☣毒爆燃 x${stacks}!`, '#bef264', 16, true, true);
          this.forEachEnemyNear(e.x, e.y, r, (other) => {
            if (other.id === e.id) return;
            const dx = other.x - e.x;
            const dy = other.y - e.y;
            const lim = r + other.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.damageEnemyRaw(other, dmg * 0.72, 'rx_toxic_burn', '#a3e635');
            }
          });
          this.damageEnemyRaw(e, dmg, 'rx_toxic_burn', '#a3e635');
        } else if ((element === 'ice' && e.poisonStacks > 0) || (element === 'poison' && e.freezeTimer > 0)) {
          // 🧊 FROSTBITE BLIGHT (Ice x Poison)
          const rp = this.getReactionParams('frostbite', e);
          e.reactionCooldown = rp.cd;
          const basePct = Math.min(e.isBoss ? 520 + this.player.level * 32 : 9999, e.maxHp * 0.055);
          const dmg = (basePct + 24 + this.player.level * 4) * rp.mult;
          this.spawnRingBurst(e.x, e.y, '#2dd4bf', 80 * area * rp.rangeMult, 7);
          this.addFloatingText(e.x, e.y - e.radius - 20, '🧊霜毒凋零!', '#5eead4', 16, true, true);
          this.damageEnemyRaw(e, dmg, 'rx_frostbite', '#2dd4bf');
        } else if (element === 'lightning' && e.poisonStacks > 0) {
          // ⚡ VENOM CONDUCT (Lightning x Poison)
          const rp = this.getReactionParams('venom_conduct', e);
          e.reactionCooldown = rp.cd;
          let prevX = e.x;
          let prevY = e.y;
          const hitIds = new Set<number>([e.id]);
          const chainRange = 235 * rp.rangeMult;
          this.addFloatingText(e.x, e.y - e.radius - 20, '⚡雷毒传导!', '#a3e635', 16, true, true);
          for (let j = 0; j < 4; j++) {
            const next = this.findNearestEnemy(prevX, prevY, chainRange, hitIds);
            if (!next) break;
            hitIds.add(next.id);
            this.spawnLightning(prevX, prevY, next.x, next.y, '#a3e635', 2.4);
            this.applyPoison(next, 2, e.poisonDps || 14 * this.getMight('poison') * dotPassiveBoost);
            this.damageEnemyRaw(next, (baseDamage * 0.72 + 22 + this.player.level * 4) * rp.mult, 'rx_venom_arc', '#a3e635');
            prevX = next.x;
            prevY = next.y;
          }
        } else if (
          element === 'arcane' &&
          (e.burnTimer > 0 || e.freezeTimer > 0 || e.poisonStacks > 0 || e.shockTimer > 0)
        ) {
          // ✦ ARCANE ECHO CATALYSIS (Jia Tao Affinity & 3-Arcane Resonance boost this strongly!)
          const rp = this.getReactionParams('arcane_echo', e);
          e.reactionCooldown = rp.cd;
          const isJiaTao = this.player.charId === 'jiatao';
          const res3Mult = ec.arcane >= 3 ? 1.8 : 1;
          const bonus = (isJiaTao ? 0.75 : 0.42) * res3Mult * rp.mult;
          if (e.burnTimer > 0) e.burnTimer += 1.2;
          if (e.freezeTimer > 0) e.freezeTimer += 0.6;
          if (e.poisonTimer > 0) e.poisonTimer += 1.2;
          this.addFloatingText(e.x, e.y - e.radius - 20, '✦奥术回响!', '#7dd3fc', 16, true, true);
          mult *= 1 + bonus;
        }
      } finally {
        this.chainDepth--;
      }
    }

    if (e.dead) return mult;

    // 2. Apply Innate Element Status + Same-Element Resonance Perks!
    if (element === 'fire') {
      const fireDotBonus =
        (ec.fire >= 3 ? 1.7 : ec.fire >= 2 ? 1.38 : 1) * (this.player.charId === 'huanghongjia' ? 1.3 : 1) * dotPassiveBoost;
      e.burnTimer = Math.max(e.burnTimer, 3.4);
      e.burnDps = Math.max(e.burnDps, 14 * this.getMight('fire') * fireDotBonus);
    } else if (element === 'ice') {
      const freezeMult = (ec.ice >= 3 ? 1.65 : ec.ice >= 2 ? 1.32 : 1) * freezePassiveBoost;
      e.freezeTimer = Math.max(e.freezeTimer, (e.isBoss ? 0.52 : 1.2) * freezeMult);
    } else if (element === 'poison') {
      const poisonMult = (ec.poison >= 3 ? 1.75 : ec.poison >= 2 ? 1.35 : 1) * dotPassiveBoost;
      const pct = Math.min(e.isBoss ? 48 : 34, e.maxHp * 0.0038);
      this.applyPoison(e, 1, 10 * this.getMight('poison') * poisonMult + pct);
    } else if (element === 'lightning') {
      e.shockTimer = Math.max(e.shockTimer, 3.8);
      // 2/3 Lightning Resonance: bonus chain bolt!
      const chainChance = ec.lightning >= 3 ? 0.55 : ec.lightning >= 2 ? 0.28 : 0;
      if (chainChance > 0 && this.chainDepth < 2 && Math.random() < chainChance) {
        const next = this.findNearestEnemy(e.x, e.y, 210, new Set([e.id]));
        if (next) {
          this.chainDepth++;
          this.spawnLightning(e.x, e.y, next.x, next.y, '#c084fc', 2.0);
          this.damageEnemyRaw(next, baseDamage * 0.68, 'res_lightning', '#e879f9');
          this.chainDepth--;
        }
      }
    }

    return mult;
  }

  private damageEnemyRaw(e: Enemy, dmg: number, sourceKey: string, textColor: string): void {
    if (!e || e.dead || e.hp <= 0) return;
    // Allow reactions & resonance bursts to crit at 50% crit rate for 1.5x!
    const rxCrit = Math.random() < this.getCritChance() * 0.5;
    const finalDmg = Math.max(
      1,
      Math.round(dmg * (e.vulnerableTimer > 0 ? 1.32 : 1) * (rxCrit ? 1.5 : 1))
    );
    e.hp -= finalDmg;
    e.hitFlash = 0.11;
    this.player.damageByWeapon[sourceKey] = (this.player.damageByWeapon[sourceKey] || 0) + finalDmg;
    if (this.texts.length < 24) {
      this.addFloatingText(
        e.x + (Math.random() - 0.5) * 14,
        e.y - e.radius - 4,
        rxCrit ? `${finalDmg}!` : `${finalDmg}`,
        textColor,
        rxCrit ? 16 : 14,
        true,
        true
      );
    }
    if (e.hp <= 0) {
      e.hp = 0;
      e.dead = true;
      this.onEnemyKilled(e);
    }
  }

  private damageEnemy(
    e: Enemy,
    baseDamage: number,
    sourceKey: string,
    knockback = 90,
    element: ElementType = 'arcane'
  ): void {
    if (!e || e.dead || e.hp <= 0) return;

    // Apply Workshop global/per-weapon damage multiplier & Limit Break bonus!
    const isSpecialEnv =
      sourceKey === 'bomb' ||
      sourceKey === 'lava_geyser' ||
      sourceKey.startsWith('ult_') ||
      sourceKey === 'thorn_mail';
    const scaledBase = isSpecialEnv ? baseDamage : baseDamage * this.getWeaponDamageScale(sourceKey);

    const reactMult = this.applyInnateElementAndReaction(e, scaledBase, element);
    if (e.dead) return;

    const ec = this.getElementCounts();
    const iceCritBonus = e.freezeTimer > 0 ? (ec.ice >= 3 ? 0.36 : ec.ice >= 2 ? 0.18 : 0) : 0;
    const iceCritMultBonus = e.freezeTimer > 0 && ec.ice >= 3 ? 0.42 : 0;
    const critChance = Math.min(0.95, this.getCritChance() + iceCritBonus);
    const isCrit = Math.random() < critChance;
    const vulnMult = e.vulnerableTimer > 0 ? 1.32 : 1;
    const finalDmg = Math.max(
      1,
      Math.round(scaledBase * reactMult * vulnMult * (isCrit ? this.getCritMult() + iceCritMultBonus : 1))
    );

    e.hp -= finalDmg;
    e.hitFlash = 0.11;
    this.player.damageByWeapon[sourceKey] = (this.player.damageByWeapon[sourceKey] || 0) + finalDmg;

    // Wang Ping Poison Affinity: Crits with poison weapons immediately pop bonus poison damage!
    if (isCrit && this.player.charId === 'wangping' && element === 'poison' && e.poisonStacks > 0 && !e.dead) {
      const pop = Math.round(e.poisonStacks * e.poisonDps * 0.45);
      if (pop > 0) e.hp -= pop;
    }

    if (isCrit && this.player.charId === 'jiatao' && this.getStars() >= 4) {
      e.freezeTimer = Math.max(e.freezeTimer, 0.7);
    }

    // 3-Phase progressive knockback resistance!
    if (knockback > 0 && !e.isBoss) {
      const phaseKbResist = this.getCurrentPhase().cfg.knockbackResist;
      const dx = e.x - this.player.x;
      const dy = e.y - this.player.y;
      const d = Math.hypot(dx, dy) || 1;
      const typeMult = e.type === 'shielder' ? 0.12 : e.isElite || e.type === 'golem' ? 0.25 : 1;
      const effMult = typeMult * (1 - phaseKbResist);
      e.knockVx = (dx / d) * knockback * effMult;
      e.knockVy = (dy / d) * knockback * effMult;
    }

    this.sound.playHit(isCrit);

    if (this.texts.length < 24) {
      this.addFloatingText(
        e.x + (Math.random() - 0.5) * 16,
        e.y - e.radius - 6,
        isCrit ? `${finalDmg}!` : `${finalDmg}`,
        isCrit ? '#fde047' : '#f8fafc',
        isCrit ? 18 : 13,
        isCrit,
        isCrit
      );
    }

    if (isCrit && this.player.charId === 'wangping') {
      this.player.speedBoostTimer = Math.max(this.player.speedBoostTimer, 0.85);
      if (this.player.wangpingFrenzyTimer <= 0) {
        const gain = this.getStars() >= 5 ? 9.5 : 7;
        this.player.wangpingSwagger = Math.min(100, this.player.wangpingSwagger + gain);
        if (this.player.wangpingSwagger >= 100) {
          this.player.wangpingFrenzyTimer = this.getStars() >= 3 ? 6.5 : 5.0;
          this.sound.playLevelUp();
          this.spawnRingBurst(this.player.x, this.player.y, '#34d399', 140, 10);
          this.addFloatingText(this.player.x, this.player.y - 48, '🔥嘴臭狂潮！攻速暴走！', '#fde047', 19, true, true);
        }
      }
      if (this.wangPingTauntCooldown <= 0 && Math.random() < 0.12) {
        this.wangPingTauntCooldown = 3.6;
        const taunts = ['哈哈哈！', '打不着~', '气不气？', '就这？', '毒箭穿心~'];
        this.addFloatingText(
          this.player.x,
          this.player.y - 44,
          taunts[Math.floor(Math.random() * taunts.length)],
          '#34d399',
          16,
          true,
          true
        );
      }
    }

    // FX-aware hit sparks
    const sparkCount = this.saveData.fxLevel === 'minimal' ? 0 : this.saveData.fxLevel === 'medium' ? (isCrit ? 2 : 1) : isCrit ? 4 : 2;
    for (let k = 0; k < sparkCount; k++) {
      if (this.particles.length >= 120) break;
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 130;
      this.particles.push({
        x: e.x,
        y: e.y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        size: isCrit ? 4 : 2.6,
        life: 0.22,
        maxLife: 0.22,
        color: isCrit ? '#fde047' : '#fb7185',
        glow: this.saveData.fxLevel === 'high',
        shape: isCrit ? 'diamond' : 'circle',
      });
    }

    if (e.hp <= 0) {
      e.hp = 0;
      e.dead = true;
      this.onEnemyKilled(e);
    }
  }

  private onEnemyKilled(e: Enemy): void {
    this.player.kills++;
    const ec = this.getElementCounts();

    // Blood Fangs passive + Blood Frenzy relic: heal on kill!
    const fangsLv = this.player.passives.blood_fangs;
    const frenzyHeal = this.hasRelic('blood_frenzy') ? 2.4 : 0;
    if ((fangsLv > 0 || frenzyHeal > 0) && this.player.hp < this.player.maxHp) {
      const heal = (fangsLv * 1.2 + frenzyHeal) * (e.isBoss || e.isElite ? 5 : 1);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
    }

    // Broodmother splits into 3 mini crawlers on death!
    if (e.type === 'broodmother') {
      const maxCap = getGameConfig().difficultyPhases.maxEnemiesCap;
      for (let m = 0; m < 3; m++) {
        if (this.enemies.length >= maxCap) break;
        const ma = (m * Math.PI * 2) / 3 + Math.random() * 0.4;
        this.spawnEnemyAt('bat', e.x + Math.cos(ma) * 26, e.y + Math.sin(ma) * 26, false);
      }
    }

    // 2/3 Poison Resonance: Poison Death Contagion (capped chainDepth prevents late-game lag spikes!)
    if (e.poisonStacks > 0 && ec.poison >= 2 && this.chainDepth < 2) {
      this.chainDepth++;
      const spreadR = (ec.poison >= 3 ? 115 : 80) * this.getAreaMult();
      const dmg = e.poisonStacks * (ec.poison >= 3 ? 22 : 14) * this.getMight('poison');
      this.spawnRingBurst(e.x, e.y, '#a3e635', spreadR, 4);
      this.forEachEnemyNear(e.x, e.y, spreadR, (other) => {
        if (other.id === e.id) return;
        const dx = other.x - e.x;
        const dy = other.y - e.y;
        const lim = spreadR + other.radius;
        if (dx * dx + dy * dy <= lim * lim) {
          if (ec.poison >= 3) this.applyPoison(other, Math.max(1, Math.ceil(e.poisonStacks * 0.5)), e.poisonDps || 12);
          this.damageEnemyRaw(other, dmg, 'res_poison_boom', '#a3e635');
        }
      });
      this.chainDepth--;
    }

    // 3 Fire Resonance: Burning Enemies Explode on Death!
    if (e.burnTimer > 0 && ec.fire >= 3 && this.chainDepth < 2) {
      this.chainDepth++;
      const boomR = 100 * this.getAreaMult();
      const dmg = 42 * this.getMight('fire');
      this.spawnRingBurst(e.x, e.y, '#f97316', boomR, 5);
      this.forEachEnemyNear(e.x, e.y, boomR, (other) => {
        if (other.id === e.id) return;
        const dx = other.x - e.x;
        const dy = other.y - e.y;
        const lim = boomR + other.radius;
        if (dx * dx + dy * dy <= lim * lim) {
          other.burnTimer = Math.max(other.burnTimer, 2.5);
          other.burnDps = Math.max(other.burnDps, e.burnDps || 14);
          this.damageEnemyRaw(other, dmg, 'res_fire_boom', '#fb923c');
        }
      });
      this.chainDepth--;
    }

    const burstColor = e.isBoss ? '#fbbf24' : e.isElite ? '#f59e0b' : e.type === 'bomber' ? '#fb923c' : '#c084fc';
    const fxScale = this.saveData.fxLevel === 'minimal' ? 0.25 : this.saveData.fxLevel === 'medium' ? 0.55 : 1;
    const count = Math.max(1, Math.round((e.isBoss ? 24 : e.isElite ? 10 : 4) * fxScale));
    for (let k = 0; k < count; k++) {
      if (this.particles.length >= 120) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * (e.isBoss ? 250 : 120);
      this.particles.push({
        x: e.x,
        y: e.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: e.isBoss ? 6.5 : 4,
        life: 0.38,
        maxLife: 0.38,
        color: burstColor,
        glow: e.isBoss,
        drag: 3,
      });
    }

    if (e.isBoss) {
      this.addShake(8);
      this.sound.playChest();
      this.spawnPickup('chest', e.x, e.y, 1);
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI * 2) / 10;
        this.spawnPickup('xp_epic', e.x + Math.cos(a) * 42, e.y + Math.sin(a) * 42, 26);
      }
      this.showBanner(`⚔ 击杀首领 ${e.bossName}！拾取鎏金宝箱！`, 4.0);
      const anyOtherBoss = this.enemies.some((other) => other.isBoss && !other.dead && other.id !== e.id);
      if (!anyOtherBoss) {
        this.sound.playBGMTrack(this.stageId);
      }
      if (
        e.type === 'boss_abyss' ||
        e.type === 'boss_sargeras' ||
        e.type === 'boss_freya' ||
        e.type === 'boss_nzoth'
      ) {
        if (this.victoryTimeout !== null) clearTimeout(this.victoryTimeout);
        this.victoryTimeout = window.setTimeout(() => {
          this.victoryTimeout = null;
          if (this.running) this.finishRun(true);
        }, 1200);
      }
    } else if (e.isElite) {
      this.spawnPickup('xp_large', e.x, e.y, e.xpValue);
      this.spawnPickup('gold', e.x + 14, e.y - 10, 18);
      if (this.eliteChestCooldown <= 0 && Math.random() < 0.08) {
        let chestsOnGround = 0;
        for (let ci = 0; ci < this.pickups.length; ci++) {
          if (this.pickups[ci].type === 'chest') chestsOnGround++;
        }
        if (chestsOnGround < 3) {
          this.eliteChestCooldown = 75;
          this.spawnPickup('chest', e.x - 14, e.y + 8, 1);
        }
      }
    } else {
      const xpType: PickupType =
        e.xpValue >= 15 ? 'xp_large' : e.xpValue >= 8 ? 'xp_medium' : 'xp_small';
      this.spawnPickup(xpType, e.x, e.y, e.xpValue);
      if (Math.random() < 0.06) {
        this.spawnPickup('gold', e.x + 8, e.y + 8, 6);
      }
    }
  }

  private cleanupDeadEntities(): void {
    if (this.enemies.some((e) => e.dead)) {
      this.enemies = this.enemies.filter((e) => !e.dead);
    }
    if (this.braziers.some((b) => b.dead)) {
      this.braziers = this.braziers.filter((b) => !b.dead);
    }
    if (this.voidPortals.some((v) => v.dead)) {
      this.voidPortals = this.voidPortals.filter((v) => !v.dead);
    }
  }

  private damageVoidPortal(vp: VoidPortal, dmg: number): void {
    if (!vp || vp.dead || vp.hp <= 0) return;
    vp.hp -= dmg;
    vp.hitFlash = 0.14;
    if (vp.hp <= 0) {
      vp.hp = 0;
      vp.dead = true;
      this.sound.playExplosion();
      this.spawnRingBurst(vp.x, vp.y, '#c084fc', 120, 14);
      this.addFloatingText(vp.x, vp.y - 26, '✦ 裂隙摧毁！', '#e879f9', 18, true, true);
      this.spawnPickup('xp_epic', vp.x, vp.y, 35);
      this.spawnPickup('gold', vp.x + 18, vp.y, 45);
      if (Math.random() < 0.45) this.spawnPickup('magnet', vp.x - 18, vp.y, 1);
    }
  }

  private damageBrazier(b: Brazier, dmg: number): void {
    if (!b || b.dead || b.hp <= 0) return;
    b.hp -= dmg;
    b.hitFlash = 0.14;
    if (b.hp <= 0) {
      b.hp = 0;
      b.dead = true;
      this.spawnRingBurst(b.x, b.y, '#fb923c', 40, 6);
      const r = Math.random();
      if (r < 0.34) this.spawnPickup('meat', b.x, b.y, 35);
      else if (r < 0.56) this.spawnPickup('gold', b.x, b.y, 24);
      else if (r < 0.74) this.spawnPickup('magnet', b.x, b.y, 1);
      else if (r < 0.88) this.spawnPickup('freeze', b.x, b.y, 1);
      else this.spawnPickup('bomb', b.x, b.y, 1);
    }
  }

  private spawnProjectile(p: Omit<Projectile, 'id' | 'hitSet' | 'maxLife' | 'isCrit' | 'trail'>): void {
    if (this.projectiles.length > 240) return;
    this.projectiles.push({
      ...p,
      id: this.nextId++,
      isCrit: false,
      hitSet: new Set<number>(),
      maxLife: p.life,
      trail: [{ x: p.x, y: p.y }],
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.isTornado) {
        const target = this.findNearestEnemy(p.x, p.y, 480);
        if (target) {
          const a = Math.atan2(target.y - p.y, target.x - p.x);
          p.vx += Math.cos(a) * 180 * dt;
          p.vy += Math.sin(a) * 180 * dt;
          const spd = Math.hypot(p.vx, p.vy) || 1;
          const maxSpd = p.evolved ? 220 : 180;
          if (spd > maxSpd) {
            p.vx = (p.vx / spd) * maxSpd;
            p.vy = (p.vy / spd) * maxSpd;
          }
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        p.tornadoTick = (p.tornadoTick || 0) - dt;
        const doTick = p.tornadoTick <= 0;
        if (doTick) p.tornadoTick = p.evolved ? 0.24 : 0.32;

        const pullR = p.radius * 2.05;
        this.forEachEnemyNear(p.x, p.y, pullR, (e) => {
          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const dSq = dx * dx + dy * dy;
          const hitLim = p.radius + e.radius;
          if (dSq < pullR * pullR || dSq <= hitLim * hitLim) {
            const d = Math.sqrt(dSq) || 1;
            if (d < pullR && !e.isBoss && e.type !== 'shielder') {
              e.x += (dx / d) * 130 * dt;
              e.y += (dy / d) * 130 * dt;
            }
            if (d <= hitLim && doTick) {
              const tElem: ElementType = p.isDualFireLightning
                ? Math.floor(this.time * 4 + e.id) % 2 === 0
                  ? 'fire'
                  : 'lightning'
                : 'lightning';
              this.damageEnemy(e, p.damage, p.weaponId, 18, tElem);
            }
          }
        });
        continue;
      }

      if (p.isTeslaOrb) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.teslaTick = (p.teslaTick || 0) - dt;
        if (p.teslaTick <= 0) {
          p.teslaTick = p.evolved ? 0.22 : 0.28;
          const zapR = (p.evolved ? 260 : 215) * this.getAreaMult();
          let zaps = 0;
          const maxZaps = p.evolved ? 6 : 4;
          this.forEachEnemyNear(p.x, p.y, zapR, (e) => {
            if (zaps >= maxZaps) return true;
            const dx = e.x - p.x;
            const dy = e.y - p.y;
            if (dx * dx + dy * dy <= zapR * zapR) {
              zaps++;
              if (this.lightnings.length < 22) {
                this.spawnLightning(p.x, p.y, e.x, e.y, p.color, 2.2);
              }
              this.damageEnemy(e, p.damage, p.weaponId, 15, 'lightning');
            }
          });
        }
        continue;
      }

      if (p.boomerang) {
        const elapsed = p.maxLife - p.life;
        if (elapsed > 0.55) {
          const dx = this.player.x - p.x;
          const dy = this.player.y - p.y;
          const d = Math.hypot(dx, dy) || 1;
          p.vx += (dx / d) * 1400 * dt;
          p.vy += (dy / d) * 1400 * dt;
          const spd = Math.hypot(p.vx, p.vy);
          if (spd > 680) {
            p.vx = (p.vx / spd) * 680;
            p.vy = (p.vy / spd) * 680;
          }
          if (elapsed > 0.9 && d < 32) {
            this.projectiles.splice(i, 1);
            continue;
          }
        }
      }

      if (p.homing) {
        const target = this.findNearestEnemy(p.x, p.y, 460, p.hitSet);
        if (target) {
          const desired = Math.atan2(target.y - p.y, target.x - p.x);
          const cur = Math.atan2(p.vy, p.vx);
          const speed = Math.hypot(p.vx, p.vy);
          let diff = desired - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextA = cur + diff * Math.min(1, (p.homingStrength || 5) * dt);
          p.vx = Math.cos(nextA) * speed;
          p.vy = Math.sin(nextA) * speed;
          p.angle = nextA;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 4) p.trail.shift();

      if (p.fromEnemy) {
        if (Math.hypot(p.x - this.player.x, p.y - this.player.y) <= p.radius + 18) {
          this.damagePlayer(p.damage, false);
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      for (const b of this.braziers) {
        if (b.dead) continue;
        if (Math.hypot(b.x - p.x, b.y - p.y) <= p.radius + 16) {
          this.damageBrazier(b, p.damage);
        }
      }
      for (const vp of this.voidPortals) {
        if (vp.dead) continue;
        if (Math.hypot(vp.x - p.x, vp.y - p.y) <= p.radius + 32) {
          this.damageVoidPortal(vp, p.damage);
        }
      }

      let consumed = false;
      this.forEachEnemyNear(p.x, p.y, p.radius, (e) => {
        if (p.hitSet.has(e.id)) return;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const lim = p.radius + e.radius;
        if (dx * dx + dy * dy <= lim * lim) {
          p.hitSet.add(e.id);
          const sourceKey =
            p.weaponId === 'ult_arrow' || p.weaponId === 'counter_arrow' ? 'arrow_volley' : p.weaponId;
          const elem: ElementType = p.element || 'arcane';
          this.damageEnemy(e, p.damage, sourceKey, p.weaponId === 'arrow_volley' ? 65 : 90, elem);

          // Plague Swarm splits into a fresh parasite when killing a target!
          if (p.isSwarm && e.dead && this.projectiles.length < 210) {
            const na = p.angle + (Math.random() - 0.5) * 1.4;
            this.spawnProjectile({
              weaponId: p.weaponId,
              x: e.x,
              y: e.y,
              vx: Math.cos(na) * 520,
              vy: Math.sin(na) * 520,
              radius: p.radius * 0.9,
              damage: p.damage * 0.85,
              pierce: 1,
              life: 1.5,
              color: p.color,
              glowColor: p.glowColor,
              element: 'poison',
              homing: true,
              homingStrength: 9,
              angle: na,
            });
          }

          if (p.explodeRadius && p.explodeRadius > 0) {
            const expR = p.explodeRadius;
            this.spawnRingBurst(p.x, p.y, p.color, expR, 6);
            this.forEachEnemyNear(p.x, p.y, expR, (other) => {
              if (other.id === e.id) return;
              const odx = other.x - p.x;
              const ody = other.y - p.y;
              const olim = expR + other.radius;
              if (odx * odx + ody * ody <= olim * olim) {
                this.damageEnemy(other, p.damage * 0.55, sourceKey, 40, elem);
              }
            });
          }

          // Blizzard Orb bounce toward next nearby enemy!
          if (p.bouncesLeft && p.bouncesLeft > 0) {
            p.bouncesLeft--;
            const next = this.findNearestEnemy(p.x, p.y, 340, p.hitSet);
            if (next) {
              const spd = Math.hypot(p.vx, p.vy) || 440;
              const na = Math.atan2(next.y - p.y, next.x - p.x);
              p.vx = Math.cos(na) * spd;
              p.vy = Math.sin(na) * spd;
              p.angle = na;
            } else {
              p.vx = -p.vx;
              p.vy = -p.vy;
              p.hitSet.clear();
              p.hitSet.add(e.id);
            }
            return true;
          }

          if (p.splitOnHit && p.hitSet.size === 1) {
            for (const delta of [-0.36, 0.36]) {
              const a = p.angle + delta;
              this.spawnProjectile({
                weaponId: 'arrow_volley',
                x: p.x,
                y: p.y,
                vx: Math.cos(a) * 620,
                vy: Math.sin(a) * 620,
                radius: 7,
                damage: p.damage * 0.55,
                pierce: 1,
                life: 0.48,
                color: '#bef264',
                glowColor: '#34d399',
                element: 'poison',
                homing: true,
                homingStrength: 7,
                angle: a,
              });
            }
          }

          if (p.pierce <= 0) {
            consumed = true;
            return true;
          } else {
            p.pierce--;
          }
        }
      });
      if (consumed) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateZones(dt: number): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt;
      if (z.kind === 'boss_telegraph') {
        if (z.life <= 0) {
          this.sound.playExplosion();
          this.addShake(5);
          this.spawnRingBurst(z.x, z.y, '#f43f5e', z.radius, 10);
          if (Math.hypot(this.player.x - z.x, this.player.y - z.y) <= z.radius + 14) {
            this.damagePlayer(z.damage, false);
          }
          this.zones.splice(i, 1);
        }
        continue;
      }

      if (z.kind === 'lava_geyser_warn') {
        if (z.life <= 0) {
          this.sound.playExplosion();
          this.spawnRingBurst(z.x, z.y, '#f97316', z.radius, 8);
          z.kind = 'lava_geyser_active';
          z.life = 3.2;
          z.maxLife = 3.2;
          z.tickInterval = 0.45;
          z.tickTimer = 0.05;
        }
        continue;
      }

      if (z.kind === 'lava_geyser_active') {
        z.tickTimer -= dt;
        if (z.tickTimer <= 0) {
          z.tickTimer = z.tickInterval;
          if (Math.hypot(this.player.x - z.x, this.player.y - z.y) <= z.radius) {
            this.damagePlayer(z.damage * 0.65, true);
          }
          this.forEachEnemyNear(z.x, z.y, z.radius, (e) => {
            const dx = e.x - z.x;
            const dy = e.y - z.y;
            const lim = z.radius + e.radius;
            if (dx * dx + dy * dy <= lim * lim) {
              this.damageEnemy(e, z.damage * 1.3, 'lava_geyser', 0, 'fire');
            }
          });
        }
        if (z.life <= 0) this.zones.splice(i, 1);
        continue;
      }

      if (z.kind === 'blizzard_zone') {
        z.tickTimer -= dt;
        if (z.tickTimer <= 0) {
          z.tickTimer = z.tickInterval;
          this.forEachEnemyNear(z.x, z.y, z.radius, (e) => {
            const dx = e.x - z.x;
            const dy = e.y - z.y;
            if (dx * dx + dy * dy <= z.radius * z.radius) {
              e.freezeTimer = Math.max(e.freezeTimer, e.isBoss ? 0.35 : 0.9);
            }
          });
        }
        if (z.life <= 0) this.zones.splice(i, 1);
        continue;
      }

      if (z.kind === 'void_well') {
        const pullR = z.radius * 1.45;
        const pullSpd = z.pullStrength || 180;
        this.forEachEnemyNear(z.x, z.y, pullR, (e) => {
          if (e.isBoss) return;
          const dx = z.x - e.x;
          const dy = z.y - e.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 16 && dSq <= pullR * pullR) {
            const d = Math.sqrt(dSq) || 1;
            e.x += (dx / d) * pullSpd * dt;
            e.y += (dy / d) * pullSpd * dt;
          }
        });
      }

      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = z.tickInterval;
        const elem: ElementType =
          z.kind === 'magma' ? 'fire' : z.kind === 'poison_pool' ? 'poison' : 'arcane';
        this.forEachEnemyNear(z.x, z.y, z.radius, (e) => {
          const dx = e.x - z.x;
          const dy = e.y - z.y;
          const lim = z.radius + e.radius;
          if (dx * dx + dy * dy <= lim * lim) {
            this.damageEnemy(e, z.damage, z.weaponId || 'inferno_meteor', z.kind === 'void_well' ? 0 : 10, elem);
          }
        });
      }
      if (z.life <= 0) {
        this.zones.splice(i, 1);
      }
    }
  }

  private spawnPickup(type: PickupType, x: number, y: number, value: number): void {
    const bound = STAGES[this.stageId].arenaHalfSize - 28;
    const cx = Math.max(-bound, Math.min(bound, x));
    const cy = Math.max(-bound, Math.min(bound, y));
    if (type.startsWith('xp_') && this.pickups.length > 260) {
      for (const p of this.pickups) {
        if (p.type.startsWith('xp_') && Math.hypot(p.x - cx, p.y - cy) < 85) {
          p.value += value;
          if (p.value >= 20) p.type = 'xp_epic';
          else if (p.value >= 12) p.type = 'xp_large';
          return;
        }
      }
    }
    this.pickups.push({
      id: this.nextId++,
      type,
      x: cx,
      y: cy,
      value,
      magnetized: false,
      bobOffset: Math.random() * Math.PI * 2,
      life: type === 'meat' ? 180 : 90,
    });
  }

  private updatePickups(dt: number): void {
    const pickR = this.getPickupRadius();
    const isFullHp = this.player.hp >= this.player.maxHp - 0.5;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt;
      if (p.life <= 0 && p.type !== 'chest') {
        this.pickups.splice(i, 1);
        continue;
      }

      // Full-HP protection: NEVER magnetize or consume health potions when HP is full!
      if (p.type === 'meat' && isFullHp) {
        p.magnetized = false;
        continue;
      }

      const dx = this.player.x - p.x;
      const dy = this.player.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;

      const attractR = p.type === 'chest' ? 46 : pickR;
      if (dist < attractR) p.magnetized = true;

      if (p.magnetized) {
        const pullSpeed = p.type === 'chest' ? 640 : 660;
        p.x += (dx / dist) * pullSpeed * dt;
        p.y += (dy / dist) * pullSpeed * dt;
      }

      if (dist < 28) {
        this.pickups.splice(i, 1);
        this.collectPickup(p);
        if (this.paused || !this.running) break;
      }
    }
  }

  private collectPickup(p: Pickup): void {
    const xpMult =
      getGameConfig().economy.xpGainMult *
      (1 + this.saveData.upgrades.greed * 0.1 + this.player.passives.soul_siphon * 0.14) *
      (this.hasRelic('greed_pact') ? 1.35 : 1);
    if (p.type.startsWith('xp_')) {
      this.sound.playXpGem();
      this.player.xp += p.value * xpMult;
      while (this.player.xp >= this.player.xpToNext) {
        this.player.xp -= this.player.xpToNext;
        this.player.level++;
        this.player.xpToNext = Math.round(
          32 + this.player.level * 22 + Math.pow(this.player.level, 1.25) * 4.2
        );
        this.pendingUpgradeCount++;
      }
      if (this.pendingUpgradeCount > 0 && !this.paused) {
        this.triggerNextLevelUp();
      }
    } else if (p.type === 'gold') {
      this.sound.playXpGem();
      this.addRunGold(p.value, true);
    } else if (p.type === 'meat') {
      this.sound.playLevelUp();
      const heal = Math.round(this.player.maxHp * 0.34);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
      this.addFloatingText(this.player.x, this.player.y - 34, `+${heal} 生命`, '#4ade80', 18, true, true);
    } else if (p.type === 'magnet') {
      this.sound.playUltimate();
      this.addFloatingText(this.player.x, this.player.y - 38, '✦ 全图磁吸（含宝箱）！', '#38bdf8', 18, true, true);
      for (const pk of this.pickups) {
        // Pull XP, Gold & Chests — NEVER pull health potions!
        if (pk.type.startsWith('xp_') || pk.type === 'gold' || pk.type === 'chest') pk.magnetized = true;
      }
    } else if (p.type === 'freeze') {
      this.sound.playThunder();
      this.freezeFlash = 1.0;
      this.addFloatingText(this.player.x, this.player.y - 38, '❄ 极寒冻结！', '#67e8f9', 18, true, true);
      for (const e of this.enemies) {
        if (e.dead) continue;
        e.freezeTimer = e.isBoss ? 2.4 : 5.8;
      }
    } else if (p.type === 'bomb') {
      this.sound.playExplosion();
      this.addShake(8);
      this.spawnRingBurst(this.player.x, this.player.y, '#fb923c', 460, 22);
      this.addFloatingText(this.player.x, this.player.y - 38, '☄ 暗焰清屏爆破！', '#fb923c', 20, true, true);
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - this.player.x, e.y - this.player.y) < 580) {
          this.damageEnemy(e, e.isBoss ? 560 : 9999, 'bomb', 0, 'fire');
        }
      }
    } else if (p.type === 'chest') {
      this.openBossChest();
    }
  }

  private performFusion(fId: FusionId): void {
    const fdef = FUSIONS[fId];
    const [ing1, ing2] = fdef.ingredients;
    this.player.weapons[ing1] = 0;
    this.player.weapons[ing2] = 0;
    this.player.bannedIds.add(ing1);
    this.player.bannedIds.add(ing2);
    this.player.fusions[fId] = 1;
    this.player.fusionCooldowns[fId] = 0.05;
    this.refreshElementCounts();
    this.spawnRingBurst(this.player.x, this.player.y, fdef.color, 260, 22);
    this.addShake(6);
    this.showBanner(`★ 三阶神武融合：${fdef.name}！（腾出 1 个新武器槽）`, 4.0);
  }

  private openBossChest(): void {
    const rawBonus = 95 + this.player.level * 6;

    // 0. Priority #1: Check for Tier-3 Dual-Element Fusion!
    for (const fId of ALL_FUSION_IDS) {
      const fdef = FUSIONS[fId];
      if (
        this.player.fusions[fId] === 0 &&
        this.player.weapons[fdef.ingredients[0]] >= 6 &&
        this.player.weapons[fdef.ingredients[1]] >= 6
      ) {
        this.paused = true;
        this.sound.playChest();
        const gained = this.addRunGold(rawBonus, false);
        this.performFusion(fId);
        this.callbacks.onChestOpened(
          `三阶神武融合 · ${fdef.name}`,
          fdef.shortDesc,
          fdef.icon,
          gained,
          fdef.color,
          false
        );
        return;
      }
    }

    // 1. Check for Evolution (COMPLETELY DECOUPLED: any Lv.5 weapon evolves directly!)
    for (const wId of ALL_WEAPON_IDS) {
      const def = WEAPONS[wId];
      if (this.player.weapons[wId] === 5) {
        this.paused = true;
        this.sound.playChest();
        const gained = this.addRunGold(rawBonus, false);
        this.player.weapons[wId] = 6;
        this.refreshElementCounts();
        this.callbacks.onChestOpened(
          `超武觉醒 · ${def.evolvedName}`,
          def.evolvedDesc,
          def.icon,
          gained,
          '#fbbf24',
          false
        );
        return;
      }
    }

    // 2. Check for upgradable weapon
    const upgradable = ALL_WEAPON_IDS.filter((w) => this.player.weapons[w] > 0 && this.player.weapons[w] < 5);
    if (upgradable.length > 0) {
      this.paused = true;
      this.sound.playChest();
      const gained = this.addRunGold(rawBonus, false);
      const pick = upgradable[Math.floor(Math.random() * upgradable.length)];
      this.player.weapons[pick]++;
      this.refreshElementCounts();
      const def = WEAPONS[pick];
      const lv = this.player.weapons[pick];
      this.callbacks.onChestOpened(
        `${def.name} 升至 Lv.${lv}`,
        def.levelDescs[lv - 1],
        def.icon,
        gained,
        def.color,
        false
      );
      return;
    }

    // 3. All skills maxed -> Abyssal Gold Jackpot (supports Auto-Absorb without popup!)
    this.sound.playChest();
    this.player.hp = this.player.maxHp;
    const gained = this.addRunGold(rawBonus + 120, false);

    if (this.saveData.autoMaxChest) {
      this.spawnRingBurst(this.player.x, this.player.y, '#fbbf24', 170, 12);
      this.addFloatingText(
        this.player.x,
        this.player.y - 46,
        `♛ 自动深渊鎏金秘宝：满血 +${gained}金`,
        '#fef08a',
        18,
        true,
        true
      );
      this.emitHUD();
      return;
    }

    this.paused = true;
    this.callbacks.onChestOpened(
      '深渊鎏金秘宝',
      '生命值完全恢复，并获得深渊金币赏赐！',
      '♛',
      gained,
      '#fbbf24',
      true
    );
  }

  private triggerNextLevelUp(): void {
    while (this.pendingUpgradeCount > 0) {
      this.pendingUpgradeCount--;
      const { choices, allMaxed } = this.generateUpgradeChoices();

      // Auto Limit Break (Scheme B) when all skills are maxed and autoLimitBreak is toggled ON!
      if (allMaxed && choices[0]?.kind === 'limit_break' && this.saveData.autoLimitBreak) {
        const pick = choices[Math.floor(Math.random() * choices.length)];
        this.player.limitBreaks[pick.id] = (this.player.limitBreaks[pick.id] || 0) + 1;
        this.sound.playXpGem();
        this.addFloatingText(
          this.player.x,
          this.player.y - 42,
          `✦ 自动极限精炼：${pick.title} +${this.player.limitBreaks[pick.id]}`,
          '#fde047',
          16,
          true,
          true
        );
        continue;
      }

      // Auto Blood Blessing when all skills are maxed!
      if (allMaxed && choices[0]?.kind === 'heal_gold' && this.saveData.autoBloodBlessing) {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.player.maxHp * 0.4);
        const gained = this.addRunGold(80, false);
        this.sound.playXpGem();
        this.addFloatingText(
          this.player.x,
          this.player.y - 40,
          `✦ 自动血月赐福：回血 +${gained}金`,
          '#fde047',
          16,
          true,
          true
        );
        continue;
      }

      this.paused = true;
      this.sound.playLevelUp();
      this.callbacks.onLevelUp(
        choices,
        this.player.level,
        this.player.rerollsLeft,
        this.player.banishesLeft,
        allMaxed
      );
      return;
    }
    this.emitHUD();
  }

  public rerollLevelUp(): { choices: UpgradeChoice[]; allMaxed: boolean } | null {
    if (this.player.rerollsLeft <= 0) return null;
    this.player.rerollsLeft--;
    this.sound.playClick();
    return this.generateUpgradeChoices();
  }

  public banishUpgradeChoice(choice: UpgradeChoice): { choices: UpgradeChoice[]; allMaxed: boolean } | null {
    if (this.player.banishesLeft <= 0) return null;
    if (choice.kind === 'heal_gold' || choice.isEvolution || choice.isFusion || choice.isLimitBreak) return null;
    this.player.banishesLeft--;
    this.player.bannedIds.add(choice.id);
    this.sound.playClick();
    return this.generateUpgradeChoices();
  }

  private generateUpgradeChoices(): { choices: UpgradeChoice[]; allMaxed: boolean } {
    const choiceCount = (this.player.charId === 'jiatao' ? 4 : 3) + (this.hasRelic('greed_pact') ? 1 : 0);
    const pool: UpgradeChoice[] = [];

    // 0. Tier-3 Dual-Element Fusions (Highest Priority!)
    for (const fId of ALL_FUSION_IDS) {
      const fdef = FUSIONS[fId];
      if (
        this.player.fusions[fId] === 0 &&
        this.player.weapons[fdef.ingredients[0]] >= 6 &&
        this.player.weapons[fdef.ingredients[1]] >= 6
      ) {
        const w1 = WEAPONS[fdef.ingredients[0]].evolvedName;
        const w2 = WEAPONS[fdef.ingredients[1]].evolvedName;
        pool.push({
          kind: 'fusion',
          id: fId,
          title: fdef.name,
          subtitle: `🔥 三阶融合（${w1} + ${w2} · 腾出1槽！）`,
          description: fdef.shortDesc,
          icon: fdef.icon,
          color: fdef.color,
          levelLabel: '三阶神武',
          element: fdef.elements[0],
          isFusion: true,
        });
      }
    }

    // 1. Tier-2 Evolution (COMPLETELY DECOUPLED: Lv.5 directly evolves with zero passive requirement!)
    for (const wId of ALL_WEAPON_IDS) {
      const def = WEAPONS[wId];
      if (this.player.weapons[wId] === 5) {
        const el = ELEMENTS[def.element];
        pool.push({
          kind: 'evolve',
          id: wId,
          title: def.evolvedName,
          subtitle: `★ 超武觉醒 [${el.icon}${el.name}]（${def.name} 满级直进二阶！）`,
          description: def.evolvedDesc,
          icon: def.icon,
          color: '#fbbf24',
          levelLabel: '超武觉醒',
          element: def.element,
          isEvolution: true,
        });
      }
    }

    const ownedWeapons =
      ALL_WEAPON_IDS.filter((w) => this.player.weapons[w] > 0).length +
      ALL_FUSION_IDS.filter((f) => this.player.fusions[f] > 0).length;
    const ownedPassives = ALL_PASSIVE_IDS.filter((p) => this.player.passives[p] > 0).length;
    const ec = this.getElementCounts();

    for (const wId of ALL_WEAPON_IDS) {
      if (this.player.bannedIds.has(wId)) continue;
      const lv = this.player.weapons[wId];
      const def = WEAPONS[wId];
      const el = ELEMENTS[def.element];
      const partnerFusion = ALL_FUSION_IDS.find((fid) => FUSIONS[fid].ingredients.includes(wId));
      const fusionHint = partnerFusion ? ` · 三阶：${FUSIONS[partnerFusion].name}` : '';
      if (lv > 0 && lv < 5) {
        pool.push({
          kind: 'weapon',
          id: wId,
          title: def.name,
          subtitle: `[${el.icon}${el.name}] Lv.5 直进二阶${fusionHint}`,
          description: def.levelDescs[lv],
          icon: def.icon,
          color: def.color,
          levelLabel: `Lv.${lv} → Lv.${lv + 1}`,
          element: def.element,
        });
      } else if (lv === 0 && ownedWeapons < 6) {
        const nextCount = ec[def.element] + 1;
        const resHint =
          nextCount === 2 ? `（可激活 2${el.name} 共鸣！）` : nextCount === 3 ? `（可激活 3${el.name} 满共鸣！）` : '';
        pool.push({
          kind: 'weapon',
          id: wId,
          title: def.name,
          subtitle: `[${el.icon}${el.name}]${fusionHint} ${resHint}`,
          description: def.levelDescs[0],
          icon: def.icon,
          color: def.color,
          levelLabel: '新武器',
          element: def.element,
          isNew: true,
        });
      }
    }

    for (const pId of ALL_PASSIVE_IDS) {
      if (this.player.bannedIds.has(pId)) continue;
      const lv = this.player.passives[pId];
      const def = PASSIVES[pId];
      if (lv < def.maxLevel && (lv > 0 || ownedPassives < 6)) {
        const catTag =
          def.category === 'defense' ? '防御秘宝' : def.category === 'mechanic' ? '机制秘宝' : '觉醒秘宝';
        pool.push({
          kind: 'passive',
          id: pId,
          title: def.name,
          subtitle: lv === 0 ? `新${catTag}` : `${catTag}强化`,
          description: `${def.perLevelDesc} · ${def.shortDesc}`,
          icon: def.icon,
          color: def.color,
          levelLabel: lv === 0 ? '新秘宝' : `Lv.${lv} → Lv.${lv + 1}`,
          isNew: lv === 0,
        });
      }
    }

    const allMaxed = pool.length === 0;
    const fusions = pool.filter((c) => c.isFusion);
    const evolutions = pool.filter((c) => c.isEvolution);
    const others = pool.filter((c) => !c.isFusion && !c.isEvolution).sort(() => Math.random() - 0.5);
    const picked = [...fusions, ...evolutions, ...others].slice(0, choiceCount);

    // Scheme B: Limit Break (超武极限精炼) when all regular weapons/passives are maxed!
    if (allMaxed) {
      const lbCandidates: UpgradeChoice[] = [];
      for (const fId of ALL_FUSION_IDS) {
        if (this.player.fusions[fId] > 0) {
          const fdef = FUSIONS[fId];
          const cur = this.player.limitBreaks[fId] || 0;
          lbCandidates.push({
            kind: 'limit_break',
            id: fId,
            title: fdef.name,
            subtitle: '★ 三阶神武 · 极限精炼（无限微幅成长）',
            description: '该武器伤害 +6%、全局元素反应增幅 +4%、全局技能范围 +1.5%（零额外卡顿！）',
            icon: fdef.icon,
            color: fdef.color,
            levelLabel: `精炼 +${cur + 1}`,
            element: fdef.elements[0],
            isLimitBreak: true,
          });
        }
      }
      for (const wId of ALL_WEAPON_IDS) {
        if (this.player.weapons[wId] >= 6) {
          const def = WEAPONS[wId];
          const cur = this.player.limitBreaks[wId] || 0;
          lbCandidates.push({
            kind: 'limit_break',
            id: wId,
            title: def.evolvedName,
            subtitle: '★ 二阶超武 · 极限精炼（无限微幅成长）',
            description: '该超武伤害 +6%、全局元素反应增幅 +4%、全局技能范围 +1.5%（零额外卡顿！）',
            icon: def.icon,
            color: '#fbbf24',
            levelLabel: `精炼 +${cur + 1}`,
            element: def.element,
            isLimitBreak: true,
          });
        }
      }
      const shuffledLb = lbCandidates.sort(() => Math.random() - 0.5).slice(0, choiceCount);
      for (const item of shuffledLb) picked.push(item);
    }

    while (picked.length < choiceCount) {
      picked.push({
        kind: 'heal_gold',
        id: 'heal_gold',
        title: '血月赐福',
        subtitle: '满级补给',
        description: '立即恢复 40% 最大生命值，并获得深渊金币赏赐。',
        icon: '✦',
        color: '#fbbf24',
        levelLabel: '赐福',
      });
    }
    return { choices: picked, allMaxed };
  }

  public applyUpgradeChoice(choice: UpgradeChoice): void {
    this.sound.playClick();
    if (choice.kind === 'fusion') {
      this.performFusion(choice.id as FusionId);
    } else if (choice.kind === 'limit_break') {
      this.player.limitBreaks[choice.id] = (this.player.limitBreaks[choice.id] || 0) + 1;
      this.addFloatingText(
        this.player.x,
        this.player.y - 40,
        `✦ ${choice.title} 精炼 +${this.player.limitBreaks[choice.id]}`,
        '#fde047',
        16,
        true,
        true
      );
    } else if (choice.kind === 'evolve') {
      this.player.weapons[choice.id as WeaponId] = 6;
      this.refreshElementCounts();
      this.spawnRingBurst(this.player.x, this.player.y, '#fbbf24', 220, 18);
      this.showBanner(`★ 超武觉醒：${choice.title}！！`, 3.2);
    } else if (choice.kind === 'weapon') {
      const id = choice.id as WeaponId;
      const wasZero = this.player.weapons[id] === 0;
      this.player.weapons[id] = Math.min(5, this.player.weapons[id] + 1);
      this.refreshElementCounts();
      this.player.weaponCooldowns[id] = 0.05;
      if (wasZero) {
        const el = WEAPONS[id].element;
        const cnt = this.getElementCounts()[el];
        if (cnt === 2 || cnt === 3) {
          this.showBanner(`✦ 元素共鸣激活：${cnt}${ELEMENTS[el].name}！`, 3.2);
        }
      }
    } else if (choice.kind === 'passive') {
      const id = choice.id as PassiveId;
      this.player.passives[id] = Math.min(PASSIVES[id].maxLevel, this.player.passives[id] + 1);
      if (id === 'titan_heart') {
        this.player.maxHp += 32;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 32);
      } else if (id === 'mithril_plate') {
        this.player.maxHp += 15;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
      } else if (id === 'void_barrier') {
        if (!this.hasRelic('blood_frenzy')) {
          this.player.maxShield += 28;
          this.player.shield = Math.min(this.player.maxShield, this.player.shield + 28);
        }
      } else if (id === 'soul_siphon') {
        this.siphonTimer = Math.min(this.siphonTimer, 4.0);
      }
    } else {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.player.maxHp * 0.4);
      this.addRunGold(80, true);
    }

    if (this.pendingUpgradeCount > 0) {
      this.triggerNextLevelUp();
    } else {
      this.setPaused(false);
      this.emitHUD();
    }
  }

  private updateEffects(dt: number): void {
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }
    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      this.lightnings[i].life -= dt;
      if (this.lightnings[i].life <= 0) this.lightnings.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.drag) {
        p.vx *= Math.max(0, 1 - p.drag * dt);
        p.vy *= Math.max(0, 1 - p.drag * dt);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      t.y += t.vy * dt;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
    for (const b of this.braziers) {
      if (b.hitFlash > 0) b.hitFlash -= dt;
    }
  }

  private spawnLightning(x1: number, y1: number, x2: number, y2: number, color: string, width: number): void {
    if (this.lightnings.length > 24) return;
    const pts = [{ x: x1, y: y1 }];
    const segments = 5;
    for (let i = 1; i < segments; i++) {
      const t = i / segments;
      pts.push({
        x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * 30,
        y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * 18,
      });
    }
    pts.push({ x: x2, y: y2 });
    this.lightnings.push({ points: pts, life: 0.2, maxLife: 0.2, color, width });
  }

  private spawnRingBurst(x: number, y: number, color: string, radius: number, count: number): void {
    // Anti-glare throttling: avoid stacking blinding overlapping rings
    const now = this.time;
    const fx = this.saveData.fxLevel || 'medium';
    if (now - this.lastRingBurstTime > (fx === 'minimal' ? 0.14 : 0.05) && this.particles.length < 120) {
      this.lastRingBurstTime = now;
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        size: radius * 0.6,
        life: 0.28,
        maxLife: 0.28,
        color,
        glow: fx === 'high',
        shape: 'ring',
      });
    }
    const mult = fx === 'minimal' ? 0.25 : fx === 'medium' ? 0.55 : 1;
    const actualCount = Math.round(count * mult);
    for (let i = 0; i < actualCount; i++) {
      if (this.particles.length >= 120) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 3 + Math.random() * 3.5,
        life: 0.32,
        maxLife: 0.32,
        color,
        glow: fx === 'high',
        drag: 3.5,
        shape: 'diamond',
      });
    }
  }

  private addFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    size: number,
    bold = false,
    isImportant = false
  ): void {
    const mode = this.saveData.damageNumbers || 'all';
    if (mode === 'off' && !isImportant) return;
    if (mode === 'crits' && !isImportant) return;
    if (this.texts.length >= (isImportant ? 32 : 24)) return;
    this.texts.push({
      x,
      y,
      vy: -42,
      text,
      color,
      size,
      life: 0.68,
      maxLife: 0.68,
      bold,
      isImportant,
    });
  }

  private findNearestEnemy(x: number, y: number, maxRange: number, exclude?: Set<number>): Enemy | null {
    let best: Enemy | null = null;
    let bestDistSq = maxRange * maxRange;
    if (maxRange <= 560) {
      this.forEachEnemyNear(x, y, maxRange, (e) => {
        if (exclude && exclude.has(e.id)) return;
        const dx = e.x - x;
        const dy = e.y - y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = e;
        }
      });
      return best;
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e || e.dead || (exclude && exclude.has(e.id))) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = e;
      }
    }
    return best;
  }

  private findClosestEnemies(x: number, y: number, count: number, maxRange: number): Enemy[] {
    return this.enemies
      .filter((e) => !e.dead)
      .map((e) => ({ e, d: Math.hypot(e.x - x, e.y - y) }))
      .filter((item) => item.d <= maxRange)
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map((item) => item.e);
  }

  private pickRandomVisibleEnemy(): Enemy | null {
    const visible = this.enemies.filter(
      (e) =>
        !e.dead &&
        Math.abs(e.x - this.player.x) < this.width * 0.48 &&
        Math.abs(e.y - this.player.y) < this.height * 0.48
    );
    if (visible.length === 0) return null;
    return visible[Math.floor(Math.random() * visible.length)];
  }

  private angleDiff(a: number, b: number): number {
    let diff = Math.abs(a - b) % (Math.PI * 2);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    return diff;
  }

  private finishRun(victory: boolean): void {
    this.running = false;
    this.paused = true;
    this.sound.stopBGM();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const rawKillBonus = this.player.kills * 0.25;
    const rawVictoryBonus = victory ? 320 : 0;
    this.addRunGold(rawKillBonus + rawVictoryBonus, false);
    // Guarantee at least 1 gold if player killed >= 15 enemies so early runs never feel empty
    const goldEarned = Math.max(this.player.kills >= 15 ? 1 : 0, this.player.gold);

    this.callbacks.onGameOver({
      victory,
      charId: this.player.charId,
      stageId: this.stageId,
      difficultyId: this.difficultyId,
      time: this.time,
      level: this.player.level,
      kills: this.player.kills,
      goldEarned,
      damageByWeapon: { ...this.player.damageByWeapon },
    });
  }

  private emitHUD(): void {
    const cfg = CHARACTERS[this.player.charId];
    const stage = STAGES[this.stageId];
    const diff = DIFFICULTIES[this.difficultyId];
    const phase = this.getCurrentPhase();
    const activeBoss = this.enemies.find((e) => e.isBoss && !e.dead);
    const fusionWeapons = ALL_FUSION_IDS.filter((id) => this.player.fusions[id] > 0).map((id) => {
      const fdef = FUSIONS[id];
      return {
        id,
        level: 7,
        evolved: true,
        isFusion: true,
        limitBreak: this.player.limitBreaks[id] || 0,
        icon: fdef.icon,
        name: fdef.name,
        color: fdef.color,
        element: fdef.elements[0],
      };
    });
    const baseWeapons = ALL_WEAPON_IDS.filter((id) => this.player.weapons[id] > 0).map((id) => {
      const lv = this.player.weapons[id];
      const def = WEAPONS[id];
      return {
        id,
        level: lv,
        evolved: lv >= 6,
        isFusion: false,
        limitBreak: this.player.limitBreaks[id] || 0,
        icon: def.icon,
        name: lv >= 6 ? def.evolvedName : def.name,
        color: lv >= 6 ? '#fbbf24' : def.color,
        element: def.element,
      };
    });
    const weapons = [...fusionWeapons, ...baseWeapons];
    const passives = ALL_PASSIVE_IDS.filter((id) => this.player.passives[id] > 0).map((id) => ({
      id,
      level: this.player.passives[id],
      icon: PASSIVES[id].icon,
      name: PASSIVES[id].name,
      color: PASSIVES[id].color,
    }));

    let mechanicLabel = '';
    let mechanicValue = 0;
    let mechanicMax = 100;
    let mechanicActive = false;
    let mechanicColor = cfg.accent;

    if (this.player.charId === 'jiatao') {
      const need = this.getStars() >= 3 ? 6 : 8;
      mechanicLabel = `✦ 星辰印记 ${this.player.jiataoMarks}/${need}`;
      mechanicValue = this.player.jiataoMarks;
      mechanicMax = need;
      mechanicActive = this.player.jiataoMarks >= need - 1;
      mechanicColor = '#38bdf8';
    } else if (this.player.charId === 'wangping') {
      mechanicActive = this.player.wangpingFrenzyTimer > 0;
      mechanicLabel = mechanicActive
        ? `🔥 嘴臭狂潮 ${this.player.wangpingFrenzyTimer.toFixed(1)}s`
        : `➶ 嚣张值 ${Math.round(this.player.wangpingSwagger)}%`;
      mechanicValue = this.player.wangpingSwagger;
      mechanicMax = 100;
      mechanicColor = mechanicActive ? '#fbbf24' : '#34d399';
    } else {
      mechanicActive = this.isHuangBerserk();
      mechanicLabel = mechanicActive
        ? `🔥 泰坦狂化·冲撞就绪 ${Math.round(this.player.huangRage)}%`
        : `⚔ 狂暴怒气 ${Math.round(this.player.huangRage)}%`;
      mechanicValue = this.player.huangRage;
      mechanicMax = 100;
      mechanicColor = mechanicActive ? '#ef4444' : '#f97316';
    }

    const affEl = ELEMENTS[cfg.affinity];
    this.callbacks.onHUDUpdate({
      time: this.time,
      durationSec: stage.durationSec,
      stageName: stage.name,
      difficultyName: diff.name,
      phaseLabel: phase.label,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      shield: this.player.shield,
      maxShield: this.player.maxShield,
      xp: this.player.xp,
      xpToNext: this.player.xpToNext,
      level: this.player.level,
      kills: this.player.kills,
      gold: this.player.gold,
      enemyCount: this.enemies.length,
      ultCooldown: this.player.ultTimer,
      ultMaxCooldown: cfg.ultCooldown,
      ultActive: this.player.ultActiveTimer > 0,
      ultName: cfg.ultName,
      mechanicLabel,
      mechanicValue,
      mechanicMax,
      mechanicActive,
      mechanicColor,
      affinityIcon: affEl.icon,
      affinityName: cfg.affinityName,
      affinityColor: affEl.color,
      elementCounts: { ...this.frameElementCounts },
      weapons,
      passives,
      activeRelics: this.player.activeRelics.map((rid) => ({
        id: rid,
        icon: RELICS[rid].icon,
        name: RELICS[rid].name,
        color: RELICS[rid].color,
      })),
      shrinesFound: this.relicShrines.filter((s) => s.collected).length,
      shrinesTotal: this.relicShrines.length,
      boss: activeBoss
        ? {
            name: activeBoss.bossName || '深渊首领',
            hp: activeBoss.hp,
            maxHp: activeBoss.maxHp,
            enraged: activeBoss.enraged,
          }
        : null,
      bannerText: this.bannerText,
      fps: this.currentFps,
      autoAim: this.autoAim,
      shakeLevel: this.saveData.shakeLevel || 'low',
      fxLevel: this.saveData.fxLevel || 'medium',
      qualityMode: this.saveData.qualityMode || 'high',
      damageNumbers: this.saveData.damageNumbers || 'all',
      autoBloodBlessing: this.saveData.autoBloodBlessing,
      autoMaxChest: this.saveData.autoMaxChest,
      autoLimitBreak: this.saveData.autoLimitBreak,
      rerollsLeft: this.player.rerollsLeft,
      banishesLeft: this.player.banishesLeft,
    });
  }

  private renderFrame(): void {
    const shakeX = this.shakeMag > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const shakeY = this.shakeMag > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    this.renderer.render(this.ctx, this.width, this.height, {
      time: this.time,
      stageId: this.stageId,
      fxLevel: this.saveData.fxLevel || 'medium',
      cameraX: this.cameraX,
      cameraY: this.cameraY,
      shakeX,
      shakeY,
      player: this.player,
      playerStars: this.getStars(),
      huangBerserk: this.isHuangBerserk(),
      enemies: this.enemies,
      projectiles: this.projectiles,
      beams: this.getActiveBeams(),
      slashes: this.slashes,
      zones: this.zones,
      lightnings: this.lightnings,
      particles: this.particles,
      texts: this.texts,
      pickups: this.pickups,
      braziers: this.braziers,
      relicShrines: this.relicShrines,
      voidPortals: this.voidPortals,
      arenaHalfSize: STAGES[this.stageId].arenaHalfSize,
      arenaBorderColor: STAGES[this.stageId].borderColor,
      orbitBlades: this.getOrbitBladePositions(),
      sanctumRadius: this.getSanctumRadius(),
      sanctumEvolved: this.player.weapons.crimson_sanctum >= 6 || this.player.fusions.fusion_void_tempest > 0,
      sanctumPulse: this.sanctumPulse,
      freezeFlash: this.freezeFlash,
      ultFlash: this.ultFlash,
      ultColor: this.ultColor,
    });
  }
}
