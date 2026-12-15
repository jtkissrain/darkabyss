import { SaveData } from './types';

const STORAGE_KEY = 'abyss_survivors_save_v1';

export function getDefaultSave(): SaveData {
  return {
    gold: 25, // Modest starting gold matched to 50x tighter economy
    bestTime: 0,
    totalKills: 0,
    runsCompleted: 0,
    upgrades: {
      might: 0,
      maxHp: 0,
      armor: 0,
      regen: 0,
      speed: 0,
      cooldown: 0,
      area: 0,
      critChance: 0,
      critMult: 0,
      amount: 0,
      magnet: 0,
      greed: 0,
      ultHaste: 0,
      reroll: 1,
      banish: 1,
      revival: 0,
      elemMastery: 0,
      startShield: 0,
      dmgReduction: 0,
      limitBreakPower: 0,
      relicSlot: 0,
    },
    charStars: {
      jiatao: 0,
      wangping: 0,
      huanghongjia: 0,
    },
    unlockedRelics: [],
    equippedRelics: [],
    bgmEnabled: true,
    sfxEnabled: true,
    shakeLevel: 'low',
    fxLevel: 'medium', // Clean anti-glare default!
    qualityMode: 'high',
    damageNumbers: 'all',
    autoBloodBlessing: false,
    autoMaxChest: false,
    autoLimitBreak: false,
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const def = getDefaultSave();
    return {
      ...def,
      ...parsed,
      upgrades: {
        ...def.upgrades,
        ...(parsed.upgrades || {}),
      },
      charStars: {
        ...def.charStars,
        ...(parsed.charStars || {}),
      },
    };
  } catch {
    return getDefaultSave();
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}
