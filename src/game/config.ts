import { CharacterId, EnemyType } from './types';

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
  customAssets: {
    characters: Record<CharacterId, CharacterCustomAsset>;
    enemies: Partial<Record<EnemyType, string>>;
    stages: {
      blood_citadel: string;
      molten_abyss: string;
      titleBg: string;
    };
  };
}

const LOCAL_OVERRIDE_KEY = 'abyss_custom_config_v3';

export function getDefaultGameConfig(): GameCustomConfig {
  return {
    version: 3,
    economy: {
      goldGainMult: 0.02, // ~50x gold reduction per player request!
      xpGainMult: 1.0,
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
        spawnMult: 1.0,
        knockbackResist: 0.05,
      },
      mid: {
        hpMult: 2.35,
        damageMult: 1.45,
        speedMult: 1.18,
        spawnMult: 1.25,
        knockbackResist: 0.42,
      },
      late: {
        hpMult: 6.2,
        damageMult: 2.25,
        speedMult: 1.4,
        spawnMult: 1.55,
        knockbackResist: 0.78,
      },
      bossHpMult: 1.65,
      maxEnemiesCap: 230,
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
        titleBg: '',
      },
    },
  };
}

function mergeConfig(base: GameCustomConfig, patch?: Partial<GameCustomConfig> | null): GameCustomConfig {
  if (!patch) return base;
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
      // ignore quota error when large data URLs exist (disk sync handles those)
    }
  }
}

export function clearLocalConfigOverride(): void {
  try {
    localStorage.removeItem(LOCAL_OVERRIDE_KEY);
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
    // fallback to defaults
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
