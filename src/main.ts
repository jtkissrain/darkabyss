import './style.css';
import { SoundEngine } from './game/audio';
import { getGameConfig, initGameConfig } from './game/config';
import {
  ALL_CHARACTER_IDS,
  ALL_DIFFICULTY_IDS,
  ALL_ELEMENT_IDS,
  ALL_FUSION_IDS,
  ALL_PASSIVE_IDS,
  ALL_RELIC_IDS,
  ALL_STAGE_IDS,
  ALL_WEAPON_IDS,
  CHAR_STAR_COSTS,
  CHARACTERS,
  DIFFICULTIES,
  ELEMENT_REACTIONS_INFO,
  ELEMENTS,
  FUSIONS,
  META_UPGRADES,
  PASSIVES,
  RELICS,
  STAGES,
  WEAPONS,
} from './game/data';
import { GameEngine, RunSummary } from './game/engine';
import { loadSave, writeSave } from './game/storage';
import {
  CharacterId,
  DamageNumberMode,
  DifficultyId,
  FusionId,
  FxLevel,
  GameHUDState,
  QualityMode,
  RelicId,
  SaveData,
  ShakeLevel,
  StageId,
  UpgradeChoice,
  WeaponId,
} from './game/types';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function shakeLabel(lv: ShakeLevel): string {
  return lv === 'off' ? '关' : lv === 'low' ? '微弱' : '标准';
}

function fxLabel(lv: FxLevel): string {
  return lv === 'minimal' ? '极简' : lv === 'medium' ? '中' : '高';
}

function dmgNumLabel(mode: DamageNumberMode): string {
  return mode === 'off' ? '关' : mode === 'crits' ? '仅暴击' : '全';
}

function qualityLabel(mode: QualityMode): string {
  return mode === 'smooth' ? '流畅' : '高清';
}

// Conditional optional discovery of local-only Workshop Editor!
// Because src/editor/ is listed in .gitignore, cloning from GitHub without it compiles with 0 errors.
const localWorkshopModules = import.meta.env.DEV
  ? import.meta.glob('./editor/workshop.ts')
  : {};

class GameApp {
  private save = loadSave();
  private selectedChar: CharacterId = 'wangping';
  private selectedStage: StageId = 'blood_citadel';
  private selectedDiff: DifficultyId = 'normal';
  private sound = new SoundEngine();
  private engine: GameEngine;
  private activeChoices: UpgradeChoice[] = [];
  private banishMode = false;
  private codexReturnToPause = false;
  private cutInTimeout: number | null = null;
  private lastWeaponsKey = '';
  private lastPassivesKey = '';
  private lastElementsKey = '';
  private lastRelicsKey = '';
  private workshopInstance: { open: () => void } | null = null;

  private menuScreen = document.getElementById('menu-screen')!;
  private charGrid = document.getElementById('char-grid')!;
  private stageSelector = document.getElementById('stage-selector')!;
  private diffSelector = document.getElementById('diff-selector')!;
  private hudLayer = document.getElementById('hud-layer')!;
  private levelupModal = document.getElementById('levelup-modal')!;
  private chestModal = document.getElementById('chest-modal')!;
  private pauseModal = document.getElementById('pause-modal')!;
  private altarModal = document.getElementById('altar-modal')!;
  private relicsModal = document.getElementById('relics-modal')!;
  private codexModal = document.getElementById('codex-modal')!;
  private summaryModal = document.getElementById('summary-modal')!;
  private ultCutIn = document.getElementById('ult-cutin')!;

  constructor() {
    this.sound.setPrefs(this.save.sfxEnabled, this.save.bgmEnabled);
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

    this.engine = new GameEngine(canvas, this.sound, this.save, {
      onHUDUpdate: (hud) => this.renderHUD(hud),
      onLevelUp: (choices, level, rerolls, banishes, allMaxed) =>
        this.showLevelUp(choices, level, rerolls, banishes, allMaxed),
      onChestOpened: (title, desc, icon, bonusGold, color, isMaxedChest) =>
        this.showChestModal(title, desc, icon, bonusGold, color, isMaxedChest),
      onUltimateCutIn: (charId, ultName, quote) => this.showUltCutIn(charId, ultName, quote),
      onRelicUnlocked: (relicId: RelicId) => {
        if (!this.save.unlockedRelics.includes(relicId)) {
          this.save.unlockedRelics.push(relicId);
          writeSave(this.save);
          this.engine.updateSaveData(this.save);
          this.updateMenuMeta();
        }
      },
      onGameOver: (summary) => this.showSummary(summary),
    });

    this.bindEvents();
    this.bootstrap();
  }

  private async bootstrap(): Promise<void> {
    await initGameConfig();
    this.applyCustomMenuAssets();
    this.engine.refreshCustomAssets();
    this.renderStages();
    this.renderDifficulties();
    this.renderCharacterCards();
    this.renderCodex();
    this.updateMenuMeta();
    this.initOptionalLocalWorkshop();
  }

