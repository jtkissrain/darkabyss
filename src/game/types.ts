export type CharacterId = 'jiatao' | 'wangping' | 'huanghongjia';

export type StageId = 'blood_citadel' | 'molten_abyss' | 'frost_sanctum' | 'void_rift';

export type DifficultyId = 'normal' | 'nightmare' | 'inferno';

export type ShakeLevel = 'off' | 'low' | 'normal';

export type FxLevel = 'high' | 'medium' | 'minimal';

export type QualityMode = 'high' | 'smooth';

export type DamageNumberMode = 'all' | 'crits' | 'off';

export type ElementType = 'arcane' | 'poison' | 'fire' | 'ice' | 'lightning';

export type ReactionId =
  | 'melt'
  | 'superconduct'
  | 'overload'
  | 'toxic_combustion'
  | 'frostbite'
  | 'venom_conduct'
  | 'arcane_echo';

export type FusionId =
  | 'fusion_cataclysm'
  | 'fusion_plague_storm'
  | 'fusion_starbreaker'
  | 'fusion_frostvenom'
  | 'fusion_omnimatrix'
  | 'fusion_frostfire_disc'
  | 'fusion_void_tempest'
  | 'fusion_plague_flame'
  | 'fusion_superconduct_orb'
  | 'fusion_abyss_hive';

export type RelicId =
  | 'shield_nova'
  | 'iron_bastion'
  | 'blood_frenzy'
  | 'elemental_overclock'
  | 'pure_sigil'
  | 'windrunner'
  | 'spell_surge'
  | 'greed_pact';

export type WeaponId =
  | 'astral_bolt'
  | 'crimson_sanctum'
  | 'arcane_beam'
  | 'void_well'
  | 'arrow_volley'
  | 'plague_flask'
  | 'reaper_scythe'
  | 'plague_swarm'
  | 'earth_cleave'
  | 'hellfire_orbit'
  | 'inferno_meteor'
  | 'dragon_breath'
  | 'frost_lance'
  | 'frost_nova'
  | 'blizzard_orb'
  | 'glacial_shard'
  | 'thunder_judgement'
  | 'gale_tornado'
  | 'chain_arc'
  | 'tesla_orb';

export type PassiveId =
  | 'blood_chalice'
  | 'arcane_tome'
  | 'eagle_eye'
  | 'titan_heart'
  | 'wind_boots'
  | 'astral_prism'
  | 'frost_core'
  | 'venom_grimoire'
  | 'gale_emblem'
  | 'void_barrier'
  | 'blood_fangs'
  | 'thorn_mail'
  | 'mithril_plate'
  | 'soul_siphon'
  | 'resonance_stone';

export type EnemyType =
  | 'hound'
  | 'skeleton'
  | 'bat'
  | 'beholder'
  | 'golem'
  | 'bomber'
  | 'shielder'
  | 'assassin'
  | 'frost_mage'
  | 'necromancer'
  | 'void_blinker'
  | 'butcher'
  | 'broodmother'
  | 'boss_reaper'
  | 'boss_tyrant'
  | 'boss_vlad'
  | 'boss_abyss'
  | 'boss_sargeras'
  | 'boss_freya'
  | 'boss_nzoth';

export type PickupType =
  | 'xp_small'
  | 'xp_medium'
  | 'xp_large'
  | 'xp_epic'
  | 'gold'
  | 'meat'
  | 'magnet'
  | 'freeze'
  | 'bomb'
  | 'chest';

export interface StageConfig {
  id: StageId;
  name: string;
  subtitle: string;
  description: string;
  floorAsset: string;
  accent: string;
  borderColor: string;
  arenaHalfSize: number;
  relics: [RelicId, RelicId];
  goldBonus: number;
  hpMult: number;
  damageMult: number;
  hazardsDesc: string;
  durationSec: number;
}

export interface RelicDef {
  id: RelicId;
  name: string;
  icon: string;
  color: string;
  stageId: StageId;
  buyCost: number;
  shortTag: string;
  desc: string;
}

export interface RelicShrine {
  id: number;
  relicId: RelicId;
  x: number;
  y: number;
  collected: boolean;
  alreadyUnlocked: boolean;
  pulseOffset: number;
}

export interface VoidPortal {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  spawnTimer: number;
  hitFlash: number;
  dead?: boolean;
}

export interface DifficultyConfig {
  id: DifficultyId;
  name: string;
  desc: string;
  hpMult: number;
  damageMult: number;
  spawnMult: number;
  goldMult: number;
  color: string;
}

