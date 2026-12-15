import { ENEMY_BASE_STATS } from './data';
import { CharacterId, EnemyType, ReactionId, StageId, WeaponId } from './types';

export interface PhaseMultiplierConfig {
  hpMult: number;
  damageMult: number;
  speedMult: number;
  spawnMult: number;
  knockbackResist: number; // 0..0.95
}

export interface CharacterCustomAsset {
  portrait: string;
  sprite: string;
  spriteMode: 'medallion' | 'sprite';
  spriteScale: number;
}

export interface MonsterOverrideConfig {
  hp: number;
  damage: number;
  speed: number;
}

export interface StageEnemyPoolConfig {
  enemies: EnemyType[];
  allowRushEvent: boolean;
}

export interface ReactionOverrideConfig {
  damageMult: number;
  cooldownSec: number;
}

export interface AudioCustomConfig {
  bgmVolume: number; // 0..1
  sfxVolume: number; // 0..1
  tracks: {
    title: string;
    blood_citadel: string;
    molten_abyss: string;
    frost_sanctum: string;
    void_rift: string;
    boss: string;
  };
}

export interface GameCustomConfig {
  version: number;
  economy: {
    goldGainMult: number;
    xpGainMult: number;
    altarCostMult: number;
    starCostMult: number;
  };
  difficultyPhases: {
    earlyEndSec: number;
    midEndSec: number;
    early: PhaseMultiplierConfig;
    mid: PhaseMultiplierConfig;
    late: PhaseMultiplierConfig;
    bossHpMult: number;
    maxEnemiesCap: number;
  };
  monsters: Record<EnemyType, MonsterOverrideConfig>;
  stageEnemyPools: Record<StageId, StageEnemyPoolConfig>;
  combat: {
    globalWeaponDamageMult: number;
    globalReactionDamageMult: number;
    weaponDamageMults: Partial<Record<WeaponId, number>>;
    reactionConfigs: Record<ReactionId, ReactionOverrideConfig>;
  };
  audio: AudioCustomConfig;
  customAssets: {
    characters: Record<CharacterId, CharacterCustomAsset>;
    enemies: Partial<Record<EnemyType, string>>;
    stages: {
      blood_citadel: string;
      molten_abyss: string;
      frost_sanctum: string;
      void_rift: string;
      titleBg: string;
    };
  };
}

const LOCAL_OVERRIDE_KEY = 'abyss_custom_config_v5';

function buildDefaultMonsters(): Record<EnemyType, MonsterOverrideConfig> {
  const out = {} as Record<EnemyType, MonsterOverrideConfig>;
  (Object.keys(ENEMY_BASE_STATS) as EnemyType[]).forEach((k) => {
    const base = ENEMY_BASE_STATS[k];
    out[k] = { hp: base.hp, damage: base.damage, speed: base.speed };
  });
  return out;
}

export function getDefaultGameConfig(): GameCustomConfig {
  return {
    version: 5,
    economy: {
      goldGainMult: 0.02, // ~50x tighter gold economy
      xpGainMult: 1.15,
      altarCostMult: 1.0,
      starCostMult: 1.0,
    },
    difficultyPhases: {
      earlyEndSec: 180,
      midEndSec: 390,
      early: {
        hpMult: 1.0,
        damageMult: 1.0,
        speedMult: 1.0,
        spawnMult: 0.95,
        knockbackResist: 0.05,
      },
      mid: {
        hpMult: 2.8,
        damageMult: 1.45,
        speedMult: 1.15,
        spawnMult: 1.1,
        knockbackResist: 0.42,
      },
      late: {
        hpMult: 7.4,
        damageMult: 2.25,
        speedMult: 1.35,
        spawnMult: 1.2,
        knockbackResist: 0.78,
      },
      bossHpMult: 1.75,
      maxEnemiesCap: 110,
    },
    monsters: buildDefaultMonsters(),
    stageEnemyPools: {
      blood_citadel: {
        enemies: ['hound', 'skeleton', 'bat', 'beholder', 'golem', 'bomber', 'shielder', 'necromancer'],
        allowRushEvent: false,
      },
      molten_abyss: {
        enemies: ['hound', 'skeleton', 'bat', 'beholder', 'golem', 'bomber', 'shielder', 'assassin', 'butcher', 'broodmother'],
        allowRushEvent: true,
      },
      frost_sanctum: {
        enemies: ['hound', 'skeleton', 'frost_mage', 'necromancer', 'shielder', 'golem', 'butcher', 'broodmother'],
        allowRushEvent: false,
      },
      void_rift: {
        enemies: ['bat', 'beholder', 'frost_mage', 'necromancer', 'void_blinker', 'assassin', 'butcher', 'broodmother', 'golem'],
        allowRushEvent: true,
      },
    },
    combat: {
      globalWeaponDamageMult: 0.78,
      globalReactionDamageMult: 1.45,
      weaponDamageMults: {},
      reactionConfigs: {
        melt: { damageMult: 2.15, cooldownSec: 0.45 },
        superconduct: { damageMult: 1.55, cooldownSec: 0.45 },
        overload: { damageMult: 1.65, cooldownSec: 0.48 },
        toxic_combustion: { damageMult: 1.5, cooldownSec: 0.48 },
        frostbite: { damageMult: 1.45, cooldownSec: 0.55 },
        venom_conduct: { damageMult: 1.45, cooldownSec: 0.48 },
        arcane_echo: { damageMult: 1.55, cooldownSec: 0.45 },
      },
    },
    audio: {
      bgmVolume: 0.45,
      sfxVolume: 0.75,
      tracks: {
        title: '',
        blood_citadel: '',
        molten_abyss: '',
        frost_sanctum: '',
        void_rift: '',
        boss: '',
      },
    },
    customAssets: {
      characters: {
        jiatao: { portrait: '', sprite: '', spriteMode: 'medallion', spriteScale: 1.0 },
        wangping: { portrait: '', sprite: '', spriteMode: 'medallion', spriteScale: 1.0 },
        huanghongjia: { portrait: '', sprite: '', spriteMode: 'medallion', spriteScale: 1.0 },
      },
      enemies: {},
      stages: {
        blood_citadel: '',
        molten_abyss: '',
        frost_sanctum: '',
        void_rift: '',
        titleBg: '',
      },
    },
  };
}

