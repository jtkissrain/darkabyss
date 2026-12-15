import { getGameConfig } from './config';

export type BgmTrackKey = 'title' | 'blood_citadel' | 'molten_abyss' | 'frost_sanctum' | 'void_rift' | 'boss';

// Dark-Fantasy Audio Engine: supports custom MP3/OGG/WAV BGM tracks (via Workshop or public/assets/)
// with automatic seamless fallback to procedural Web Audio synth + throttled crisp SFX.
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxMaster: GainNode | null = null;
  private sfxEnabled = true;
  private bgmEnabled = true;
  private bgmInterval: number | null = null;
  private bgmStep = 0;
  private xpPitchStep = 0;
  private lastXpTime = 0;
  private lastSoundTime: Record<string, number> = {};
  private thunderNoiseBuf: AudioBuffer | null = null;

  private customAudio: HTMLAudioElement | null = null;
  private currentTrack: BgmTrackKey | null = null;
  private currentAudioUrl = '';

  public setPrefs(sfx: boolean, bgm: boolean): void {
    this.sfxEnabled = sfx;
    this.bgmEnabled = bgm;
    if (!bgm) {
      this.stopBGM();
    } else if (this.currentTrack) {
      this.playBGMTrack(this.currentTrack);
    }
  }

  public refreshAudioConfig(): void {
    const cfg = getGameConfig().audio;
    if (this.sfxMaster && this.ctx) {
      this.sfxMaster.gain.setValueAtTime(Math.max(0, Math.min(1, cfg.sfxVolume)), this.ctx.currentTime);
    }
    if (this.customAudio) {
      this.customAudio.volume = Math.max(0, Math.min(1, cfg.bgmVolume));
    }
    if (this.bgmEnabled && this.currentTrack) {
      this.playBGMTrack(this.currentTrack, true);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.sfxMaster = this.ctx.createGain();
        this.sfxMaster.gain.value = Math.max(0, Math.min(1, getGameConfig().audio.sfxVolume));
        this.sfxMaster.connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private getDest(): AudioNode | null {
    if (!this.ctx) return null;
    return this.sfxMaster || this.ctx.destination;
  }

  private throttle(key: string, minGapMs: number): boolean {
    const now = performance.now();
    const last = this.lastSoundTime[key] || 0;
    if (now - last < minGapMs) return false;
    this.lastSoundTime[key] = now;
    return true;
  }

  public playArrowVolley(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('arrow', 85)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.025;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760 + i * 130, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.085);
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.095);
    }
  }

  public playArcaneBolt(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('arcane', 110)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.17);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playAxeCleave(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('axe', 120)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.17);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.17);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playThunder(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('thunder', 135)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    if (!this.thunderNoiseBuf) {
      const bufferSize = Math.floor(this.ctx.sampleRate * 0.22);
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
      }
      this.thunderNoiseBuf = buffer;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.thunderNoiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.22);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    noise.start(now);
  }

  public playExplosion(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('boom', 120)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.26);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.29);
  }

  public playHit(isCrit: boolean): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle(isCrit ? 'crit' : 'hit', 65)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isCrit ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isCrit ? 620 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(isCrit ? 190 : 90, now + 0.055);
    gain.gain.setValueAtTime(isCrit ? 0.06 : 0.032, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playPlayerHurt(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('hurt', 180)) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.linearRampToValueAtTime(70, now + 0.16);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playXpGem(): void {
    if (!this.sfxEnabled || !this.ctx || !this.throttle('xp', 48)) return;
    const dest = this.getDest();
    if (!dest) return;
    const nowMs = performance.now();
    if (nowMs - this.lastXpTime > 480) {
      this.xpPitchStep = 0;
    } else {
      this.xpPitchStep = Math.min(10, this.xpPitchStep + 1);
    }
    this.lastXpTime = nowMs;

    const pentatonic = [587.33, 698.46, 783.99, 880.0, 1046.5, 1174.66, 1396.91, 1567.98, 1760.0, 2093.0, 2349.32];
    const freq = pentatonic[this.xpPitchStep % pentatonic.length];
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.06, now + 0.08);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playLevelUp(): void {
    if (!this.sfxEnabled || !this.ctx) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playUltimate(): void {
    if (!this.sfxEnabled || !this.ctx) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const chord = [146.83, 220, 293.66, 440, 587.33];
    chord.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq * 0.96, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.14);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.65);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.7);
    });
  }

  public playChest(): void {
    if (!this.sfxEnabled || !this.ctx) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.075, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  public playClick(): void {
    if (!this.sfxEnabled || !this.ctx) return;
    const dest = this.getDest();
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.04);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public previewAudioUrl(url: string): void {
    this.stopSynthBGM();
    this.stopCustomAudio();
    if (!url.trim()) return;
    const cfg = getGameConfig().audio;
    const el = new Audio(url);
    el.loop = true;
    el.volume = Math.max(0, Math.min(1, cfg.bgmVolume));
    el.play().catch(() => {});
    this.customAudio = el;
    this.currentAudioUrl = url;
  }

  public playBGMTrack(track: BgmTrackKey, forceRestart = false): void {
    this.currentTrack = track;
    if (!this.bgmEnabled) {
      this.stopBGM();
      return;
    }

    const cfg = getGameConfig().audio;
    const customUrl = (cfg.tracks[track] || '').trim();

    if (customUrl) {
      this.stopSynthBGM();
      if (!forceRestart && this.customAudio && this.currentAudioUrl === customUrl && !this.customAudio.paused) {
        this.customAudio.volume = Math.max(0, Math.min(1, cfg.bgmVolume));
        return;
      }
      this.stopCustomAudio();
      const el = new Audio(customUrl);
      el.loop = true;
      el.volume = Math.max(0, Math.min(1, cfg.bgmVolume));
      el.play().catch(() => {});
      this.customAudio = el;
      this.currentAudioUrl = customUrl;
      return;
    }

    // If boss track is not customized, keep stage custom track playing if already active!
    if (track === 'boss' && this.customAudio && !this.customAudio.paused) {
      return;
    }

    this.stopCustomAudio();
    if (track === 'title') {
      // Quiet on title unless user uploaded a custom title BGM
      this.stopSynthBGM();
      return;
    }
    this.startSynthBGM();
  }

  public startBGM(stageTrack: BgmTrackKey = 'blood_citadel'): void {
    this.playBGMTrack(stageTrack);
  }

  private startSynthBGM(): void {
    if (!this.bgmEnabled || this.bgmInterval !== null) return;
    this.unlock();
    const bassLine = [73.42, 73.42, 87.31, 73.42, 65.41, 65.41, 82.41, 69.3];
    const arpLine = [
      293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 329.63, 293.66,
      261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 277.18, 220.0,
    ];

    this.bgmInterval = window.setInterval(() => {
      if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const vol = Math.max(0, Math.min(1, getGameConfig().audio.bgmVolume)) * 1.6;
      if (vol <= 0.005) return;
      const now = this.ctx.currentTime;
      const step = this.bgmStep++;

      if (step % 2 === 0) {
        const bassFreq = bassLine[Math.floor(step / 4) % bassLine.length];
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(bassFreq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(340, now);
        filter.frequency.exponentialRampToValueAtTime(110, now + 0.22);
        gain.gain.setValueAtTime(0.045 * vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.25);
      }

      const arpFreq = arpLine[step % arpLine.length];
      const osc2 = this.ctx.createOscillator();
      const gain2 = this.ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(arpFreq, now);
      gain2.gain.setValueAtTime(0.022 * vol, now);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc2.connect(gain2);
      gain2.connect(this.ctx.destination);
      osc2.start(now);
      osc2.stop(now + 0.2);
    }, 220);
  }

  private stopSynthBGM(): void {
    if (this.bgmInterval !== null) {
      clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
  }

  private stopCustomAudio(): void {
    if (this.customAudio) {
      this.customAudio.pause();
      this.customAudio.src = '';
      this.customAudio = null;
      this.currentAudioUrl = '';
    }
  }

  public stopBGM(): void {
    this.stopSynthBGM();
    this.stopCustomAudio();
  }
}
