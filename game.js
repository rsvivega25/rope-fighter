/* ============================================================================
 * ROPE FIGHTER — Complete 2D Grappling Action Game
 * Built with pure HTML5 Canvas, CSS3, and Vanilla JavaScript (Zero dependencies)
 * ============================================================================ */

(function () {
  'use strict';

  /* ==========================================================================
   * 1. CONSTANTS & MATH UTILITIES
   * ========================================================================== */
  const GRAVITY = 1750;
  const MAX_FALL_SPEED = 1150;
  const MAX_ROPE_LENGTH = 560;
  const MIN_ROPE_LENGTH = 58;
  const ROPE_SHOT_SPEED = 2700;
  const ENEMY_HOOK_RANGE = 500;
  const MAX_PARTICLES = 600;
  const MAX_SHOCKWAVES = 80;
  const MAX_FLOATING_TEXTS = 100;
  const SAVE_KEY = 'rope_fighter_save_v1';

  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.ceil(seconds));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  /**
   * Ray vs AABB intersection using slab method.
   * Returns { t, x, y, nx, ny } in normalized t in [0, 1] or null.
   */
  function segmentVsAABB(x1, y1, x2, y2, box, pad = 0) {
    const rx = box.x - pad;
    const ry = box.y - pad;
    const rw = box.w + pad * 2;
    const rh = box.h + pad * 2;

    const dx = x2 - x1;
    const dy = y2 - y1;

    let tmin = 0;
    let tmax = 1;
    let nx = 0;
    let ny = 0;

    if (Math.abs(dx) < 1e-8) {
      if (x1 < rx || x1 > rx + rw) return null;
    } else {
      const invD = 1 / dx;
      let t1 = (rx - x1) * invD;
      let t2 = (rx + rw - x1) * invD;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = sign;
        ny = 0;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (Math.abs(dy) < 1e-8) {
      if (y1 < ry || y1 > ry + rh) return null;
    } else {
      const invD = 1 / dy;
      let t1 = (ry - y1) * invD;
      let t2 = (ry + rh - y1) * invD;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        nx = 0;
        ny = sign;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }

    if (tmin < 0 || tmin > 1) return null;
    return {
      t: tmin,
      x: x1 + dx * tmin,
      y: y1 + dy * tmin,
      nx,
      ny
    };
  }

  /**
   * Distance from point (px, py) to segment (x1, y1)-(x2, y2)
   */
  function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * vx + (py - y1) * vy) / lenSq, 0, 1);
    const projX = x1 + t * vx;
    const projY = y1 + t * vy;
    return Math.hypot(px - projX, py - projY);
  }

  /* ==========================================================================
   * 2. PROCEDURAL WEB AUDIO SOUND ENGINE
   * ========================================================================== */
  class SoundManager {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.volume = 0.75;
      this.masterGain = null;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.enabled ? this.volume : 0;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setConfig(enabled, volume) {
      this.enabled = Boolean(enabled);
      this.volume = clamp(volume, 0, 1);
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(
          this.enabled ? this.volume : 0,
          this.ctx.currentTime,
          0.02
        );
      }
    }

    playTone(freqStart, freqEnd, duration, type = 'sine', gainVal = 0.25) {
      if (!this.enabled || !this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playNoise(duration, filterFreq = 900, gainVal = 0.2) {
      if (!this.enabled || !this.ctx || !this.masterGain) return;
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * duration);
      const buffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = filterFreq;
      const gain = this.ctx.createGain();
      gain.gain.value = gainVal;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start();
    }

    jump() {
      this.playTone(210, 460, 0.14, 'triangle', 0.2);
    }

    ropeShoot() {
      this.playTone(540, 220, 0.12, 'sawtooth', 0.14);
      this.playNoise(0.1, 1600, 0.14);
    }

    ropeLatch() {
      this.playTone(880, 1280, 0.08, 'triangle', 0.22);
      this.playTone(420, 280, 0.1, 'square', 0.12);
    }

    ropeBlocked() {
      this.playTone(190, 110, 0.12, 'sawtooth', 0.18);
    }

    ropeRelease() {
      this.playTone(420, 180, 0.09, 'sine', 0.14);
    }

    grabEnemy() {
      this.playTone(320, 760, 0.12, 'sawtooth', 0.22);
      this.playTone(640, 960, 0.1, 'triangle', 0.16);
    }

    throwEnemy() {
      this.playNoise(0.16, 1200, 0.26);
      this.playTone(340, 120, 0.18, 'sawtooth', 0.24);
    }

    hitImpact(heavy = false) {
      this.playNoise(heavy ? 0.22 : 0.12, heavy ? 520 : 880, heavy ? 0.34 : 0.22);
      this.playTone(heavy ? 150 : 210, 48, heavy ? 0.22 : 0.14, 'triangle', heavy ? 0.35 : 0.24);
    }

    playerHurt() {
      this.playTone(180, 75, 0.22, 'sawtooth', 0.28);
      this.playNoise(0.15, 420, 0.2);
    }

    victory() {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((n, idx) => {
        setTimeout(() => this.playTone(n, n * 1.02, 0.22, 'triangle', 0.22), idx * 95);
      });
    }

    gameOver() {
      const notes = [330, 277, 220, 165];
      notes.forEach((n, idx) => {
        setTimeout(() => this.playTone(n, n * 0.94, 0.24, 'sawtooth', 0.18), idx * 120);
      });
    }
  }

  /* ==========================================================================
   * 3. SAVE & SETTINGS PERSISTENCE
   * ========================================================================== */
  class SaveManager {
    static defaultData() {
      return {
        unlockedLevel: 0,
        bestScores: [0, 0],
        bestTimes: [null, null],
        settings: {
          sound: true,
          volume: 0.75,
          shake: true,
          touch: 'auto'
        }
      };
    }

    static load() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return SaveManager.defaultData();
        const parsed = JSON.parse(raw);
        const def = SaveManager.defaultData();
        return {
          unlockedLevel: typeof parsed.unlockedLevel === 'number' ? clamp(parsed.unlockedLevel, 0, 1) : 0,
          bestScores: Array.isArray(parsed.bestScores)
            ? [0, 1].map((i) =>
                Number.isFinite(parsed.bestScores[i]) && parsed.bestScores[i] >= 0
                  ? Math.floor(parsed.bestScores[i])
                  : 0
              )
            : [0, 0],
          bestTimes: Array.isArray(parsed.bestTimes)
            ? [0, 1].map((i) =>
                Number.isFinite(parsed.bestTimes[i]) && parsed.bestTimes[i] >= 0
                  ? parsed.bestTimes[i]
                  : null
              )
            : [null, null],
          settings: {
            sound: typeof parsed.settings?.sound === 'boolean' ? parsed.settings.sound : def.settings.sound,
            volume: typeof parsed.settings?.volume === 'number' ? clamp(parsed.settings.volume, 0, 1) : def.settings.volume,
            shake: typeof parsed.settings?.shake === 'boolean' ? parsed.settings.shake : def.settings.shake,
            touch: ['auto', 'on', 'off'].includes(parsed.settings?.touch) ? parsed.settings.touch : 'auto'
          }
        };
      } catch (_) {
        return SaveManager.defaultData();
      }
    }

    static save(data) {
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      } catch (_) {
        // Ignore storage quota errors
      }
    }