  private async initOptionalLocalWorkshop(): Promise<void> {
    const loader = localWorkshopModules['./editor/workshop.ts'];
    if (!loader) return;
    try {
      const mod = (await loader()) as {
        AbyssWorkshopEditor: new (hooks: {
          getSave: () => SaveData;
          onSaveChanged: (s: SaveData) => void;
          onConfigApplied: () => void;
          onPreviewAudio?: (url: string) => void;
          onStopPreviewAudio?: () => void;
        }) => { open: () => void };
      };
      this.workshopInstance = new mod.AbyssWorkshopEditor({
        getSave: () => this.save,
        onSaveChanged: (s) => {
          this.save = s;
          writeSave(this.save);
          this.engine.updateSaveData(this.save);
          this.updateMenuMeta();
          this.renderCharacterCards();
        },
        onConfigApplied: () => {
          this.applyCustomMenuAssets();
          this.engine.refreshCustomAssets();
          this.sound.refreshAudioConfig();
          this.renderCharacterCards();
          this.renderAltar();
        },
        onPreviewAudio: (url) => {
          this.sound.unlock();
          this.sound.previewAudioUrl(url);
        },
        onStopPreviewAudio: () => {
          this.sound.stopBGM();
        },
      });
      const btn = document.getElementById('btn-open-workshop')!;
      btn.classList.remove('hidden');
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.workshopInstance?.open();
      });
    } catch {
      // Silently ignore if workshop module isn't present
    }
  }

  private applyCustomMenuAssets(): void {
    const customTitle = getGameConfig().customAssets.stages.titleBg;
    const bgEl = document.getElementById('menu-bg-el')!;
    bgEl.style.backgroundImage = `url('${customTitle && customTitle.trim() ? customTitle : './assets/title-bg.jpg'}')`;
  }

  private getPortraitUrl(charId: CharacterId): string {
    const custom = getGameConfig().customAssets.characters[charId]?.portrait;
    return custom && custom.trim() ? custom : CHARACTERS[charId].portrait;
  }

  private bindEvents(): void {
    document.getElementById('btn-start-game')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.startRun();
    });

    document.getElementById('btn-open-relics')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.renderRelicVault();
      this.relicsModal.classList.remove('hidden');
    });

    document.getElementById('btn-close-relics')!.addEventListener('click', () => {
      this.sound.playClick();
      this.relicsModal.classList.add('hidden');
      this.updateMenuMeta();
    });

    document.getElementById('btn-open-altar')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.renderAltar();
      this.altarModal.classList.remove('hidden');
    });

    document.getElementById('btn-close-altar')!.addEventListener('click', () => {
      this.sound.playClick();
      this.altarModal.classList.add('hidden');
      this.updateMenuMeta();
      this.renderCharacterCards();
    });

    document.getElementById('btn-open-codex')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.codexReturnToPause = false;
      this.codexModal.classList.remove('hidden');
    });

    document.getElementById('btn-codex-hud')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      if (!this.engine.isRunning()) return;
      this.engine.setPaused(true);
      this.codexReturnToPause = false;
      this.codexModal.classList.remove('hidden');
    });

    document.getElementById('btn-pause-codex')!.addEventListener('click', () => {
      this.sound.playClick();
      this.pauseModal.classList.add('hidden');
      this.codexReturnToPause = true;
      this.codexModal.classList.remove('hidden');
    });

    document.getElementById('btn-close-codex')!.addEventListener('click', () => {
      this.sound.playClick();
      this.codexModal.classList.add('hidden');
      if (this.engine.isRunning()) {
        if (this.codexReturnToPause) {
          this.pauseModal.classList.remove('hidden');
        } else if (
          this.levelupModal.classList.contains('hidden') &&
          this.chestModal.classList.contains('hidden')
        ) {
          this.engine.setPaused(false);
        }
      }
    });

    const toggleAudio = () => {
      this.sound.unlock();
      const next = !(this.save.sfxEnabled || this.save.bgmEnabled);
      this.save.sfxEnabled = next;
      this.save.bgmEnabled = next;
      writeSave(this.save);
      this.sound.setPrefs(next, next);
      if (next && this.engine.isRunning()) this.sound.startBGM();
      this.updateSettingLabels();
    };

    const cycleShake = () => {
      this.sound.playClick();
      this.save.shakeLevel = this.engine.cycleShakeLevel();
      writeSave(this.save);
      this.updateSettingLabels();
    };

    const cycleFx = () => {
      this.sound.playClick();
      this.save.fxLevel = this.engine.cycleFxLevel();
      writeSave(this.save);
      this.updateSettingLabels();
    };

    const cycleDmgNum = () => {
      this.sound.playClick();
      this.save.damageNumbers = this.engine.cycleDamageNumbers();
      writeSave(this.save);
      this.updateSettingLabels();
    };

    const cycleQuality = () => {
      this.sound.playClick();
      this.save.qualityMode = this.engine.cycleQualityMode();
      writeSave(this.save);
      this.updateSettingLabels();
    };

    const toggleAutoLimitBreak = () => {
      this.sound.playClick();
      this.save.autoLimitBreak = !this.save.autoLimitBreak;
      writeSave(this.save);
      this.engine.updateSaveData(this.save);
      this.updateSettingLabels();
    };

    const toggleAutoBlood = () => {
      this.sound.playClick();
      this.save.autoBloodBlessing = !this.save.autoBloodBlessing;
      writeSave(this.save);
      this.engine.updateSaveData(this.save);
      this.updateSettingLabels();
    };

    const toggleAutoChest = () => {
      this.sound.playClick();
      this.save.autoMaxChest = !this.save.autoMaxChest;
      writeSave(this.save);
      this.engine.updateSaveData(this.save);
      this.updateSettingLabels();
    };

    document.getElementById('menu-audio-btn')!.addEventListener('click', toggleAudio);
    document.getElementById('btn-audio-toggle')!.addEventListener('click', (e) => {
      toggleAudio();
      (e.currentTarget as HTMLButtonElement).blur();
    });

    document.getElementById('menu-shake-btn')!.addEventListener('click', cycleShake);
    document.getElementById('btn-pause-shake')!.addEventListener('click', cycleShake);
    document.getElementById('btn-shake-toggle')!.addEventListener('click', (e) => {
      cycleShake();
      (e.currentTarget as HTMLButtonElement).blur();
    });

    document.getElementById('menu-fx-btn')!.addEventListener('click', cycleFx);
    document.getElementById('btn-pause-fx')!.addEventListener('click', cycleFx);
    document.getElementById('btn-fx-toggle')!.addEventListener('click', (e) => {
      cycleFx();
      (e.currentTarget as HTMLButtonElement).blur();
    });

    document.getElementById('menu-quality-btn')!.addEventListener('click', cycleQuality);
    document.getElementById('btn-pause-quality')!.addEventListener('click', cycleQuality);
    document.getElementById('btn-quality-toggle')!.addEventListener('click', (e) => {
      cycleQuality();
      (e.currentTarget as HTMLButtonElement).blur();
    });

    document.getElementById('btn-pause-dmgnum')!.addEventListener('click', cycleDmgNum);
    document.getElementById('btn-dmgnum-toggle')!.addEventListener('click', (e) => {
      cycleDmgNum();
      (e.currentTarget as HTMLButtonElement).blur();
    });

    document.getElementById('btn-pause-autolb')!.addEventListener('click', toggleAutoLimitBreak);
    document.getElementById('btn-pause-autoblood')!.addEventListener('click', toggleAutoBlood);
    document.getElementById('btn-pause-autochest')!.addEventListener('click', toggleAutoChest);

    document.getElementById('btn-auto-limitbreak')!.addEventListener('click', () => {
      this.save.autoLimitBreak = true;
      writeSave(this.save);
      this.engine.updateSaveData(this.save);
      this.updateSettingLabels();
      this.handleUpgradeCardClick(0);
    });

    // Play custom title BGM (if configured) on first pointer interaction on the title screen
    this.menuScreen.addEventListener(
      'pointerdown',
      () => {
        if (!this.engine.isRunning()) {
          this.sound.unlock();
          this.sound.playBGMTrack('title');
        }
      },
      { once: true }
    );

    document.getElementById('btn-auto-blood')!.addEventListener('click', () => {
      this.save.autoBloodBlessing = true;
      writeSave(this.save);
      this.engine.updateSaveData(this.save);
      this.updateSettingLabels();
      this.handleUpgradeCardClick(0);
    });

    document.getElementById('btn-auto-chest')!.addEventListener('click', () => {
      this.sound.playClick();
      this.save.autoMaxChest = true;
      writeSave(this.save);
      this.engine.updateSaveData(this.save);
      this.updateSettingLabels();
      this.chestModal.classList.add('hidden');
      this.engine.resumeAfterChest();
    });

    document.getElementById('btn-aim-toggle')!.addEventListener('click', (e) => {
      const auto = this.engine.toggleAutoAim();
      const btn = e.currentTarget as HTMLButtonElement;
      btn.textContent = auto ? '自动瞄准' : '鼠标瞄准';
      btn.blur();
    });

    document.getElementById('btn-pause')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.togglePause();
    });
    document.getElementById('btn-resume')!.addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-restart')!.addEventListener('click', () => {
      this.pauseModal.classList.add('hidden');
      this.startRun();
    });
    document.getElementById('btn-quit-menu')!.addEventListener('click', () => this.returnToMenu());

    document.getElementById('btn-ult')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.engine.tryCastUltimate();
    });

    document.getElementById('btn-chest-close')!.addEventListener('click', () => {
      this.sound.playClick();
      this.chestModal.classList.add('hidden');
      this.engine.resumeAfterChest();
    });

    document.getElementById('btn-reroll')!.addEventListener('click', () => {
      const next = this.engine.rerollLevelUp();
      if (next) {
        this.banishMode = false;
        const rCount = Math.max(0, Number(document.getElementById('reroll-count')!.textContent) - 1);
        const bCount = Number(document.getElementById('banish-count')!.textContent);
        this.renderLevelUpCards(next.choices, rCount, bCount, next.allMaxed);
      }
    });

    document.getElementById('btn-banish')!.addEventListener('click', () => {
      const bCount = Number(document.getElementById('banish-count')!.textContent);
      if (bCount <= 0) return;
      this.banishMode = !this.banishMode;
      this.updateBanishUI();
    });

    document.getElementById('btn-summary-menu')!.addEventListener('click', () => {
      this.summaryModal.classList.add('hidden');
      this.returnToMenu();
    });

    document.getElementById('btn-summary-again')!.addEventListener('click', () => {
      this.summaryModal.classList.add('hidden');
      this.startRun();
    });

    window.addEventListener('keydown', (e) => {
      if (!this.codexModal.classList.contains('hidden')) {
        if (e.code === 'Escape') document.getElementById('btn-close-codex')!.click();
        return;
      }
      if (!this.relicsModal.classList.contains('hidden')) {
        if (e.code === 'Escape') document.getElementById('btn-close-relics')!.click();
        return;
      }
      if (!this.altarModal.classList.contains('hidden')) {
        if (e.code === 'Escape') document.getElementById('btn-close-altar')!.click();
        return;
      }
      if (!this.levelupModal.classList.contains('hidden')) {
        if (e.key === '1' && this.activeChoices[0]) this.handleUpgradeCardClick(0);
        if (e.key === '2' && this.activeChoices[1]) this.handleUpgradeCardClick(1);
        if (e.key === '3' && this.activeChoices[2]) this.handleUpgradeCardClick(2);
        if (e.key === '4' && this.activeChoices[3]) this.handleUpgradeCardClick(3);
        if (e.key === '5' && this.activeChoices[4]) this.handleUpgradeCardClick(4);
        return;
      }
      if (!this.chestModal.classList.contains('hidden')) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.chestModal.classList.add('hidden');
          this.engine.resumeAfterChest();
        }
        return;
      }
      if (e.code === 'Escape' && this.engine.isRunning()) {
        this.togglePause();
      }
    });

    this.updateSettingLabels();
  }

  private updateSettingLabels(): void {
    const on = this.save.sfxEnabled || this.save.bgmEnabled;
    document.getElementById('menu-audio-btn')!.textContent = on ? '🔊 音效：开' : '🔇 音效：关';
    document.getElementById('btn-audio-toggle')!.textContent = on ? '🔊 音效开' : '🔇 静音';

    const sh = shakeLabel(this.save.shakeLevel || 'low');
    document.getElementById('menu-shake-btn')!.textContent = `📳 震屏：${sh}`;
    document.getElementById('btn-shake-toggle')!.textContent = `震屏：${sh}`;
    document.getElementById('btn-pause-shake')!.textContent = `📳 屏幕震动：${sh}`;

    const fx = fxLabel(this.save.fxLevel || 'medium');
    document.getElementById('menu-fx-btn')!.textContent = `✨ 特效：${fx}`;
    document.getElementById('btn-fx-toggle')!.textContent = `特效：${fx}`;
    document.getElementById('btn-pause-fx')!.textContent = `✨ 特效亮度：${fx}`;

    const q = qualityLabel(this.save.qualityMode || 'high');
    document.getElementById('menu-quality-btn')!.textContent = `🖥 画质：${q}`;
    document.getElementById('btn-quality-toggle')!.textContent = `画质：${q}`;
    document.getElementById('btn-pause-quality')!.textContent = `🖥 渲染画质：${q}`;

    const dn = dmgNumLabel(this.save.damageNumbers || 'all');
    document.getElementById('btn-dmgnum-toggle')!.textContent = `飘字：${dn}`;
    document.getElementById('btn-pause-dmgnum')!.textContent = `🔢 伤害飘字：${dn}`;

    document.getElementById('btn-pause-autolb')!.textContent = `🔥 满级自动极限精炼：${this.save.autoLimitBreak ? '开' : '关'}`;
    document.getElementById('btn-pause-autoblood')!.textContent = `⚡ 满级自动血月赐福：${this.save.autoBloodBlessing ? '开' : '关'}`;
    document.getElementById('btn-pause-autochest')!.textContent = `♛ 满级宝箱自动吸收：${this.save.autoMaxChest ? '开' : '关'}`;
  }

  private getMaxRelicSlots(): number {
    return 2 + (this.save.upgrades.relicSlot ? 1 : 0);
  }

  private updateMenuMeta(): void {
    document.getElementById('menu-gold')!.textContent = `${this.save.gold}`;
    document.getElementById('menu-total-kills')!.textContent = `${this.save.totalKills}`;
    document.getElementById('menu-best-time')!.textContent = formatTime(this.save.bestTime);
    const maxSlots = this.getMaxRelicSlots();
    if (this.save.equippedRelics.length > maxSlots) {
      this.save.equippedRelics = this.save.equippedRelics.slice(0, maxSlots);
      writeSave(this.save);
    }
    const relicCountEl = document.getElementById('menu-relic-count');
    if (relicCountEl) {
      relicCountEl.textContent = `${this.save.equippedRelics.length}/${maxSlots}`;
    }
  }

  private renderRelicVault(): void {
    const maxSlots = this.getMaxRelicSlots();
    document.getElementById('relics-gold')!.textContent = `${this.save.gold}`;
    document.getElementById('relics-slot-info')!.textContent =
      `已装备 ${this.save.equippedRelics.length} / ${maxSlots} 件出战遗物（${
        maxSlots < 3 ? '前往暗黑祭坛解锁「圣物契约」可扩至 3 格 · ' : ''
      }4 张地图各藏 2 座祭坛探索可免费解锁，也可直接用金币提前购买）`;

    const grid = document.getElementById('relics-grid')!;
    grid.innerHTML = '';

    ALL_RELIC_IDS.forEach((rid) => {
      const r = RELICS[rid];
      const unlocked = this.save.unlockedRelics.includes(rid);
      const equipped = this.save.equippedRelics.includes(rid);
      const canBuy = !unlocked && this.save.gold >= r.buyCost;
      const canEquip = unlocked && !equipped && this.save.equippedRelics.length < maxSlots;
      const stageName = STAGES[r.stageId].name;

      const card = document.createElement('div');
      card.className = `relic-card ${equipped ? 'equipped' : unlocked ? 'unlocked' : 'locked'}`;
      card.style.setProperty('--r-color', r.color);
      card.innerHTML = `
        <div class="relic-head">
          <div class="relic-icon-badge">${r.icon}</div>
          <div class="relic-meta">
            <div class="relic-name">${r.name} ${equipped ? '<span class="relic-eq-tag">✦ 出战中</span>' : ''}</div>
            <div class="relic-stage-tag">🗺 探索归属：${stageName}</div>
          </div>
        </div>
        <p class="relic-desc">${r.desc}</p>
        <div class="relic-actions">
          ${
            unlocked
              ? `<button class="btn-relic-equip ${equipped ? 'active' : ''}" ${!equipped && !canEquip ? 'disabled' : ''}>
                  ${equipped ? '卸下遗物' : canEquip ? '装备出战' : `槽位已满 (${this.save.equippedRelics.length}/${maxSlots})`}
                 </button>`
              : `<button class="btn-relic-buy" ${canBuy ? '' : 'disabled'}>♛ ${r.buyCost} 金币提前解锁</button>`
          }
        </div>
      `;

      const btn = card.querySelector('button')!;
      btn.addEventListener('click', () => {
        if (unlocked) {
          this.sound.playClick();
          if (equipped) {
            this.save.equippedRelics = this.save.equippedRelics.filter((x) => x !== rid);
          } else if (this.save.equippedRelics.length < maxSlots) {
            this.save.equippedRelics.push(rid);
          }
          writeSave(this.save);
          this.engine.updateSaveData(this.save);
          this.updateMenuMeta();
          this.renderRelicVault();
        } else if (canBuy) {
          this.sound.playLevelUp();
          this.save.gold -= r.buyCost;
          this.save.unlockedRelics.push(rid);
          if (this.save.equippedRelics.length < maxSlots) {
            this.save.equippedRelics.push(rid);
          }
          writeSave(this.save);
          this.engine.updateSaveData(this.save);
          this.updateMenuMeta();
          this.renderRelicVault();
        }
      });

      grid.appendChild(card);
    });
  }

  private renderStages(): void {
    this.stageSelector.innerHTML = '';
    ALL_STAGE_IDS.forEach((sid) => {
      const st = STAGES[sid];
      const btn = document.createElement('button');
      btn.className = `stage-chip ${sid === this.selectedStage ? 'selected' : ''}`;
      btn.style.setProperty('--st-accent', st.accent);
      btn.innerHTML = `
        <div class="stage-chip-head">
          <span class="stage-chip-name">${st.name}</span>
          <span class="stage-chip-sub">${st.subtitle}</span>
        </div>
        <div class="stage-chip-desc">${st.hazardsDesc}</div>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.selectedStage = sid;
        this.renderStages();
      });
      this.stageSelector.appendChild(btn);
    });
  }

  private renderDifficulties(): void {
    this.diffSelector.innerHTML = '';
    ALL_DIFFICULTY_IDS.forEach((did) => {
      const df = DIFFICULTIES[did];
      const btn = document.createElement('button');
      btn.className = `diff-chip ${did === this.selectedDiff ? 'selected' : ''}`;
      btn.style.setProperty('--df-color', df.color);
      btn.innerHTML = `
        <div class="diff-chip-name">${df.name}</div>
        <div class="diff-chip-desc">${df.goldMult}x 金币 · ${df.hpMult}x 怪血</div>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.selectedDiff = did;
        this.renderDifficulties();
      });
      this.diffSelector.appendChild(btn);
    });
  }

  private renderCharacterCards(): void {
    this.charGrid.innerHTML = '';
    const starCostMult = getGameConfig().economy.starCostMult;

    ALL_CHARACTER_IDS.forEach((id) => {
      const cfg = CHARACTERS[id];
      const starter = WEAPONS[cfg.starterWeapon];
      const stars = this.save.charStars[id] || 0;
      const maxed = stars >= 5;
      const nextCost = maxed ? 0 : Math.max(1, Math.round(CHAR_STAR_COSTS[stars] * starCostMult));
      const canUpgrade = !maxed && this.save.gold >= nextCost;
      const starDisplay = '★'.repeat(stars) + '☆'.repeat(5 - stars);
      const portraitUrl = this.getPortraitUrl(id);

      const card = document.createElement('div');
      card.className = `char-card ${id === this.selectedChar ? 'selected' : ''} ${stars >= 5 ? 'star5' : ''}`;
      card.style.setProperty('--card-accent', cfg.accent);
      card.style.setProperty('--card-glow', `${cfg.accent}44`);

      card.innerHTML = `
        <div class="char-stars-badge">${starDisplay}</div>
        <div class="char-selected-ribbon">✦ 已选定出战</div>
        <div class="char-portrait-box">
          <img src="${portraitUrl}" alt="${cfg.name}" />
          <div class="char-portrait-fade"></div>
          <div class="char-name-overlay">
            <div class="char-name">${cfg.name}</div>
            <div class="char-title-badge">${cfg.title}</div>
          </div>
        </div>
        <div class="char-body">
          <div class="char-kit-box">
            <div class="kit-row">
              <span class="kit-tag" style="color:${ELEMENTS[cfg.affinity].color};border-color:${ELEMENTS[cfg.affinity].color}">${cfg.affinityName}</span>
              <span>${cfg.affinityDesc}</span>
            </div>
            <div class="kit-row">
              <span class="kit-tag">初始武器</span>
              <span><b>${starter.icon} ${starter.name}</b>${stars >= 5 ? ' (Lv.2开局!)' : ''}</span>
            </div>
            <div class="kit-row">
              <span class="kit-tag mech">专属机制</span>
              <span><b>${cfg.mechanicName}</b> — ${cfg.mechanicDesc}</span>
            </div>
            <div class="kit-row">
              <span class="kit-tag ult">奥义 ${cfg.ultCooldown}s</span>
              <span><b>${cfg.ultName}</b></span>
            </div>
          </div>
          <div class="char-star-panel">
            <div class="char-star-next">
              ${maxed ? '👑 已达成 5★ 鎏金星冠满破！' : `下一星：${cfg.starBonuses[stars]}`}
            </div>
            <button class="btn-star-up" ${canUpgrade ? '' : 'disabled'}>
              ${maxed ? '已满星' : `★升星 ♛${nextCost}`}
            </button>
          </div>
        </div>
      `;

      const starBtn = card.querySelector('.btn-star-up') as HTMLButtonElement;
      starBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (!canUpgrade) return;
        this.sound.unlock();
        this.sound.playLevelUp();
        this.save.gold -= nextCost;
        this.save.charStars[id] = stars + 1;
        writeSave(this.save);
        this.engine.updateSaveData(this.save);
        this.updateMenuMeta();
        this.renderCharacterCards();
      });

      card.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.selectedChar = id;
        this.renderCharacterCards();
      });
      this.charGrid.appendChild(card);
    });
  }

  private renderCodex(): void {
    const elWrap = document.getElementById('codex-elements')!;
    elWrap.innerHTML = ALL_ELEMENT_IDS.map((eid) => {
      const el = ELEMENTS[eid];
      const weps = ALL_WEAPON_IDS.filter((w) => WEAPONS[w].element === eid)
        .map((w) => `${WEAPONS[w].icon}${WEAPONS[w].name}`)
        .join(' / ');
      return `
        <div class="codex-reaction-card" style="--rx-color:${el.color}">
          <div class="codex-rx-name">${el.icon} ${el.name}系 (4把)</div>
          <div class="codex-rx-combo">${weps}</div>
          <div class="codex-rx-desc">${el.res2Desc}<br/>${el.res3Desc}</div>
        </div>`;
    }).join('');

    const rxWrap = document.getElementById('codex-reactions')!;
    rxWrap.innerHTML = ELEMENT_REACTIONS_INFO.map(
      (r) => `
      <div class="codex-reaction-card" style="--rx-color:${r.color}">
        <div class="codex-rx-name">${r.name}</div>
        <div class="codex-rx-combo">触发组合：${r.combo}</div>
        <div class="codex-rx-desc">${r.desc}</div>
      </div>`
    ).join('');

    const fusWrap = document.getElementById('codex-fusions')!;
    fusWrap.innerHTML = ALL_FUSION_IDS.map((fid) => {
      const f = FUSIONS[fid];
      const w1 = WEAPONS[f.ingredients[0]];
      const w2 = WEAPONS[f.ingredients[1]];
      return `
        <div class="codex-recipe-row" style="border-color:${f.color}66" title="${f.shortDesc}">
          <div class="codex-recipe-left">
            <span style="color:${w1.color};font-weight:700">★ ${w1.evolvedName}</span>
            <span>+</span>
            <span style="color:${w2.color};font-weight:700">★ ${w2.evolvedName}</span>
          </div>
          <div class="codex-recipe-result" style="color:${f.color}">➔ ${f.icon} ${f.name}</div>
        </div>
      `;
    }).join('');

    const recWrap = document.getElementById('codex-recipes')!;
    recWrap.innerHTML = ALL_WEAPON_IDS.map((wid) => {
      const w = WEAPONS[wid];
      const el = ELEMENTS[w.element];
      return `
        <div class="codex-recipe-row">
          <div class="codex-recipe-left">
            <span style="color:${el.color};font-weight:700">[${el.icon}${el.name}] ${w.icon} ${w.name} Lv.5</span>
            <span style="color:#94a3b8;font-size:11px">（无需被动直进）</span>
          </div>
          <div class="codex-recipe-result">➔ ★ ${w.evolvedName}</div>
        </div>
      `;
    }).join('');

    const extraWrap = document.getElementById('codex-extra-passives')!;
    extraWrap.innerHTML = ALL_PASSIVE_IDS.map((pid) => {
      const p = PASSIVES[pid];
      return `
        <div class="codex-reaction-card" style="--rx-color:${p.color}">
          <div class="codex-rx-name">${p.icon} ${p.name}</div>
          <div class="codex-rx-combo">${p.perLevelDesc}</div>
          <div class="codex-rx-desc">${p.shortDesc}</div>
        </div>
      `;
    }).join('');

    const relicWrap = document.getElementById('codex-relics')!;
    relicWrap.innerHTML = ALL_RELIC_IDS.map((rid) => {
      const r = RELICS[rid];
      return `
        <div class="codex-reaction-card" style="--rx-color:${r.color}">
          <div class="codex-rx-name">${r.icon} ${r.name}</div>
          <div class="codex-rx-combo">地图祭坛：${STAGES[r.stageId].name} · 商店提前解锁 ♛${r.buyCost}</div>
          <div class="codex-rx-desc">${r.desc}</div>
        </div>
      `;
    }).join('');
  }

  private renderAltar(): void {
    document.getElementById('altar-gold')!.textContent = `${this.save.gold}`;
    const grid = document.getElementById('altar-grid')!;
    grid.innerHTML = '';
    const costMult = getGameConfig().economy.altarCostMult;

    META_UPGRADES.forEach((u) => {
      const lv = this.save.upgrades[u.key] || 0;
      const maxed = lv >= u.max;
      const cost = Math.max(1, Math.round((u.baseCost + lv * u.stepCost) * costMult));
      const canBuy = !maxed && this.save.gold >= cost;

      const pips = Array.from({ length: u.max })
        .map((_, idx) => `<span class="altar-pip ${idx < lv ? 'filled' : ''}"></span>`)
        .join('');

      const item = document.createElement('div');
      item.className = 'altar-item';
      item.innerHTML = `
        <div class="altar-item-left">
          <div class="altar-icon">${u.icon}</div>
          <div>
            <div class="altar-name">${u.name} <small style="color:#fde047">Lv.${lv}/${u.max}</small></div>
            <div class="altar-desc">${u.desc}</div>
            <div class="altar-pips">${pips}</div>
          </div>
        </div>
        <button class="altar-buy-btn" ${canBuy ? '' : 'disabled'}>
          ${maxed ? '已满级' : `♛ ${cost}`}
        </button>
      `;

      const btn = item.querySelector('button')!;
      btn.addEventListener('click', () => {
        if (!canBuy) return;
        this.sound.playLevelUp();
        this.save.gold -= cost;
        this.save.upgrades[u.key] = lv + 1;
        writeSave(this.save);
        this.engine.updateSaveData(this.save);
        this.renderAltar();
      });
      grid.appendChild(item);
    });
  }

  private startRun(): void {
    const cfg = CHARACTERS[this.selectedChar];
    (document.getElementById('hud-portrait') as HTMLImageElement).src = this.getPortraitUrl(this.selectedChar);
    document.getElementById('hud-hero-name')!.textContent = `${cfg.name} · ${cfg.title}`;

    this.menuScreen.classList.add('hidden');
    this.altarModal.classList.add('hidden');
    this.relicsModal.classList.add('hidden');
    this.codexModal.classList.add('hidden');
    this.summaryModal.classList.add('hidden');
    this.pauseModal.classList.add('hidden');
    this.levelupModal.classList.add('hidden');
    this.chestModal.classList.add('hidden');
    this.hudLayer.classList.remove('hidden');

    this.lastWeaponsKey = '';
    this.lastPassivesKey = '';
    this.lastElementsKey = '';
    this.lastRelicsKey = '';
    this.engine.updateSaveData(this.save);
    this.engine.startRun(this.selectedChar, this.selectedStage, this.selectedDiff);
  }

  private returnToMenu(): void {
    this.engine.stop();
    this.hudLayer.classList.add('hidden');
    this.pauseModal.classList.add('hidden');
    this.levelupModal.classList.add('hidden');
    this.chestModal.classList.add('hidden');
    this.codexModal.classList.add('hidden');
    this.menuScreen.classList.remove('hidden');
    this.updateMenuMeta();
    this.renderCharacterCards();
  }

  private togglePause(forceState?: boolean): void {
    if (!this.engine.isRunning()) return;
    if (!this.levelupModal.classList.contains('hidden') || !this.chestModal.classList.contains('hidden')) return;
    const nextPaused = forceState !== undefined ? forceState : !this.engine.isPaused();
    this.engine.setPaused(nextPaused);
    if (nextPaused) {
      this.pauseModal.classList.remove('hidden');
    } else {
      this.pauseModal.classList.add('hidden');
    }
  }

  private renderHUD(hud: GameHUDState): void {
    const xpPct = Math.min(100, (hud.xp / Math.max(1, hud.xpToNext)) * 100);
    document.getElementById('xp-bar-fill')!.style.width = `${xpPct}%`;
    document.getElementById('xp-level-badge')!.textContent = `LV. ${hud.level}`;

    const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
    document.getElementById('hud-hp-fill')!.style.width = `${hpPct}%`;
    const shieldPct = hud.maxShield > 0 ? Math.min(100, (hud.shield / hud.maxShield) * 100) : 0;
    document.getElementById('hud-shield-fill')!.style.width = `${shieldPct}%`;
    document.getElementById('hud-hp-text')!.textContent =
      hud.maxShield > 0
        ? `${Math.ceil(hud.hp)}/${Math.ceil(hud.maxHp)} (+${Math.ceil(hud.shield)}盾)`
        : `${Math.ceil(hud.hp)} / ${Math.ceil(hud.maxHp)}`;

    document.getElementById('hud-mech-label')!.textContent = hud.mechanicLabel;
    const mechFill = document.getElementById('hud-mech-fill')!;
    mechFill.style.width = `${Math.min(100, (hud.mechanicValue / Math.max(1, hud.mechanicMax)) * 100)}%`;
    mechFill.style.background = hud.mechanicColor;

    document.getElementById('hud-stage-tag')!.textContent = `${hud.stageName} · ${hud.difficultyName} · ${hud.phaseLabel}`;
    document.getElementById('hud-timer')!.textContent = `${formatTime(hud.time)} / ${formatTime(hud.durationSec)}`;
    document.getElementById('hud-kills')!.textContent = `${hud.kills}`;
    document.getElementById('hud-enemies')!.textContent = `${hud.enemyCount}`;
    document.getElementById('hud-gold')!.textContent = `${hud.gold}`;
    document.getElementById('hud-fps')!.textContent = `${hud.fps} FPS`;
    document.getElementById('btn-aim-toggle')!.textContent = hud.autoAim ? '自动瞄准' : '鼠标瞄准';

    // Active Relics & In-Map Relic Shrine Progress
    const rKey = `${hud.shrinesFound}/${hud.shrinesTotal}|${hud.activeRelics.map((r) => r.id).join(',')}`;
    if (rKey !== this.lastRelicsKey) {
      this.lastRelicsKey = rKey;
      const rWrap = document.getElementById('hud-relics')!;
      const shrinePill = `<span class="hud-shrine-pill" title="本关地图隐藏的远古遗物祭坛（沿边缘箭头探索）">🏛 祭坛 ${hud.shrinesFound}/${hud.shrinesTotal}</span>`;
      const relicPills = hud.activeRelics
        .map(
          (r) =>
            `<span class="hud-relic-pill" style="--r-color:${r.color}" title="${RELICS[r.id].desc}">${r.icon}${r.name}</span>`
        )
        .join('');
      rWrap.innerHTML = shrinePill + relicPills;
    }

    // Affinity + Active Same-Element Resonance Pills!
    const elKey =
      hud.affinityName + '|' + ALL_ELEMENT_IDS.map((eid) => `${eid}:${hud.elementCounts[eid]}`).join(',');
    if (elKey !== this.lastElementsKey) {
      this.lastElementsKey = elKey;
      const eWrap = document.getElementById('hud-elements')!;
      const affPill = `<span class="hud-blessing-pill" style="--bl-color:${hud.affinityColor}">${hud.affinityName}</span>`;
      const resPills = ALL_ELEMENT_IDS.filter((eid) => hud.elementCounts[eid] > 0)
        .map((eid) => {
          const cnt = hud.elementCounts[eid];
          const el = ELEMENTS[eid];
          const isRes = cnt >= 2;
          return `<span class="${isRes ? 'hud-dual-pill' : 'hud-blessing-pill'}" style="--bl-color:${el.color};--dual-color:${el.color}" title="${cnt >= 3 ? el.res3Desc : el.res2Desc}">${el.icon}${el.name}×${cnt}${isRes ? '✦' : ''}</span>`;
        })
        .join('');
      eWrap.innerHTML = affPill + resPills;
    }

    const wKey = hud.weapons.map((w) => `${w.id}:${w.level}:${w.limitBreak || 0}`).join(',');
    if (wKey !== this.lastWeaponsKey) {
      this.lastWeaponsKey = wKey;
      const wWrap = document.getElementById('hud-weapons')!;
      wWrap.innerHTML = hud.weapons
        .map((w) => {
          const badge = w.limitBreak && w.limitBreak > 0 ? `+${w.limitBreak}` : w.isFusion ? 'Ⅲ' : w.evolved ? '★' : `${w.level}`;
          const cls = w.isFusion ? 'evolved fusion' : w.evolved ? 'evolved' : '';
          return `
          <div class="hud-slot ${cls}" style="--slot-color:${w.color}" title="${w.name} [${ELEMENTS[w.element].name}]${w.limitBreak ? ` 精炼+${w.limitBreak}` : ''}">
            ${w.icon}
            <span class="hud-slot-lv">${badge}</span>
          </div>`;
        })
        .join('');
    }

    const pKey = hud.passives.map((p) => `${p.id}:${p.level}`).join(',');
    if (pKey !== this.lastPassivesKey) {
      this.lastPassivesKey = pKey;
      const pWrap = document.getElementById('hud-passives')!;
      pWrap.innerHTML = hud.passives
        .map(
          (p) => `
          <div class="hud-slot" style="--slot-color:${p.color}" title="${p.name}">
            ${p.icon}
            <span class="hud-slot-lv">${p.level}</span>
          </div>`
        )
        .join('');
    }

    const bossWrap = document.getElementById('boss-bar-wrap')!;
    if (hud.boss) {
      bossWrap.classList.remove('hidden');
      document.getElementById('boss-name')!.textContent = hud.boss.enraged
        ? `🔥 ${hud.boss.name} [狂暴二阶段]`
        : `☠ ${hud.boss.name}`;
      const bpct = Math.max(0, Math.min(100, (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100));
      document.getElementById('boss-hp-fill')!.style.width = `${bpct}%`;
    } else {
      bossWrap.classList.add('hidden');
    }

    const banner = document.getElementById('event-banner')!;
    if (hud.bannerText) {
      banner.classList.remove('hidden');
      banner.textContent = hud.bannerText;
    } else {
      banner.classList.add('hidden');
    }

    const ultBtn = document.getElementById('btn-ult')!;
    const ultFill = document.getElementById('ult-fill')!;
    const ultStatus = document.getElementById('ult-btn-status')!;
    document.getElementById('ult-btn-name')!.textContent = hud.ultName;

    const ready = hud.ultCooldown <= 0;
    const pct = Math.max(0, Math.min(100, (1 - hud.ultCooldown / hud.ultMaxCooldown) * 100));
    ultFill.style.width = `${pct}%`;
    ultBtn.classList.toggle('ready', ready);
    if (hud.ultActive) {
      ultStatus.textContent = '爆发中！！';
    } else if (ready) {
      ultStatus.textContent = '已就绪！';
    } else {
      ultStatus.textContent = `${Math.ceil(hud.ultCooldown)}s`;
    }
  }

  private showLevelUp(
    choices: UpgradeChoice[],
    level: number,
    rerolls: number,
    banishes: number,
    allMaxed: boolean
  ): void {
    this.banishMode = false;
    const isLbModal = allMaxed && choices[0]?.kind === 'limit_break';
    document.getElementById('levelup-title')!.textContent = isLbModal
      ? `晋升 Lv.${level}！（超武极限精炼）`
      : allMaxed
      ? `晋升 Lv.${level}！（全部技能已满级）`
      : `晋升 Lv.${level}！选择你的暗渊赐福`;
    this.renderLevelUpCards(choices, rerolls, banishes, allMaxed);
    this.levelupModal.classList.remove('hidden');
  }

  private renderLevelUpCards(
    choices: UpgradeChoice[],
    rerolls: number,
    banishes: number,
    allMaxed: boolean
  ): void {
    this.activeChoices = choices;
    const container = document.getElementById('upgrade-cards')!;
    container.className = `upgrade-cards ${choices.length >= 5 ? 'cols-5' : choices.length === 4 ? 'cols-4' : ''}`;
    container.innerHTML = '';

    choices.forEach((c, idx) => {
      const card = document.createElement('div');
      card.className = `upgrade-card ${c.isFusion ? 'fusion evolution' : c.isEvolution ? 'evolution' : c.isLimitBreak ? 'limit-break' : ''}`;
      card.style.setProperty('--u-color', c.color);
      card.innerHTML = `
        <div class="upgrade-key-badge">${idx + 1}</div>
        <div class="upgrade-lv-pill">${c.levelLabel}</div>
        <div class="upgrade-icon-circle">${c.icon}</div>
        <div class="upgrade-title">${c.title}</div>
        <div class="upgrade-sub">${c.subtitle}</div>
        <p class="upgrade-desc">${c.description}</p>
      `;
      card.addEventListener('click', () => this.handleUpgradeCardClick(idx));
      container.appendChild(card);
    });

    const isLb = allMaxed && choices[0]?.kind === 'limit_break';
    const isHealOnly = allMaxed && !isLb;
    document.getElementById('reroll-count')!.textContent = `${rerolls}`;
    document.getElementById('banish-count')!.textContent = `${banishes}`;
    (document.getElementById('btn-reroll') as HTMLButtonElement).disabled = rerolls <= 0 || allMaxed;
    (document.getElementById('btn-banish') as HTMLButtonElement).disabled = banishes <= 0 || allMaxed;
    document.getElementById('btn-auto-limitbreak')!.classList.toggle('hidden', !isLb);
    document.getElementById('btn-auto-blood')!.classList.toggle('hidden', !isHealOnly);
    this.updateBanishUI();
  }

  private updateBanishUI(): void {
    const btn = document.getElementById('btn-banish')!;
    btn.classList.toggle('btn-banish-active', this.banishMode);
    const hint = document.getElementById('levelup-hint')!;
    hint.textContent = this.banishMode
      ? '🚫 封印模式已开启：点击任意一张不想要的卡牌，将其在本局永久封印并重新抽取！'
      : `点击卡牌或按键盘 [1]~[${this.activeChoices.length}] 快速选择（凑齐 2/3 把同元素武器触发共鸣，异元素触发反应）`;
    const cards = document.querySelectorAll('#upgrade-cards .upgrade-card');
    cards.forEach((el, idx) => {
      const c = this.activeChoices[idx];
      const canBanish =
        this.banishMode && c && !c.isEvolution && !c.isFusion && !c.isLimitBreak && c.kind !== 'heal_gold';
      el.classList.toggle('banish-target', canBanish);
    });
  }

  private handleUpgradeCardClick(idx: number): void {
    const choice = this.activeChoices[idx];
    if (!choice) return;

    if (this.banishMode) {
      const next = this.engine.banishUpgradeChoice(choice);
      if (next) {
        this.banishMode = false;
        const rCount = Number(document.getElementById('reroll-count')!.textContent);
        const bCount = Math.max(0, Number(document.getElementById('banish-count')!.textContent) - 1);
        this.renderLevelUpCards(next.choices, rCount, bCount, next.allMaxed);
      }
      return;
    }

    this.levelupModal.classList.add('hidden');
    this.activeChoices = [];
    this.engine.applyUpgradeChoice(choice);
  }

  private showChestModal(
    title: string,
    desc: string,
    icon: string,
    bonusGold: number,
    color: string,
    isMaxedChest: boolean
  ): void {
    const iconEl = document.getElementById('chest-icon')!;
    iconEl.textContent = icon;
    iconEl.style.color = color;
    document.getElementById('chest-title')!.textContent = title;
    document.getElementById('chest-desc')!.textContent = desc;
    document.getElementById('chest-gold')!.textContent = `♛ +${bonusGold} 深渊金币`;
    document.getElementById('btn-auto-chest')!.classList.toggle('hidden', !isMaxedChest);
    this.chestModal.classList.remove('hidden');
  }

  private showUltCutIn(charId: CharacterId, ultName: string, quote: string): void {
    (document.getElementById('ult-cutin-img') as HTMLImageElement).src = this.getPortraitUrl(charId);
    document.getElementById('ult-cutin-name')!.textContent = ultName;
    document.getElementById('ult-cutin-quote')!.textContent = `「${quote}」`;

    this.ultCutIn.classList.remove('hidden');
    const strip = this.ultCutIn.querySelector('.ult-cutin-strip') as HTMLElement;
    strip.style.animation = 'none';
    void strip.offsetWidth;
    strip.style.animation = '';

    if (this.cutInTimeout !== null) clearTimeout(this.cutInTimeout);
    this.cutInTimeout = window.setTimeout(() => {
      this.ultCutIn.classList.add('hidden');
    }, 1520);
  }

  private showSummary(summary: RunSummary): void {
    this.save.gold += summary.goldEarned;
    this.save.totalKills += summary.kills;
    if (summary.time > this.save.bestTime) this.save.bestTime = summary.time;
    if (summary.victory) this.save.runsCompleted++;
    writeSave(this.save);
    this.engine.updateSaveData(this.save);

    const cfg = CHARACTERS[summary.charId];
    const st = STAGES[summary.stageId];
    const df = DIFFICULTIES[summary.difficultyId];
    document.getElementById('summary-kicker')!.textContent = summary.victory
      ? 'ABYSS CONQUERED · 深渊征服'
      : 'FALLEN IN BATTLE · 陨落深渊';
    document.getElementById('summary-title')!.textContent = summary.victory
      ? `凯旋！${cfg.name} 征服了 ${st.name}！`
      : `${cfg.name} 力竭倒下，但威名长存`;

    (document.getElementById('summary-portrait') as HTMLImageElement).src = this.getPortraitUrl(summary.charId);
    document.getElementById('summary-hero-name')!.textContent = cfg.name;
    document.getElementById('summary-hero-role')!.textContent = cfg.title;
    document.getElementById('summary-stage-info')!.textContent = `${st.name} · ${df.name}`;

    document.getElementById('sum-time')!.textContent = formatTime(summary.time);
    document.getElementById('sum-level')!.textContent = `Lv.${summary.level}`;
    document.getElementById('sum-kills')!.textContent = `${summary.kills}`;
    document.getElementById('sum-gold')!.textContent = `+${summary.goldEarned}`;

    const entries = Object.entries(summary.damageByWeapon).sort((a, b) => b[1] - a[1]);
    const maxDmg = Math.max(1, entries[0]?.[1] || 1);
    const labelMap: Record<string, string> = {
      ult_jiatao: '✦ 星界禁咒·天陨 (奥义)',
      ult_huang: '⚔ 天崩地裂斩 (奥义)',
      jiatao_aftershock: '✦ 星界余震 (贾韬机制)',
      huang_ram: '🔥 泰坦肌肉冲撞 (黄洪佳机制)',
      rx_superconduct: '⚡ 元素反应 · 超导破冰',
      rx_overload: '💥 元素反应 · 烈焰超载',
      rx_toxic_burn: '☣ 元素反应 · 毒爆燃',
      rx_frostbite: '🧊 元素反应 · 霜毒凋零',
      rx_venom_arc: '⚡ 元素反应 · 雷毒传导',
      res_lightning: '⚡ 同系共鸣 · 雷霆追加',
      res_poison_boom: '☠ 同系共鸣 · 剧毒传染',
      res_fire_boom: '🔥 同系共鸣 · 烈焰自爆',
      lava_geyser: '🌋 熔岩地裂喷发',
      thorn_mail: '🌵 荆棘魔甲反震',
      relic_shield_nova: '💠 遗物 · 秘法过载爆发',
      relic_iron_bastion: '🛡 遗物 · 铁壁震荡反击',
      bomb: '☄ 暗焰清屏爆破',
    };
    const barsEl = document.getElementById('sum-damage-bars')!;
    barsEl.innerHTML =
      entries
        .slice(0, 8)
        .map(([key, dmg]) => {
          const w = WEAPONS[key as WeaponId];
          const f = FUSIONS[key as FusionId];
          const name = f ? `${f.icon} ${f.name}` : w ? `${w.icon} ${w.name}` : labelMap[key] || key;
          const pct = Math.round((dmg / maxDmg) * 100);
          return `
            <div class="dps-row">
              <div class="dps-row-head">
                <span>${name}</span>
                <b>${Math.round(dmg).toLocaleString()}</b>
              </div>
              <div class="dps-bar-bg">
                <div class="dps-bar-fill" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        })
        .join('') || '<div style="color:#94a3b8;font-size:12px;">暂无伤害统计</div>';

    this.hudLayer.classList.add('hidden');
    this.summaryModal.classList.remove('hidden');
  }
}

new GameApp();