export interface ElementInfo {
  id: ElementType;
  name: string;
  icon: string;
  color: string;
  glowColor: string;
  statusDesc: string;
  res2Desc: string;
  res3Desc: string;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  title: string;
  role: string;
  tagline: string;
  portrait: string;
  accent: string;
  accentSecondary: string;
  affinity: ElementType;
  affinityName: string;
  affinityDesc: string;
  starterWeapon: WeaponId;
  passiveName: string;
  passiveDesc: string;
  mechanicName: string;
  mechanicDesc: string;
  ultName: string;
  ultDesc: string;
  ultCooldown: number;
  quotes: string[];
  starBonuses: string[];
  stats: {
    maxHp: number;
    speed: number;
    might: number;
    cooldown: number;
    area: number;
    critChance: number;
    critMult: number;
    armor: number;
    pickupRadius: number;
    regen: number;
  };
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  evolvedName: string;
  evolvedDesc: string;
  icon: string;
  color: string;
  glowColor: string;
  synergyPassive: PassiveId;
  element: ElementType;
  isMelee?: boolean;
  shortDesc: string;
  levelDescs: string[];
}

export interface PassiveDef {
  id: PassiveId;
  name: string;
  icon: string;
  color: string;
  category?: 'evolution' | 'defense' | 'mechanic';
  shortDesc: string;
  perLevelDesc: string;
  maxLevel: number;
}

export interface FusionDef {
  id: FusionId;
  name: string;
  icon: string;
  color: string;
  glowColor: string;
  ingredients: [WeaponId, WeaponId];
  elements: [ElementType, ElementType];
  shortDesc: string;
}

export interface UpgradeChoice {
  kind: 'weapon' | 'passive' | 'evolve' | 'fusion' | 'limit_break' | 'heal_gold';
  id: string;
  title: string;
  subtitle: string;
  description: string;
  icon: string;
  color: string;
  levelLabel: string;
  element?: ElementType;
  isNew?: boolean;
  isEvolution?: boolean;
  isFusion?: boolean;
  isLimitBreak?: boolean;
}

export interface MetaUpgradeIdMap {
  might: number;
  maxHp: number;
  armor: number;
  regen: number;
  speed: number;
  cooldown: number;
  area: number;
  critChance: number;
  critMult: number;
  amount: number;
  magnet: number;
  greed: number;
  ultHaste: number;
  reroll: number;
  banish: number;
  revival: number;
  elemMastery: number;
  startShield: number;
  dmgReduction: number;
  limitBreakPower: number;
  relicSlot: number;
}

export interface SaveData {
  gold: number;
  bestTime: number;
  totalKills: number;
  runsCompleted: number;
  upgrades: MetaUpgradeIdMap;
  charStars: Record<CharacterId, number>;
  unlockedRelics: RelicId[];
  equippedRelics: RelicId[];
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  shakeLevel: ShakeLevel;
  fxLevel: FxLevel;
  qualityMode: QualityMode;
  damageNumbers: DamageNumberMode;
  autoBloodBlessing: boolean;
  autoMaxChest: boolean;
  autoLimitBreak: boolean;
}

export interface PlayerState {
  charId: CharacterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingAngle: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  shieldRegenDelay: number;
  xp: number;
  xpToNext: number;
  level: number;
  gold: number;
  goldFrac: number; // fractional gold accumulator for 0.02x economy precision!
  kills: number;
  invulnTimer: number;
  hitFlash: number;
  animTime: number;
  ultTimer: number;
  ultActiveTimer: number;
  ultPulseAccum: number;
  revivesLeft: number;
  speedBoostTimer: number;
  jiataoMarks: number;
  wangpingSwagger: number;
  wangpingFrenzyTimer: number;
  dodgeCooldown: number;
  huangRage: number;
  rerollsLeft: number;
  banishesLeft: number;
  bannedIds: Set<string>;
  weapons: Record<WeaponId, number>;
  weaponCooldowns: Record<WeaponId, number>;
  fusions: Record<FusionId, number>;
  fusionCooldowns: Record<FusionId, number>;
  limitBreaks: Record<string, number>;
  passives: Record<PassiveId, number>;
  activeRelics: RelicId[];
  standStillTimer: number;
  moveDistAccum: number;
  shieldWasAboveZero: boolean;
  damageByWeapon: Record<string, number>;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  xpValue: number;
  isElite: boolean;
  isBoss: boolean;
  bossName?: string;
  hitFlash: number;
  freezeTimer: number;
  burnTimer: number;
  burnDps: number;
  shockTimer: number; // Lightning status for cross-element reactions!
  poisonStacks: number;
  poisonTimer: number;
  poisonDps: number;
  vulnerableTimer: number;
  sanctumVulnTimer: number;
  reactionCooldown: number;
  knockVx: number;
  knockVy: number;
  animOffset: number;
  attackTimer: number;
  facing: number;
  scale: number;
  enraged?: boolean;
  dead?: boolean;
}