function mergeConfig(base: GameCustomConfig, patch?: Partial<GameCustomConfig> | null): GameCustomConfig {
  if (!patch) return base;
  const mergedMonsters = { ...base.monsters };
  if (patch.monsters) {
    (Object.keys(base.monsters) as EnemyType[]).forEach((k) => {
      if (patch.monsters?.[k]) {
        mergedMonsters[k] = { ...base.monsters[k], ...patch.monsters[k] };
      }
    });
  }

  const mergedReactions = { ...base.combat.reactionConfigs };
  if (patch.combat?.reactionConfigs) {
    (Object.keys(base.combat.reactionConfigs) as ReactionId[]).forEach((r) => {
      if (patch.combat?.reactionConfigs?.[r]) {
        mergedReactions[r] = { ...base.combat.reactionConfigs[r], ...patch.combat.reactionConfigs[r] };
      }
    });
  }

  return {
    ...base,
    ...patch,
    economy: { ...base.economy, ...(patch.economy || {}) },
    difficultyPhases: {
      ...base.difficultyPhases,
      ...(patch.difficultyPhases || {}),
      early: { ...base.difficultyPhases.early, ...(patch.difficultyPhases?.early || {}) },
      mid: { ...base.difficultyPhases.mid, ...(patch.difficultyPhases?.mid || {}) },
      late: { ...base.difficultyPhases.late, ...(patch.difficultyPhases?.late || {}) },
    },
    monsters: mergedMonsters,
    stageEnemyPools: {
      blood_citadel: { ...base.stageEnemyPools.blood_citadel, ...(patch.stageEnemyPools?.blood_citadel || {}) },
      molten_abyss: { ...base.stageEnemyPools.molten_abyss, ...(patch.stageEnemyPools?.molten_abyss || {}) },
      frost_sanctum: { ...base.stageEnemyPools.frost_sanctum, ...(patch.stageEnemyPools?.frost_sanctum || {}) },
      void_rift: { ...base.stageEnemyPools.void_rift, ...(patch.stageEnemyPools?.void_rift || {}) },
    },
    combat: {
      ...base.combat,
      ...(patch.combat || {}),
      weaponDamageMults: {
        ...base.combat.weaponDamageMults,
        ...(patch.combat?.weaponDamageMults || {}),
      },
      reactionConfigs: mergedReactions,
    },
    audio: {
      ...base.audio,
      ...(patch.audio || {}),
      tracks: {
        ...base.audio.tracks,
        ...(patch.audio?.tracks || {}),
      },
    },
    customAssets: {
      characters: {
        jiatao: { ...base.customAssets.characters.jiatao, ...(patch.customAssets?.characters?.jiatao || {}) },
        wangping: { ...base.customAssets.characters.wangping, ...(patch.customAssets?.characters?.wangping || {}) },
        huanghongjia: {
          ...base.customAssets.characters.huanghongjia,
          ...(patch.customAssets?.characters?.huanghongjia || {}),
        },
      },
      enemies: { ...base.customAssets.enemies, ...(patch.customAssets?.enemies || {}) },
      stages: { ...base.customAssets.stages, ...(patch.customAssets?.stages || {}) },
    },
  };
}

let activeConfig: GameCustomConfig = getDefaultGameConfig();

export function getGameConfig(): GameCustomConfig {
  return activeConfig;
}

export function setGameConfig(next: GameCustomConfig, saveToLocal = true): void {
  activeConfig = mergeConfig(getDefaultGameConfig(), next);
  if (saveToLocal) {
    try {
      localStorage.setItem(LOCAL_OVERRIDE_KEY, JSON.stringify(activeConfig));
    } catch {
      // ignore quota error
    }
  }
}

export function clearLocalConfigOverride(): void {
  try {
    localStorage.removeItem(LOCAL_OVERRIDE_KEY);
    localStorage.removeItem('abyss_custom_config_v4');
    localStorage.removeItem('abyss_custom_config_v3');
  } catch {
    // ignore
  }
}

export async function initGameConfig(): Promise<GameCustomConfig> {
  let cfg = getDefaultGameConfig();
  try {
    const res = await fetch(`./game-config.json?t=${Date.now()}`);
    if (res.ok) {
      const fileCfg = (await res.json()) as Partial<GameCustomConfig>;
      cfg = mergeConfig(cfg, fileCfg);
    }
  } catch {
    // fallback
  }
  try {
    const raw = localStorage.getItem(LOCAL_OVERRIDE_KEY);
    if (raw) {
      const localCfg = JSON.parse(raw) as Partial<GameCustomConfig>;
      cfg = mergeConfig(cfg, localCfg);
    }
  } catch {
    // ignore
  }
  activeConfig = cfg;
  return activeConfig;
}