export interface Projectile {
  id: number;
  weaponId: WeaponId | FusionId | 'enemy_orb' | 'ult_arrow' | 'ult_meteor' | 'counter_arrow';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  isCrit: boolean;
  pierce: number;
  hitSet: Set<number>;
  life: number;
  maxLife: number;
  color: string;
  glowColor: string;
  element?: ElementType;
  fromEnemy?: boolean;
  homing?: boolean;
  homingStrength?: number;
  boomerang?: boolean;
  bouncesLeft?: number;
  explodeRadius?: number;
  evolved?: boolean;
  splitOnHit?: boolean;
  isTornado?: boolean;
  tornadoTick?: number;
  isTeslaOrb?: boolean;
  teslaTick?: number;
  isSwarm?: boolean;
  isFlameWave?: boolean;
  isFrostSplinter?: boolean;
  isDualFireLightning?: boolean;
  angle: number;
  spin?: number;
  trail: Array<{ x: number; y: number }>;
}

export interface BeamEffect {
  angle: number;
  length: number;
  width: number;
  color: string;
  glowColor: string;
  evolved: boolean;
}

export interface SlashEffect {
  x: number;
  y: number;
  angle: number;
  arc: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
  glowColor: string;
  is360?: boolean;
}

export interface ZoneEffect {
  x: number;
  y: number;
  radius: number;
  damage: number;
  tickInterval: number;
  tickTimer: number;
  life: number;
  maxLife: number;
  color: string;
  kind:
    | 'magma'
    | 'poison_pool'
    | 'star_circle'
    | 'void_well'
    | 'blizzard_zone'
    | 'boss_telegraph'
    | 'lava_geyser_warn'
    | 'lava_geyser_active';
  weaponId?: string;
  detonated?: boolean;
  pullStrength?: number;
}

export interface LightningBolt {
  points: Array<{ x: number; y: number }>;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  glow?: boolean;
  drag?: number;
  shape?: 'circle' | 'spark' | 'ring' | 'diamond';
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  bold?: boolean;
  stroke?: boolean;
  isImportant?: boolean;
}

export interface Pickup {
  id: number;
  type: PickupType;
  x: number;
  y: number;
  value: number;
  magnetized: boolean;
  bobOffset: number;
  life: number;
}

export interface Brazier {
  id: number;
  x: number;
  y: number;
  hp: number;
  hitFlash: number;
  flickerOffset: number;
  dead?: boolean;
}

export interface GameHUDState {
  time: number;
  durationSec: number;
  stageName: string;
  difficultyName: string;
  phaseLabel: string;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  xp: number;
  xpToNext: number;
  level: number;
  kills: number;
  gold: number;
  enemyCount: number;
  ultCooldown: number;
  ultMaxCooldown: number;
  ultActive: boolean;
  ultName: string;
  mechanicLabel: string;
  mechanicValue: number;
  mechanicMax: number;
  mechanicActive: boolean;
  mechanicColor: string;
  affinityIcon: string;
  affinityName: string;
  affinityColor: string;
  elementCounts: Record<ElementType, number>;
  weapons: Array<{
    id: string;
    level: number;
    evolved: boolean;
    isFusion?: boolean;
    limitBreak?: number;
    icon: string;
    name: string;
    color: string;
    element: ElementType;
  }>;
  passives: Array<{ id: PassiveId; level: number; icon: string; name: string; color: string }>;
  activeRelics: Array<{ id: RelicId; icon: string; name: string; color: string }>;
  shrinesFound: number;
  shrinesTotal: number;
  boss: { name: string; hp: number; maxHp: number; enraged?: boolean } | null;
  bannerText: string | null;
  fps: number;
  autoAim: boolean;
  shakeLevel: ShakeLevel;
  fxLevel: FxLevel;
  qualityMode: QualityMode;
  damageNumbers: DamageNumberMode;
  autoBloodBlessing: boolean;
  autoMaxChest: boolean;
  autoLimitBreak: boolean;
  rerollsLeft: number;
  banishesLeft: number;
}
