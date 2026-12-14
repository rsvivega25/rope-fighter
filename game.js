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
  }

  /* ==========================================================================
   * 4. VISUAL EFFECTS (PARTICLES, SHOCKWAVES, FLOATING NUMBERS)
   * ========================================================================== */
  class EffectsManager {
    constructor() {
      this.particles = [];
      this.shockwaves = [];
      this.texts = [];
      this.ambientDust = [];
    }

    initAmbient(worldW, worldH) {
      this.ambientDust = [];
      for (let i = 0; i < 95; i++) {
        this.ambientDust.push({
          x: Math.random() * worldW,
          y: Math.random() * worldH,
          vx: -18 - Math.random() * 24,
          vy: 45 + Math.random() * 65,
          size: 1 + Math.random() * 2.2,
          alpha: 0.15 + Math.random() * 0.45,
          isEmber: Math.random() < 0.25
        });
      }
    }

    clearCombat() {
      this.particles = [];
      this.shockwaves = [];
      this.texts = [];
    }

    spawnSparks(x, y, color = '#00e5ff', count = 14, speed = 340) {
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) break;
        const ang = Math.random() * Math.PI * 2;
        const spd = speed * (0.3 + Math.random() * 0.85);
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 40,
          life: 0.25 + Math.random() * 0.35,
          maxLife: 0.6,
          size: 2 + Math.random() * 3.5,
          color,
          gravity: 540
        });
      }
    }

    spawnDust(x, y, vxBase = 0, count = 5) {
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) break;
        this.particles.push({
          x: x + (Math.random() - 0.5) * 16,
          y: y - Math.random() * 6,
          vx: vxBase + (Math.random() - 0.5) * 80,
          vy: -20 - Math.random() * 60,
          life: 0.22 + Math.random() * 0.2,
          maxLife: 0.42,
          size: 2.5 + Math.random() * 3,
          color: 'rgba(180, 210, 235, 0.7)',
          gravity: -20
        });
      }
    }

    spawnShockwave(x, y, color = '#00e5ff', maxRadius = 64) {
      if (this.shockwaves.length >= MAX_SHOCKWAVES) return;
      this.shockwaves.push({
        x,
        y,
        radius: 6,
        maxRadius,
        life: 0.28,
        maxLife: 0.28,
        color
      });
    }

    spawnText(x, y, text, color = '#ffffff', scale = 1) {
      if (this.texts.length >= MAX_FLOATING_TEXTS) return;
      this.texts.push({
        x,
        y,
        vy: -58,
        text,
        color,
        scale,
        life: 0.9,
        maxLife: 0.9
      });
    }

    update(dt, worldW, worldH) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }

      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        const s = this.shockwaves[i];
        s.life -= dt;
        if (s.life <= 0) {
          this.shockwaves.splice(i, 1);
          continue;
        }
        const progress = 1 - s.life / s.maxLife;
        s.radius = lerp(6, s.maxRadius, progress);
      }

      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.life -= dt;
        if (t.life <= 0) {
          this.texts.splice(i, 1);
          continue;
        }
        t.y += t.vy * dt;
        t.vy *= 0.95;
      }

      for (let i = 0; i < this.ambientDust.length; i++) {
        const d = this.ambientDust[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.y > worldH) {
          d.y = -10;
          d.x = Math.random() * worldW;
        }
        if (d.x < 0) d.x += worldW;
      }
    }

    draw(ctx) {
      // Shockwaves
      for (let i = 0; i < this.shockwaves.length; i++) {
        const s = this.shockwaves[i];
        const alpha = clamp(s.life / s.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 3 * alpha + 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const alpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * alpha + 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating texts
      for (let i = 0; i < this.texts.length; i++) {
        const t = this.texts[i];
        const alpha = clamp(t.life / t.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `900 ${Math.round(15 * t.scale)}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(4, 8, 14, 0.9)';
        ctx.strokeText(t.text, t.x, t.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
        ctx.restore();
      }
    }

    drawAmbient(ctx, camX, camY, viewW, viewH) {
      ctx.save();
      for (let i = 0; i < this.ambientDust.length; i++) {
        const d = this.ambientDust[i];
        if (d.x < camX - 40 || d.x > camX + viewW + 40 || d.y < camY - 40 || d.y > camY + viewH + 40) {
          continue;
        }
        ctx.globalAlpha = d.alpha;
        if (d.isEmber) {
          ctx.fillStyle = '#ffaa33';
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = 'rgba(130, 210, 255, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - 3, d.y + 12);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  /* ==========================================================================
   * 5. LEVEL DEFINITIONS (TRAINING ARENA & CHAOS ARENA)
   * ========================================================================== */
  const LEVELS = [
    {
      id: 0,
      code: 'LVL 01',
      name: 'TRAINING ARENA',
      difficulty: 'MEDIUM',
      theme: 'rooftop',
      timeLimit: 180,
      worldW: 2450,
      worldH: 1020,
      spawn: { x: 160, y: 610 },
      tutorialSteps: [
        {
          minX: 0,
          maxX: 1080,
          banner: 'STEP 1 (MOVEMENT): Aim at glowing anchors & Left-Click to swing over the gap and tall barrier. [W/S] Rope Length, [E] Release.'
        },
        {
          minX: 1080,
          maxX: 2500,
          banner: 'STEP 2 (ROPE COMBAT): Aim at an enemy & Right-Click to GRAB & PULL them, then Right-Click again to THROW them into walls!'
        }
      ],
      worldSigns: [
        { x: 260, y: 540, title: 'STEP 1: ROPE TRAVERSAL', sub: 'LMB Anchor  |  A / D Swing  |  W / S Length  |  E Release' },
        { x: 760, y: 390, title: 'SWING OVER BARRIER', sub: 'Latch overhead anchor & reel up with W' },
        { x: 1360, y: 420, title: 'STEP 2: ROPE ATTACKS', sub: 'RMB Grab & Pull Enemy  ->  RMB Throw!' }
      ],
      platforms: [
        // Boundary walls
        { x: 0, y: 0, w: 40, h: 1020, kind: 'wall' },
        { x: 2410, y: 0, w: 40, h: 1020, kind: 'wall' },
        { x: 0, y: 0, w: 2450, h: 36, kind: 'ceiling' },

        // Step 1 entry deck
        { x: 40, y: 700, w: 380, h: 320, kind: 'deck' },
        // Safety lower training floor in gap (with spring/anchor recovery, non-lethal)
        { x: 420, y: 920, w: 320, h: 100, kind: 'safety' },
        // Step 1 mid-to-barrier deck
        { x: 740, y: 700, w: 360, h: 320, kind: 'deck' },
        // Tall static barrier wall to swing over!
        { x: 800, y: 470, w: 72, h: 230, kind: 'obstacle' },

        // Step 2 Combat Arena main floor
        { x: 1100, y: 700, w: 1310, h: 320, kind: 'deck' },
        // Step 2 elevated steel catwalks
        { x: 1260, y: 530, w: 290, h: 26, kind: 'catwalk' },
        { x: 1750, y: 500, w: 320, h: 26, kind: 'catwalk' },
        // Static cover blocks for wall-slam targets
        { x: 1580, y: 620, w: 75, h: 80, kind: 'obstacle' },
        { x: 2070, y: 610, w: 80, h: 90, kind: 'obstacle' }
      ],
      jumpPads: [
        { x: 520, y: 904, w: 120, h: 16, boostY: -980 }
      ],
      anchors: [
        { x: 510, y: 390, label: 'A1' },
        { x: 730, y: 310, label: 'A2' },
        { x: 960, y: 300, label: 'A3' },
        { x: 1350, y: 300, label: 'A4' },
        { x: 1690, y: 270, label: 'A5' },
        { x: 2050, y: 300, label: 'A6' }
      ],
      hazards: [],
      movingPlatforms: [],
      enemies: [
        { type: 'basic', x: 1380, y: 640 },
        { type: 'basic', x: 1840, y: 640 },
        { type: 'basic', x: 1900, y: 440 }
      ]
    },
    {
      id: 1,
      code: 'LVL 02',
      name: 'CHAOS ARENA',
      difficulty: 'HARD',
      theme: 'foundry',
      timeLimit: 150,
      worldW: 2800,
      worldH: 1180,
      spawn: { x: 180, y: 790 },
      tutorialSteps: [
        {
          minX: 0,
          maxX: 2900,
          banner: 'CHAOS ARENA: Eliminate all 6 hostiles! Dodge plasma saws & crushers — or throw enemies into them for massive damage!'
        }
      ],
      worldSigns: [
        { x: 300, y: 700, title: 'CHAOS FOUNDRY', sub: 'Avoid moving hazards & swing across shafts' },
        { x: 1400, y: 230, title: 'CENTRAL CORE', sub: 'Throw heavy Juggernauts into hazards or walls!' }
      ],
      platforms: [
        // Outer bounds
        { x: 0, y: 0, w: 40, h: 1180, kind: 'wall' },
        { x: 2760, y: 0, w: 40, h: 1180, kind: 'wall' },
        { x: 0, y: 0, w: 2800, h: 36, kind: 'ceiling' },

        // Left sector deck
        { x: 40, y: 880, w: 700, h: 300, kind: 'deck' },
        // Center island
        { x: 1120, y: 830, w: 560, h: 350, kind: 'deck' },
        // Right sector deck
        { x: 2060, y: 880, w: 700, h: 300, kind: 'deck' },

        // Deep plasma pit floors (hazard zones at bottom)
        { x: 740, y: 1120, w: 380, h: 60, kind: 'deck' },
        { x: 1680, y: 1120, w: 380, h: 60, kind: 'deck' },

        // Mid-tier catwalks
        { x: 260, y: 650, w: 340, h: 26, kind: 'catwalk' },
        { x: 840, y: 580, w: 240, h: 26, kind: 'catwalk' },
        { x: 1720, y: 580, w: 240, h: 26, kind: 'catwalk' },
        { x: 2200, y: 650, w: 340, h: 26, kind: 'catwalk' },

        // High rafters
        { x: 600, y: 390, w: 300, h: 26, kind: 'catwalk' },
        { x: 1220, y: 360, w: 360, h: 26, kind: 'catwalk' },
        { x: 1900, y: 390, w: 300, h: 26, kind: 'catwalk' },

        // Tactical pillars/obstacles
        { x: 520, y: 780, w: 70, h: 100, kind: 'obstacle' },
        { x: 1365, y: 710, w: 70, h: 120, kind: 'obstacle' },
        { x: 2210, y: 780, w: 70, h: 100, kind: 'obstacle' }
      ],
      jumpPads: [],
      anchors: [
        { x: 430, y: 450, label: 'C1' },
        { x: 780, y: 240, label: 'C2' },
        { x: 960, y: 410, label: 'C3' },
        { x: 1180, y: 210, label: 'C4' },
        { x: 1400, y: 190, label: 'C5' },
        { x: 1620, y: 210, label: 'C6' },
        { x: 1840, y: 410, label: 'C7' },
        { x: 2020, y: 240, label: 'C8' },
        { x: 2370, y: 450, label: 'C9' }
      ],
      movingPlatforms: [
        { x: 780, y: 860, w: 150, h: 24, axis: 'x', range: 170, speed: 1.55, phase: 0 },
        { x: 1870, y: 860, w: 150, h: 24, axis: 'x', range: 170, speed: 1.55, phase: Math.PI }
      ],
      hazards: [
        // Pit plasma floors
        { kind: 'plasma_floor', x: 740, y: 1094, w: 380, h: 28, damage: 22 },
        { kind: 'plasma_floor', x: 1680, y: 1094, w: 380, h: 28, damage: 22 },
        // Moving plasma saw drones
        { kind: 'saw', x: 930, y: 720, r: 28, axis: 'y', range: 140, speed: 2.3, phase: 0, damage: 20 },
        { kind: 'saw', x: 1870, y: 720, r: 28, axis: 'y', range: 140, speed: 2.3, phase: 1.8, damage: 20 },
        { kind: 'saw', x: 1400, y: 540, r: 30, axis: 'x', range: 260, speed: 2.1, phase: 0.7, damage: 22 },
        // Moving vertical shock crusher
        { kind: 'crusher', x: 560, y: 500, w: 54, h: 54, axis: 'y', range: 130, speed: 2.4, phase: 0.4, damage: 24 },
        { kind: 'crusher', x: 2186, y: 500, w: 54, h: 54, axis: 'y', range: 130, speed: 2.4, phase: 2.1, damage: 24 }
      ],
      enemies: [
        { type: 'basic', x: 420, y: 590 },
        { type: 'fast', x: 1220, y: 770 },
        { type: 'heavy', x: 1520, y: 770 },
        { type: 'fast', x: 1400, y: 300 },
        { type: 'basic', x: 2360, y: 590 },
        { type: 'heavy', x: 2460, y: 820 }
      ]
    }
  ];

  /* ==========================================================================
   * 6. ROPE SYSTEM (PENDULUM, WRAPPING, ENEMY GRAB/PULL/THROW)
   * ========================================================================== */
  class RopeSystem {
    constructor() {
      this.reset();
    }

    reset() {
      this.mode = 'idle'; // 'idle' | 'shooting' | 'attached' | 'grabbed_enemy'
      this.shotKind = 'anchor'; // 'anchor' | 'enemy'
      this.tipX = 0;
      this.tipY = 0;
      this.targetX = 0;
      this.targetY = 0;
      this.shotDirX = 0;
      this.shotDirY = 0;
      this.pivots = []; // [{ x, y }] pivots[0] is nearest to player, last is anchor
      this.totalLength = 0;
      this.tension = 0;
      this.statusText = 'READY';
      this.statusClass = 'status-ready';
      this.blockedTimer = 0;
      this.glowPulse = 0;
      this.grabbedEnemy = null;
      this.grabTimer = 0;
      this.pullBoostTimer = 0;
      this.whipAnim = null; // { x1, y1, x2, y2, life, maxLife }
    }

    setStatus(text, cssClass) {
      this.statusText = text;
      this.statusClass = cssClass;
    }

    /**
     * Find best anchor near aim point or ray within MAX_ROPE_LENGTH
     */
    findTargetAnchor(player, aimX, aimY, anchors, solids) {
      const px = player.cx;
      const py = player.cy - 6;
      const aimDx = aimX - px;
      const aimDy = aimY - py;
      const aimLen = Math.hypot(aimDx, aimDy) || 1;
      const dirX = aimDx / aimLen;
      const dirY = aimDy / aimLen;

      let best = null;
      let bestScore = Infinity;

      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        const dPlayer = dist(px, py, a.x, a.y);
        if (dPlayer > MAX_ROPE_LENGTH || dPlayer < 35) continue;

        const dCursor = dist(aimX, aimY, a.x, a.y);
        const dRay = pointToSegmentDist(
          a.x,
          a.y,
          px,
          py,
          px + dirX * MAX_ROPE_LENGTH,
          py + dirY * MAX_ROPE_LENGTH
        );

        // Must be reasonably close to cursor or aim ray
        if (dCursor > 115 && dRay > 78) continue;

        // Check if line of sight is blocked by a solid obstacle
        let blocked = false;
        for (let j = 0; j < solids.length; j++) {
          const hit = segmentVsAABB(px, py, a.x, a.y, solids[j], -2);
          if (hit && hit.t < 0.96) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const score = dCursor * 0.7 + dRay * 0.8;
        if (score < bestScore) {
          bestScore = score;
          best = a;
        }
      }
      return best;
    }

    /**
     * Find best enemy near aim ray / cursor for Right-Click grab
     */
    findTargetEnemy(player, aimX, aimY, enemies, solids) {
      const px = player.cx;
      const py = player.cy - 6;
      const aimDx = aimX - px;
      const aimDy = aimY - py;
      const aimLen = Math.hypot(aimDx, aimDy) || 1;
      const dirX = aimDx / aimLen;
      const dirY = aimDy / aimLen;

      let best = null;
      let bestScore = Infinity;

      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.dead) continue;
        const dPlayer = dist(px, py, e.cx, e.cy);
        if (dPlayer > ENEMY_HOOK_RANGE) continue;

        const dCursor = dist(aimX, aimY, e.cx, e.cy);
        const dRay = pointToSegmentDist(
          e.cx,
          e.cy,
          px,
          py,
          px + dirX * ENEMY_HOOK_RANGE,
          py + dirY * ENEMY_HOOK_RANGE
        );

        // Generous lock-on cone toward aimed enemy
        if (dCursor > 105 && dRay > 68) continue;

        let blocked = false;
        for (let j = 0; j < solids.length; j++) {
          const hit = segmentVsAABB(px, py, e.cx, e.cy, solids[j], -2);
          if (hit && hit.t < 0.95) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const score = dCursor * 0.65 + dRay * 0.9;
        if (score < bestScore) {
          bestScore = score;
          best = e;
        }
      }
      return best;
    }

    /**
     * Shoot grapple rope toward an anchor or grappleable surface
     */
    shootAnchor(player, aimX, aimY, anchors, solids, effects, sound) {
      const px = player.cx;
      const py = player.cy - 6;

      // 1. Try magnetic lock onto anchor point
      const anchor = this.findTargetAnchor(player, aimX, aimY, anchors, solids);
      if (anchor) {
        this._startShot(px, py, anchor.x, anchor.y, 'anchor', null, sound);
        return true;
      }

      // 2. Otherwise raycast along aim direction for valid solid surfaces
      const dx = aimX - px;
      const dy = aimY - py;
      const len = Math.hypot(dx, dy) || 1;
      const endX = px + (dx / len) * MAX_ROPE_LENGTH;
      const endY = py + (dy / len) * MAX_ROPE_LENGTH;

      let closestHit = null;
      let hitBox = null;
      for (let i = 0; i < solids.length; i++) {
        const box = solids[i];
        const hit = segmentVsAABB(px, py, endX, endY, box, 0);
        if (hit && (!closestHit || hit.t < closestHit.t)) {
          closestHit = hit;
          hitBox = box;
        }
      }

      if (closestHit && hitBox) {
        // Allow attaching to walls, ceilings, obstacles, catwalks, and deck edges
        const hitDist = dist(px, py, closestHit.x, closestHit.y);
        if (hitDist >= 35) {
          this._startShot(px, py, closestHit.x, closestHit.y, 'anchor', null, sound);
          return true;
        }
      }

      // Missed / blocked feedback
      this.blockedTimer = 0.7;
      this.setStatus('NO ANCHOR', 'status-blocked');
      effects.spawnSparks(px + (dx / len) * 65, py + (dy / len) * 65, '#ffaa00', 7, 180);
      this.whipAnim = {
        x1: px,
        y1: py,
        x2: px + (dx / len) * 140,
        y2: py + (dy / len) * 140,
        life: 0.14,
        maxLife: 0.14,
        color: '#ffaa00'
      };
      sound.ropeBlocked();
      return false;
    }

    /**
     * Shoot rope hook at enemy or trigger whip attack
     */
    grabOrAttackEnemy(player, aimX, aimY, enemies, solids, game) {
      // If currently holding a grabbed enemy -> THROW THEM!
      if (this.mode === 'grabbed_enemy' && this.grabbedEnemy && !this.grabbedEnemy.dead) {
        this.throwGrabbedEnemy(player, aimX, aimY, game);
        return 'throw';
      }

      // Look for aimed enemy to hook & pull
      const target = this.findTargetEnemy(player, aimX, aimY, enemies, solids);
      if (target) {
        const px = player.cx;
        const py = player.cy - 6;
        this._startShot(px, py, target.cx, target.cy, 'enemy', target, game.sound);
        return 'grab';
      }

      // Fallback: fast rope whip slash in aim direction
      return 'whip';
    }

    _startShot(px, py, tx, ty, kind, enemyTarget, sound) {
      this.mode = 'shooting';
      this.shotKind = kind;
      this.tipX = px;
      this.tipY = py;
      this.targetX = tx;
      this.targetY = ty;
      const d = Math.hypot(tx - px, ty - py) || 1;
      this.shotDirX = (tx - px) / d;
      this.shotDirY = (ty - py) / d;
      this.grabbedEnemy = enemyTarget;
      this.pivots = [];
      this.setStatus('SHOOTING', 'status-swinging');
      sound.ropeShoot();
    }

    throwGrabbedEnemy(player, aimX, aimY, game) {
      const e = this.grabbedEnemy;
      if (!e) return;

      const dx = aimX - e.cx;
      const dy = aimY - e.cy;
      const len = Math.hypot(dx, dy) || 1;
      let dirX = dx / len;
      let dirY = dy / len;

      // Slight upward bias if aiming almost horizontal so throws fly nicely
      if (dirY > 0.25 && Math.abs(dirX) > 0.7) {
        dirY -= 0.18;
      }
      const norm = Math.hypot(dirX, dirY) || 1;
      dirX /= norm;
      dirY /= norm;

      const throwSpeed = e.type === 'heavy' ? 860 : 1080;
      e.vx = dirX * throwSpeed;
      e.vy = dirY * throwSpeed - 120;
      e.state = 'thrown';
      e.thrownTimer = 0.85;
      e.stunTimer = 0.85;
      e.grabbed = false;

      player.attackAnimTimer = 0.28;
      player.facing = dirX >= 0 ? 1 : -1;

      game.effects.spawnShockwave(e.cx, e.cy, '#ff3355', 60);
      game.effects.spawnSparks(e.cx, e.cy, '#00e5ff', 16, 420);
      game.effects.spawnText(e.cx, e.y - 18, 'THROW!', '#00e5ff', 1.15);
      game.sound.throwEnemy();
      game.addShake(7);

      this.grabbedEnemy = null;
      this.mode = 'idle';
      this.pivots = [];
      this.setStatus('READY', 'status-ready');
    }

    release(sound) {
      if (this.mode === 'idle') return;
      if (this.grabbedEnemy) {
        this.grabbedEnemy.grabbed = false;
        this.grabbedEnemy = null;
      }
      this.mode = 'idle';
      this.pivots = [];
      this.tension = 0;
      this.setStatus('READY', 'status-ready');
      if (sound) sound.ropeRelease();
    }

    /**
     * Compute total fixed length between chained corner pivots
     */
    getFixedChainLength() {
      let sum = 0;
      for (let i = 0; i < this.pivots.length - 1; i++) {
        sum += dist(this.pivots[i].x, this.pivots[i].y, this.pivots[i + 1].x, this.pivots[i + 1].y);
      }
      return sum;
    }

    update(dt, player, solids, input, game) {
      this.glowPulse += dt * 7;
      if (this.blockedTimer > 0) {
        this.blockedTimer -= dt;
        if (this.blockedTimer <= 0 && this.mode === 'idle') {
          this.setStatus('READY', 'status-ready');
        }
      }

      if (this.whipAnim) {
        this.whipAnim.life -= dt;
        if (this.whipAnim.life <= 0) this.whipAnim = null;
      }

      if (this.mode === 'idle') return;

      const px = player.cx;
      const py = player.cy - 6;

      // 1. Shooting projectile hook toward target
      if (this.mode === 'shooting') {
        if (this.shotKind === 'enemy' && this.grabbedEnemy && !this.grabbedEnemy.dead) {
          this.targetX = this.grabbedEnemy.cx;
          this.targetY = this.grabbedEnemy.cy;
        }
        const dx = this.targetX - this.tipX;
        const dy = this.targetY - this.tipY;
        const rem = Math.hypot(dx, dy);
        const step = ROPE_SHOT_SPEED * dt;

        if (rem <= step) {
          this.tipX = this.targetX;
          this.tipY = this.targetY;

          if (this.shotKind === 'enemy') {
            const e = this.grabbedEnemy;
            if (!e || e.dead) {
              this.release();
              return;
            }
            this.mode = 'grabbed_enemy';
            this.grabTimer = 4.2;
            e.grabbed = true;
            e.state = 'grabbed';
            e.stunTimer = 0.7;
            e.takeDamage(12, 0, -120, game, '#00e5ff');
            this.setStatus('ENEMY GRABBED', 'status-grabbed');
            game.effects.spawnShockwave(e.cx, e.cy, '#ff3355', 48);
            game.effects.spawnSparks(e.cx, e.cy, '#00e5ff', 14, 300);
            game.effects.spawnText(e.cx, e.y - 16, 'GRABBED! RMB THROW', '#ffaa00', 1.0);
            game.sound.grabEnemy();
          } else {
            // Verify line of sight wasn't interrupted during flight
            let blocked = false;
            for (let i = 0; i < solids.length; i++) {
              const hit = segmentVsAABB(px, py, this.targetX, this.targetY, solids[i], -2);
              if (hit && hit.t < 0.94) {
                blocked = true;
                break;
              }
            }
            if (blocked) {
              this.mode = 'idle';
              this.blockedTimer = 0.6;
              this.setStatus('BLOCKED', 'status-blocked');
              game.effects.spawnSparks(this.targetX, this.targetY, '#ffaa00', 8, 190);
              game.sound.ropeBlocked();
              return;
            }
            this.mode = 'attached';
            this.pivots = [{ x: this.targetX, y: this.targetY }];
            this.totalLength = clamp(dist(px, py, this.targetX, this.targetY), MIN_ROPE_LENGTH, MAX_ROPE_LENGTH);
            this.setStatus('SWINGING', 'status-swinging');
            game.effects.spawnShockwave(this.targetX, this.targetY, '#00e5ff', 42);
            game.effects.spawnSparks(this.targetX, this.targetY, '#00e5ff', 14, 280);
            game.sound.ropeLatch();
          }
        } else {
          this.tipX += (dx / rem) * step;
          this.tipY += (dy / rem) * step;
        }
        return;
      }

      // 2. Grabbed Enemy Pull & Tether
      if (this.mode === 'grabbed_enemy') {
        const e = this.grabbedEnemy;
        if (!e || e.dead) {
          this.release();
          return;
        }

        this.grabTimer -= dt;
        if (this.grabTimer <= 0) {
          this.release(game.sound);
          return;
        }

        // Pull enemy toward an offset in front of player
        const holdX = px + player.facing * 78;
        const holdY = py - 18;
        const dx = holdX - e.cx;
        const dy = holdY - e.cy;
        const d = Math.hypot(dx, dy) || 1;
        const pullForce = e.type === 'heavy' ? 680 : 1050;

        if (d > 24) {
          e.vx = lerp(e.vx, (dx / d) * pullForce, clamp(dt * 11, 0, 1));
          e.vy = lerp(e.vy, (dy / d) * pullForce, clamp(dt * 11, 0, 1));
        } else {
          e.vx *= 0.8;
          e.vy *= 0.8;
        }
        e.stunTimer = 0.2;
        this.tension = clamp(d / 320, 0.25, 1);
        return;
      }

      // 3. Attached to Anchor / Surface — Rope Length Input, Wrapping, Pendulum Constraint
      if (this.mode === 'attached') {
        // Adjust rope length via W/Up (reel in) or S/Down (extend) or Mouse Wheel
        let lengthDelta = 0;
        if (input.reelIn) lengthDelta -= 360 * dt;
        if (input.extendOut) lengthDelta += 320 * dt;
        if (input.wheelDelta !== 0) {
          lengthDelta += input.wheelDelta * 0.45;
          input.wheelDelta = 0;
        }

        if (lengthDelta !== 0) {
          this.totalLength = clamp(this.totalLength + lengthDelta, MIN_ROPE_LENGTH, MAX_ROPE_LENGTH);
          if (lengthDelta < 0) {
            this.setStatus('PULLING', 'status-swinging');
            // Add subtle pull impulse toward pivot when reeling in
            const ap = this.pivots[0];
            const pdx = ap.x - px;
            const pdy = ap.y - py;
            const pDist = Math.hypot(pdx, pdy) || 1;
            player.vx += (pdx / pDist) * 420 * dt;
            player.vy += (pdy / pDist) * 420 * dt;
          }
        } else {
          this.setStatus('SWINGING', 'status-swinging');
        }

        // Wrap around solid obstacles so rope NEVER passes through solid blocks
        this._updateObstacleWrapping(px, py, solids);

        const activePivot = this.pivots[0];
        const fixedLen = this.getFixedChainLength();
        const maxSegLen = Math.max(36, this.totalLength - fixedLen);

        const dx = player.cx - activePivot.x;
        const dy = player.cy - activePivot.y;
        const curDist = Math.hypot(dx, dy);

        if (curDist > 1e-4) {
          const nx = dx / curDist;
          const ny = dy / curDist;

          // Tangential pump force from A / D when swinging
          const swingDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
          if (swingDir !== 0) {
            const tx = -ny;
            const ty = nx;
            // Ensure horizontal pump pushes in desired screen direction
            const sign = tx >= 0 ? 1 : -1;
            const pump = 880 * swingDir * sign;
            player.vx += tx * pump * dt;
            player.vy += ty * pump * dt;
          }

          if (curDist > maxSegLen) {
            // Project player onto rope circle
            const targetCx = activePivot.x + nx * maxSegLen;
            const targetCy = activePivot.y + ny * maxSegLen;
            player.x = targetCx - player.w * 0.5;
            player.y = targetCy - player.h * 0.5;

            // Remove outward radial velocity, preserve tangential swing momentum
            const vRad = player.vx * nx + player.vy * ny;
            if (vRad > 0) {
              player.vx -= nx * vRad;
              player.vy -= ny * vRad;
            }
            this.tension = clamp(0.35 + (curDist - maxSegLen) / 28 + Math.abs(vRad) / 900, 0.35, 1);
          } else {
            this.tension = 0.12;
          }
        }
      }
    }

    _updateObstacleWrapping(px, py, solids) {
      if (this.pivots.length === 0) return;
      const p0 = this.pivots[0];

      // Check if segment (player -> p0) clips any solid obstacle corner
      if (this.pivots.length < 6) {
        for (let i = 0; i < solids.length; i++) {
          const box = solids[i];
          const hit = segmentVsAABB(px, py, p0.x, p0.y, box, -1.5);
          if (hit && hit.t > 0.04 && hit.t < 0.94) {
            // Find best corner of box around the hit point
            const corners = [
              { x: box.x - 3, y: box.y - 3 },
              { x: box.x + box.w + 3, y: box.y - 3 },
              { x: box.x - 3, y: box.y + box.h + 3 },
              { x: box.x + box.w + 3, y: box.y + box.h + 3 }
            ];
            let bestCorner = null;
            let bestD = Infinity;
            for (let c = 0; c < 4; c++) {
              const corner = corners[c];
              if (dist(corner.x, corner.y, p0.x, p0.y) < 10) continue;
              const d = dist(corner.x, corner.y, hit.x, hit.y);
              if (d < bestD) {
                bestD = d;
                bestCorner = corner;
              }
            }
            if (bestCorner) {
              this.pivots.unshift({ x: bestCorner.x, y: bestCorner.y, box });
              break;
            }
          }
        }
      }

      // Unwrap pivot[0] when line of sight from player to pivot[1] clears the corner
      if (this.pivots.length > 1) {
        const cornerPivot = this.pivots[0];
        const nextPivot = this.pivots[1];
        let clear = true;
        for (let i = 0; i < solids.length; i++) {
          const hit = segmentVsAABB(px, py, nextPivot.x, nextPivot.y, solids[i], -1);
          if (hit && hit.t > 0.03 && hit.t < 0.96) {
            clear = false;
            break;
          }
        }
        if (clear && dist(px, py, cornerPivot.x, cornerPivot.y) > 12) {
          this.pivots.shift();
        }
      }
    }

    draw(ctx, player) {
      const handX = player.cx + player.facing * 10;
      const handY = player.cy - 6;

      // Whip slash trail
      if (this.whipAnim) {
        const a = clamp(this.whipAnim.life / this.whipAnim.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.strokeStyle = this.whipAnim.color;
        ctx.lineWidth = 4 * a + 1;
        ctx.shadowColor = this.whipAnim.color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(this.whipAnim.x1, this.whipAnim.y1);
        const mx = (this.whipAnim.x1 + this.whipAnim.x2) * 0.5;
        const my = (this.whipAnim.y1 + this.whipAnim.y2) * 0.5 - 24 * a;
        ctx.quadraticCurveTo(mx, my, this.whipAnim.x2, this.whipAnim.y2);
        ctx.stroke();
        ctx.restore();
      }

      if (this.mode === 'idle') return;

      const points = [{ x: handX, y: handY }];
      if (this.mode === 'shooting') {
        points.push({ x: this.tipX, y: this.tipY });
      } else if (this.mode === 'grabbed_enemy' && this.grabbedEnemy) {
        points.push({ x: this.grabbedEnemy.cx, y: this.grabbedEnemy.cy });
      } else if (this.mode === 'attached') {
        for (let i = 0; i < this.pivots.length; i++) {
          points.push(this.pivots[i]);
        }
      }

      const ropeColor =
        this.mode === 'grabbed_enemy'
          ? '#ff4466'
          : this.tension > 0.65
          ? '#7df9ff'
          : '#00e5ff';

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = ropeColor;
      ctx.shadowBlur = 14 + this.tension * 10;

      // Outer energy glow
      ctx.strokeStyle = ropeColor;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);

      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const segD = dist(prev.x, prev.y, curr.x, curr.y);
        // Subtle realistic curved sag when slack or shooting wave
        let sag = 0;
        if (this.mode === 'shooting') {
          sag = Math.sin(this.glowPulse * 3.5) * 16;
        } else if (this.mode === 'attached' && i === 1) {
          const maxSeg = Math.max(36, this.totalLength - this.getFixedChainLength());
          const slackRatio = clamp((maxSeg - segD) / 140, 0, 1);
          sag = slackRatio * 34;
        } else if (this.mode === 'grabbed_enemy') {
          sag = Math.sin(this.glowPulse * 4) * 6;
        }

        if (Math.abs(sag) > 0.5) {
          const mx = (prev.x + curr.x) * 0.5;
          const my = (prev.y + curr.y) * 0.5 + sag;
          ctx.quadraticCurveTo(mx, my, curr.x, curr.y);
        } else {
          ctx.lineTo(curr.x, curr.y);
        }
      }
      ctx.stroke();

      // Inner bright core
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Anchor / hook tip glow
      const endPt = points[points.length - 1];
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(endPt.x, endPt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Pivot wrap nodes
      for (let i = 1; i < points.length - 1; i++) {
        ctx.fillStyle = '#ffaa00';
        ctx.beginPath();
        ctx.arc(points[i].x, points[i].y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /* ==========================================================================
   * 7. PLAYER ENTITY (MOVEMENT, ANIMATIONS, COMBAT)
   * ========================================================================== */
  class Player {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.w = 34;
      this.h = 54;
      this.vx = 0;
      this.vy = 0;
      this.hp = 100;
      this.maxHp = 100;
      this.facing = 1;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.invulnTimer = 0;
      this.damageAnimTimer = 0;
      this.attackAnimTimer = 0;
      this.victoryMode = false;
      this.animState = 'idle';
      this.animTime = 0;
      this.dustTimer = 0;
      this.scarfPoints = [];
      for (let i = 0; i < 6; i++) {
        this.scarfPoints.push({ x: x + 17, y: y + 14 });
      }
    }

    get cx() {
      return this.x + this.w * 0.5;
    }

    get cy() {
      return this.y + this.h * 0.5;
    }

    triggerJump() {
      this.jumpBufferTimer = 0.14;
    }

    takeDamage(amount, knockX, knockY, game) {
      if (this.invulnTimer > 0 || this.victoryMode || this.hp <= 0) return;
      this.hp = Math.max(0, this.hp - amount);
      this.invulnTimer = 0.65;
      this.damageAnimTimer = 0.34;
      this.vx = knockX;
      this.vy = knockY;
      game.addShake(8);
      game.effects.spawnSparks(this.cx, this.cy, '#ff3355', 14, 320);
      game.effects.spawnText(this.cx, this.y - 14, `-${amount}`, '#ff4d6d', 1.1);
      game.sound.playerHurt();
    }

    update(dt, input, solids, jumpPads, rope, game) {
      this.animTime += dt;
      if (this.invulnTimer > 0) this.invulnTimer -= dt;
      if (this.damageAnimTimer > 0) this.damageAnimTimer -= dt;
      if (this.attackAnimTimer > 0) this.attackAnimTimer -= dt;

      if (this.victoryMode) {
        this.vx *= 0.85;
        this.vy += GRAVITY * dt;
        this._moveAndCollide(dt, solids);
        this.animState = 'victory';
        this._updateScarf(dt);
        return;
      }

      // Horizontal acceleration (ground vs air vs swinging)
      const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (moveDir !== 0 && rope.mode !== 'attached') {
        this.facing = moveDir;
      } else if (rope.mode === 'attached' && Math.abs(this.vx) > 40) {
        this.facing = this.vx > 0 ? 1 : -1;
      }

      const maxSpeed = 380;
      if (this.grounded) {
        const accel = 2600;
        const decel = 2400;
        if (moveDir !== 0) {
          this.vx += moveDir * accel * dt;
          if (Math.abs(this.vx) > maxSpeed && Math.sign(this.vx) === moveDir) {
            this.vx = lerp(this.vx, moveDir * maxSpeed, clamp(dt * 8, 0, 1));
          }
        } else {
          if (Math.abs(this.vx) <= decel * dt) this.vx = 0;
          else this.vx -= Math.sign(this.vx) * decel * dt;
        }
      } else if (rope.mode !== 'attached') {
        // Air steering without killing swing momentum
        const airAccel = 1250;
        if (moveDir !== 0) {
          if (Math.abs(this.vx) < maxSpeed || Math.sign(this.vx) !== moveDir) {
            this.vx += moveDir * airAccel * dt;
          }
        } else {
          this.vx *= 1 - clamp(dt * 1.2, 0, 0.2);
        }
      }

      // Coyote time & jump buffer
      if (this.grounded) this.coyoteTimer = 0.11;
      else if (this.coyoteTimer > 0) this.coyoteTimer -= dt;

      if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= dt;

      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
        this.vy = -690;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        game.effects.spawnDust(this.cx, this.y + this.h, 0, 7);
        game.sound.jump();
      } else if (this.jumpBufferTimer > 0 && rope.mode === 'attached') {
        // Pressing jump while swinging gives an upward release kick!
        rope.release(game.sound);
        this.vy = Math.min(this.vy, -560);
        this.jumpBufferTimer = 0;
        game.effects.spawnDust(this.cx, this.y + this.h, 0, 6);
        game.sound.jump();
      }

      // Gravity
      this.vy = Math.min(MAX_FALL_SPEED, this.vy + GRAVITY * dt);

      // Move and resolve platform collisions
      this._moveAndCollide(dt, solids);

      // Jump pads (Tutorial safety recovery)
      for (let i = 0; i < jumpPads.length; i++) {
        const pad = jumpPads[i];
        if (rectsOverlap(this, pad)) {
          this.vy = pad.boostY;
          this.grounded = false;
          game.effects.spawnShockwave(pad.x + pad.w * 0.5, pad.y, '#00ff88', 48);
          game.effects.spawnText(this.cx, this.y - 12, 'BOOST!', '#00ff88', 0.95);
          game.sound.jump();
        }
      }

      // Running footstep dust
      if (this.grounded && Math.abs(this.vx) > 150) {
        this.dustTimer -= dt;
        if (this.dustTimer <= 0) {
          this.dustTimer = 0.14;
          game.effects.spawnDust(this.cx - this.facing * 8, this.y + this.h, -this.vx * 0.25, 2);
        }
      }

      // Select animation state
      if (this.damageAnimTimer > 0) {
        this.animState = 'damage';
      } else if (this.attackAnimTimer > 0) {
        this.animState = 'attacking';
      } else if (rope.mode === 'attached' || rope.mode === 'grabbed_enemy' || rope.mode === 'shooting') {
        this.animState = 'grappling';
      } else if (!this.grounded) {
        this.animState = 'jumping';
      } else if (Math.abs(this.vx) > 35) {
        this.animState = 'running';
      } else {
        this.animState = 'idle';
      }

      this._updateScarf(dt);
    }

    _moveAndCollide(dt, solids) {
      // X axis
      this.x += this.vx * dt;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (rectsOverlap(this, s)) {
          if (this.vx > 0) this.x = s.x - this.w;
          else if (this.vx < 0) this.x = s.x + s.w;
          this.vx = 0;
        }
      }

      // Y axis
      this.y += this.vy * dt;
      this.grounded = false;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (rectsOverlap(this, s)) {
          if (this.vy > 0) {
            this.y = s.y - this.h;
            this.vy = 0;
            this.grounded = true;
          } else if (this.vy < 0) {
            this.y = s.y + s.h;
            this.vy = 0;
          }
        }
      }
    }

    _updateScarf(dt) {
      const anchorX = this.cx - this.facing * 4;
      const anchorY = this.y + 15;
      this.scarfPoints[0].x = anchorX;
      this.scarfPoints[0].y = anchorY;
      for (let i = 1; i < this.scarfPoints.length; i++) {
        const prev = this.scarfPoints[i - 1];
        const curr = this.scarfPoints[i];
        curr.x += (-this.facing * 40 + Math.sin(this.animTime * 8 + i) * 28) * dt;
        curr.y += (55 + Math.cos(this.animTime * 6 + i) * 18) * dt;
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const d = Math.hypot(dx, dy) || 1;
        const segLen = 6.5;
        if (d > segLen) {
          curr.x = prev.x + (dx / d) * segLen;
          curr.y = prev.y + (dy / d) * segLen;
        }
      }
    }

    draw(ctx, rope) {
      const flash = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 18) % 2 === 0;
      const cx = this.cx;
      const footY = this.y + this.h;

      ctx.save();
      if (flash) ctx.globalAlpha = 0.5;

      // Glowing aura when grappling
      if (this.animState === 'grappling') {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = '#00e5ff';
        ctx.beginPath();
        ctx.arc(cx, this.cy, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Flowing Scarf
      ctx.save();
      ctx.strokeStyle = this.animState === 'damage' ? '#ff3355' : '#00e5ff';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(this.scarfPoints[0].x, this.scarfPoints[0].y);
      for (let i = 1; i < this.scarfPoints.length; i++) {
        ctx.lineTo(this.scarfPoints[i].x, this.scarfPoints[i].y);
      }
      ctx.stroke();
      ctx.restore();

      // Body tilt based on state
      let tilt = 0;
      let bobY = 0;
      if (this.animState === 'idle') {
        bobY = Math.sin(this.animTime * 3.5) * 1.8;
      } else if (this.animState === 'running') {
        tilt = this.facing * 0.16;
        bobY = Math.abs(Math.sin(this.animTime * 14)) * -3;
      } else if (this.animState === 'jumping') {
        tilt = clamp(this.vx / 1200, -0.25, 0.25);
      } else if (this.animState === 'grappling') {
        tilt = clamp(this.vx / 900, -0.38, 0.38);
      } else if (this.animState === 'attacking') {
        tilt = this.facing * 0.28;
      } else if (this.animState === 'damage') {
        tilt = -this.facing * 0.32;
      }

      ctx.translate(cx, footY + bobY);
      ctx.rotate(tilt);

      // Leg poses
      const stride = this.animState === 'running' ? Math.sin(this.animTime * 14) * 11 : 0;
      const tuck = this.animState === 'jumping' || this.animState === 'grappling' ? 6 : 0;

      ctx.lineCap = 'round';
      // Back leg
      ctx.strokeStyle = '#1d3247';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-3, -20);
      ctx.lineTo(-4 - stride, -tuck);
      ctx.stroke();

      // Front leg
      ctx.strokeStyle = '#2d4b69';
      ctx.beginPath();
      ctx.moveTo(3, -20);
      ctx.lineTo(5 + stride, -tuck);
      ctx.stroke();

      // Torso armor
      ctx.fillStyle = this.animState === 'damage' ? '#ff5577' : '#132133';
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-11, -39, 22, 22, 6);
      ctx.fill();
      ctx.stroke();

      // Chest core
      ctx.fillStyle = this.animState === 'victory' ? '#00ff88' : '#00e5ff';
      ctx.beginPath();
      ctx.arc(this.facing * 2, -29, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Head & glowing cyber visor
      ctx.fillStyle = '#0e1726';
      ctx.strokeStyle = '#6feaff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -47, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = this.animState === 'damage' ? '#ff3355' : '#00e5ff';
      ctx.fillRect(this.facing > 0 ? 1 : -8, -50, 7, 4);

      // Lead arm (grappling / attacking / victory / running)
      ctx.strokeStyle = '#4adfff';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(this.facing * 4, -34);

      if (this.animState === 'victory') {
        ctx.lineTo(this.facing * 12, -56);
      } else if (this.animState === 'attacking') {
        ctx.lineTo(this.facing * 26, -32);
      } else if (this.animState === 'grappling' && rope.mode !== 'idle') {
        const target =
          rope.mode === 'shooting'
            ? { x: rope.tipX, y: rope.tipY }
            : rope.mode === 'grabbed_enemy' && rope.grabbedEnemy
            ? { x: rope.grabbedEnemy.cx, y: rope.grabbedEnemy.cy }
            : rope.pivots[0] || { x: cx + this.facing * 20, y: this.y };
        const ang = Math.atan2(target.y - (this.y + 20), target.x - cx) - tilt;
        ctx.lineTo(Math.cos(ang) * 20, -34 + Math.sin(ang) * 20);
      } else {
        ctx.lineTo(this.facing * 11 - stride * 0.6, -22);
      }
      ctx.stroke();

      ctx.restore();
    }
  }

  /* ==========================================================================
   * 8. ENEMY SYSTEM (BASIC, FAST, HEAVY FIGHTERS)
   * ========================================================================== */
  const ENEMY_SPECS = {
    basic: {
      name: 'ENFORCER',
      w: 34,
      h: 52,
      hp: 60,
      speed: 175,
      jumpVel: -610,
      detectRange: 620,
      attackRange: 48,
      damage: 12,
      attackWindup: 0.34,
      attackCooldown: 1.05,
      score: 150,
      color: '#ff5252',
      accent: '#ff9e80'
    },
    fast: {
      name: 'STRIDER',
      w: 30,
      h: 46,
      hp: 45,
      speed: 285,
      jumpVel: -680,
      detectRange: 760,
      attackRange: 58,
      damage: 10,
      attackWindup: 0.22,
      attackCooldown: 0.72,
      score: 220,
      color: '#d54dff',
      accent: '#f0b3ff'
    },
    heavy: {
      name: 'JUGGERNAUT',
      w: 48,
      h: 66,
      hp: 135,
      speed: 112,
      jumpVel: -520,
      detectRange: 580,
      attackRange: 66,
      damage: 22,
      attackWindup: 0.52,
      attackCooldown: 1.45,
      score: 350,
      color: '#ff8800',
      accent: '#ffd180'
    }
  };

  class Enemy {
    constructor(type, x, y) {
      const spec = ENEMY_SPECS[type] || ENEMY_SPECS.basic;
      this.type = type;
      this.spec = spec;
      this.x = x;
      this.y = y;
      this.w = spec.w;
      this.h = spec.h;
      this.vx = 0;
      this.vy = 0;
      this.hp = spec.hp;
      this.maxHp = spec.hp;
      this.facing = -1;
      this.grounded = false;
      this.dead = false;
      this.grabbed = false;
      this.state = 'patrol'; // 'patrol' | 'chase' | 'windup' | 'stunned' | 'grabbed' | 'thrown'
      this.patrolDir = Math.random() < 0.5 ? -1 : 1;
      this.patrolTimer = 1.5 + Math.random() * 1.5;
      this.alerted = false;
      this.attackTimer = 0;
      this.windupTimer = 0;
      this.stunTimer = 0;
      this.thrownTimer = 0;
      this.flashTimer = 0;
      this.animTime = Math.random() * 10;
      this.hazardCooldown = 0;
    }

    get cx() {
      return this.x + this.w * 0.5;
    }

    get cy() {
      return this.y + this.h * 0.5;
    }

    takeDamage(amount, knockX, knockY, game, color = '#ffaa00') {
      if (this.dead) return;
      this.hp = Math.max(0, this.hp - amount);
      this.flashTimer = 0.22;
      if (this.type === 'heavy') {
        knockX *= 0.55;
        knockY *= 0.65;
      }
      if (!this.grabbed) {
        this.vx += knockX;
        this.vy += knockY;
      }
      if (this.state !== 'thrown' && !this.grabbed) {
        this.stunTimer = Math.max(this.stunTimer, 0.24);
      }

      game.effects.spawnSparks(this.cx, this.cy, color, 12, 300);
      game.effects.spawnText(this.cx, this.y - 10, `-${amount}`, color, 1.0);

      if (this.hp <= 0) {
        this.die(game);
      }
    }

    die(game) {
      if (this.dead) return;
      this.dead = true;
      game.onEnemyKilled(this);
      game.effects.spawnShockwave(this.cx, this.cy, this.spec.color, 58);
      game.effects.spawnSparks(this.cx, this.cy, this.spec.accent, 24, 420);
      game.sound.hitImpact(true);
      game.addShake(6);
    }

    update(dt, player, solids, hazards, enemies, game) {
      if (this.dead) return;
      this.animTime += dt;
      if (this.flashTimer > 0) this.flashTimer -= dt;
      if (this.attackTimer > 0) this.attackTimer -= dt;
      if (this.hazardCooldown > 0) this.hazardCooldown -= dt;

      // Apply gravity (reduced when held by rope tether)
      const gravScale = this.grabbed ? 0.15 : 1;
      this.vy = Math.min(MAX_FALL_SPEED, this.vy + GRAVITY * gravScale * dt);

      // Thrown projectile behavior
      if (this.state === 'thrown') {
        this.thrownTimer -= dt;
        if (Math.random() < 0.7) {
          game.effects.spawnSparks(this.cx, this.cy, '#00e5ff', 1, 80);
        }
        // Check collision against other enemies
        for (let i = 0; i < enemies.length; i++) {
          const other = enemies[i];
          if (other === this || other.dead) continue;
          if (rectsOverlap(this, other)) {
            const impactSpeed = Math.hypot(this.vx, this.vy);
            if (impactSpeed > 260) {
              other.takeDamage(32, Math.sign(this.vx || 1) * 320, -240, game, '#00e5ff');
              this.takeDamage(22, -this.vx * 0.4, -180, game, '#ffaa00');
              game.effects.spawnShockwave(other.cx, other.cy, '#00e5ff', 62);
              game.effects.spawnText(other.cx, other.y - 26, 'COLLISION SMASH!', '#00e5ff', 1.15);
              game.sound.hitImpact(true);
              game.addShake(8);
              game.addScore(120);
              this.state = 'stunned';
              this.stunTimer = 0.45;
              break;
            }
          }
        }
        if (this.thrownTimer <= 0) {
          this.state = 'chase';
        }
      } else if (!this.grabbed) {
        if (this.stunTimer > 0) {
          this.stunTimer -= dt;
          this.vx *= 0.9;
          this.state = 'stunned';
        } else {
          this._runAI(dt, player, solids, game);
        }
      }

      // Move & detect wall/floor slams
      const prevVx = this.vx;
      const prevVy = this.vy;

      this.x += this.vx * dt;
      let hitWall = false;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (rectsOverlap(this, s)) {
          if (this.vx > 0) this.x = s.x - this.w;
          else if (this.vx < 0) this.x = s.x + s.w;
          hitWall = true;
          this.vx = 0;
        }
      }

      this.y += this.vy * dt;
      this.grounded = false;
      let hitFloor = false;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (rectsOverlap(this, s)) {
          if (this.vy > 0) {
            this.y = s.y - this.h;
            this.vy = 0;
            this.grounded = true;
            hitFloor = true;
          } else if (this.vy < 0) {
            this.y = s.y + s.h;
            this.vy = 0;
            hitFloor = true;
          }
        }
      }

      // Wall / Floor SLAM when thrown!
      if (this.state === 'thrown' && (hitWall || hitFloor)) {
        const speed = Math.hypot(prevVx, prevVy);
        if (speed > 380) {
          const slamDmg = this.type === 'heavy' ? 36 : 32;
          this.state = 'stunned';
          this.stunTimer = 0.55;
          this.vx = -prevVx * 0.25;
          this.vy = -180;
          game.effects.spawnShockwave(this.cx, this.cy, '#ffaa00', 56);
          game.effects.spawnText(this.cx, this.y - 26, 'WALL SLAM!', '#ffaa00', 1.15);
          game.sound.hitImpact(true);
          game.addShake(7);
          game.addScore(100);
          this.takeDamage(slamDmg, 0, -140, game, '#ffaa00');
        }
      }

      // Hazard damage to enemies (great reward for throwing enemies into hazards!)
      if (!this.dead && this.hazardCooldown <= 0) {
        for (let i = 0; i < hazards.length; i++) {
          const hz = hazards[i];
          if (hz.overlaps(this)) {
            this.hazardCooldown = 0.65;
            const bonus = this.state === 'thrown' ? 58 : 26;
            game.effects.spawnText(this.cx, this.y - 24, 'HAZARD HIT!', '#ff5500', 1.15);
            game.addScore(150);
            this.takeDamage(bonus, -Math.sign(this.vx || 1) * 200, -320, game, '#ff5500');
            break;
          }
        }
      }
    }

    _runAI(dt, player, solids, game) {
      const dx = player.cx - this.cx;
      const dy = player.cy - this.cy;
      const d = Math.hypot(dx, dy);

      if (d <= this.spec.detectRange) {
        this.alerted = true;
      }

      if (!this.alerted) {
        // Active patrol so enemies are never stationary
        this.state = 'patrol';
        this.patrolTimer -= dt;
        if (this.patrolTimer <= 0) {
          this.patrolDir *= -1;
          this.patrolTimer = 1.6 + Math.random() * 1.4;
        }
        // Turn around if about to walk off ledge
        if (this.grounded && !this._hasFloorAhead(this.patrolDir, solids)) {
          this.patrolDir *= -1;
        }
        this.facing = this.patrolDir;
        this.vx = lerp(this.vx, this.patrolDir * this.spec.speed * 0.52, clamp(dt * 8, 0, 1));
        return;
      }

      // Attack windup state
      if (this.state === 'windup') {
        this.vx *= 0.8;
        this.windupTimer -= dt;
        if (this.windupTimer <= 0) {
          this.state = 'chase';
          this.attackTimer = this.spec.attackCooldown;
          // Lunge slightly on strike
          this.vx = this.facing * (this.type === 'fast' ? 260 : 120);
          const blocked = solids.some((solid) => {
            const hit = segmentVsAABB(this.cx, this.cy, player.cx, player.cy, solid, -1);
            return hit && hit.t < 0.98;
          });
          if (
            !blocked &&
            Math.abs(player.cx - this.cx) <= this.spec.attackRange + 26 &&
            Math.abs(player.cy - this.cy) <= 58
          ) {
            player.takeDamage(this.spec.damage, this.facing * 290, -220, game);
          }
          game.effects.spawnSparks(this.cx + this.facing * 24, this.cy - 6, this.spec.color, 6, 180);
        }
        return;
      }

      this.state = 'chase';
      if (Math.abs(dx) > 10) {
        this.facing = dx > 0 ? 1 : -1;
      }

      // Close enough to attack!
      if (Math.abs(dx) <= this.spec.attackRange && Math.abs(dy) <= 46) {
        if (this.attackTimer <= 0) {
          this.state = 'windup';
          this.windupTimer = this.spec.attackWindup;
        } else {
          this.vx *= 0.82;
        }
        return;
      }

      // Pursue player
      const targetVx = this.facing * this.spec.speed;
      this.vx = lerp(this.vx, targetVx, clamp(dt * 9, 0, 1));

      // Smart jump over obstacles or up to higher platforms
      if (this.grounded) {
        const blockedAhead = this._hasWallAhead(this.facing, solids);
        const noFloorAhead = !this._hasFloorAhead(this.facing, solids);
        if (blockedAhead || (dy < -75 && Math.abs(dx) < 260) || (noFloorAhead && dy < 40)) {
          this.vy = this.spec.jumpVel;
          this.grounded = false;
        }
      }
    }

    _hasFloorAhead(dir, solids) {
      const probeX = dir > 0 ? this.x + this.w + 8 : this.x - 8;
      const probeY = this.y + this.h + 8;
      for (let i = 0; i < solids.length; i++) {
        const s = solids[i];
        if (probeX >= s.x && probeX <= s.x + s.w && probeY >= s.y && probeY <= s.y + s.h + 18) {
          return true;
        }
      }
      return false;
    }

    _hasWallAhead(dir, solids) {
      const probe = {
        x: dir > 0 ? this.x + this.w : this.x - 16,
        y: this.y + 8,
        w: 16,
        h: this.h - 14
      };
      for (let i = 0; i < solids.length; i++) {
        if (rectsOverlap(probe, solids[i])) return true;
      }
      return false;
    }

    draw(ctx) {
      if (this.dead) return;
      const cx = this.cx;
      const footY = this.y + this.h;
      const isFlash = this.flashTimer > 0;
      const stride = Math.abs(this.vx) > 25 && this.grounded ? Math.sin(this.animTime * 12) * 9 : 0;

      ctx.save();
      ctx.translate(cx, footY);

      if (this.state === 'windup') {
        ctx.rotate(-this.facing * 0.16);
      } else if (this.state === 'thrown') {
        ctx.rotate(this.animTime * 10);
      }

      // Legs
      ctx.strokeStyle = '#241a24';
      ctx.lineWidth = this.type === 'heavy' ? 10 : 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4, -18);
      ctx.lineTo(-5 - stride, 0);
      ctx.moveTo(4, -18);
      ctx.lineTo(5 + stride, 0);
      ctx.stroke();

      // Torso
      const bodyW = this.w - 6;
      const bodyH = this.h - 24;
      ctx.fillStyle = isFlash ? '#ffffff' : '#1b1420';
      ctx.strokeStyle = this.state === 'windup' ? '#ffffff' : this.spec.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-bodyW * 0.5, -this.h + 12, bodyW, bodyH, 6);
      ctx.fill();
      ctx.stroke();

      // Shoulder armor for Heavy
      if (this.type === 'heavy') {
        ctx.fillStyle = this.spec.color;
        ctx.fillRect(-bodyW * 0.5 - 4, -this.h + 12, 8, 14);
        ctx.fillRect(bodyW * 0.5 - 4, -this.h + 12, 8, 14);
      }

      // Head & glowing visor
      const headY = -this.h + 6;
      ctx.fillStyle = isFlash ? '#ffffff' : '#140f18';
      ctx.strokeStyle = this.spec.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, headY, this.type === 'heavy' ? 11 : 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = this.spec.color;
      ctx.fillRect(this.facing > 0 ? 1 : -8, headY - 2, 7, 4);

      // Attack telegraph glow
      if (this.state === 'windup') {
        ctx.fillStyle = 'rgba(255, 60, 80, 0.45)';
        ctx.beginPath();
        ctx.arc(this.facing * 18, -this.h * 0.55, 14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Floating Health Bar & Name
      const barW = this.type === 'heavy' ? 54 : 40;
      const barH = 5;
      const bx = cx - barW * 0.5;
      const by = this.y - 16;
      const ratio = clamp(this.hp / this.maxHp, 0, 1);

      ctx.save();
      ctx.fillStyle = 'rgba(8, 12, 18, 0.85)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = ratio <= 0.25 ? '#ff3355' : ratio <= 0.5 ? '#ffaa00' : this.spec.color;
      ctx.fillRect(bx, by, barW * ratio, barH);

      if (this.alerted && this.state !== 'thrown') {
        ctx.font = '700 9px "Segoe UI", sans-serif';
        ctx.fillStyle = this.spec.accent;
        ctx.textAlign = 'center';
        ctx.fillText(this.spec.name, cx, by - 4);
      }
      ctx.restore();
    }
  }

  /* ==========================================================================
   * 9. DYNAMIC HAZARDS & MOVING PLATFORMS
   * ========================================================================== */
  class DynamicHazard {
    constructor(def) {
      this.def = def;
      this.time = def.phase || 0;
      this.x = def.x;
      this.y = def.y;
      this.w = def.w || (def.r ? def.r * 2 : 40);
      this.h = def.h || (def.r ? def.r * 2 : 40);
      this.r = def.r || 0;
      this.damage = def.damage || 20;
    }

    update(dt) {
      if (this.def.kind === 'plasma_floor') {
        this.time += dt * 4;
        return;
      }
      this.time += dt * this.def.speed;
      const offset = Math.sin(this.time) * this.def.range;
      if (this.def.axis === 'x') {
        this.x = this.def.x + offset;
      } else {
        this.y = this.def.y + offset;
      }
    }

    overlaps(ent) {
      if (this.def.kind === 'saw') {
        const cx = this.x;
        const cy = this.y;
        const closestX = clamp(cx, ent.x, ent.x + ent.w);
        const closestY = clamp(cy, ent.y, ent.y + ent.h);
        return Math.hypot(cx - closestX, cy - closestY) < this.r - 3;
      }
      return rectsOverlap(this, ent);
    }

    draw(ctx) {
      ctx.save();
      if (this.def.kind === 'plasma_floor') {
        const pulse = 0.65 + Math.sin(this.time) * 0.25;
        const grad = ctx.createLinearGradient(this.x, this.y, this.x, this.y + this.h);
        grad.addColorStop(0, `rgba(255, 60, 90, ${pulse})`);
        grad.addColorStop(1, 'rgba(180, 0, 40, 0.95)');
        ctx.fillStyle = grad;
        ctx.fillRect(this.x, this.y, this.w, this.h);
        ctx.strokeStyle = '#ff99aa';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let px = this.x; px < this.x + this.w; px += 22) {
          ctx.moveTo(px, this.y + 4);
          ctx.lineTo(px + 11, this.y + Math.sin(this.time + px) * 4 + 4);
        }
        ctx.stroke();
      } else if (this.def.kind === 'saw') {
        // Track rail
        ctx.strokeStyle = 'rgba(255, 170, 0, 0.22)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (this.def.axis === 'x') {
          ctx.moveTo(this.def.x - this.def.range, this.def.y);
          ctx.lineTo(this.def.x + this.def.range, this.def.y);
        } else {
          ctx.moveTo(this.def.x, this.def.y - this.def.range);
          ctx.lineTo(this.def.x, this.def.y + this.def.range);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Spinning plasma saw
        ctx.translate(this.x, this.y);
        ctx.rotate(this.time * 4.5);
        ctx.shadowColor = '#ff3355';
        ctx.shadowBlur = 16;
        ctx.fillStyle = '#281018';
        ctx.strokeStyle = '#ff3355';
        ctx.lineWidth = 3;
        ctx.beginPath();
        const teeth = 8;
        for (let i = 0; i < teeth * 2; i++) {
          const ang = (i / (teeth * 2)) * Math.PI * 2;
          const rad = i % 2 === 0 ? this.r : this.r * 0.68;
          const px = Math.cos(ang) * rad;
          const py = Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffaa00';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (this.def.kind === 'crusher') {
        ctx.shadowColor = '#ff8800';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#221810';
        ctx.strokeStyle = '#ff8800';
        ctx.lineWidth = 3;
        ctx.fillRect(this.x, this.y, this.w, this.h);
        ctx.strokeRect(this.x, this.y, this.w, this.h);
        // Hazard chevrons
        ctx.fillStyle = '#ffaa00';
        ctx.fillRect(this.x + 8, this.y + this.h * 0.5 - 3, this.w - 16, 6);
      }
      ctx.restore();
    }
  }

  class MovingPlatform {
    constructor(def) {
      this.def = def;
      this.x = def.x;
      this.y = def.y;
      this.w = def.w;
      this.h = def.h;
      this.prevX = def.x;
      this.prevY = def.y;
      this.time = def.phase || 0;
      this.kind = 'catwalk';
    }

    update(dt) {
      this.prevX = this.x;
      this.prevY = this.y;
      this.time += dt * this.def.speed;
      const offset = Math.sin(this.time) * this.def.range;
      if (this.def.axis === 'x') this.x = this.def.x + offset;
      else this.y = this.def.y + offset;
    }

    get dx() {
      return this.x - this.prevX;
    }

    get dy() {
      return this.y - this.prevY;
    }
  }

  /* ==========================================================================
   * 10. MAIN GAME CONTROLLER & RENDERER
   * ========================================================================== */
  class RopeFighterGame {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.ctx = this.canvas.getContext('2d');

      this.sound = new SoundManager();
      this.saveData = SaveManager.load();
      this.sound.setConfig(this.saveData.settings.sound, this.saveData.settings.volume);

      this.effects = new EffectsManager();
      this.rope = new RopeSystem();

      this.state = 'menu'; // 'menu' | 'levels' | 'playing' | 'paused' | 'victory' | 'gameover'
      this.currentLevelIndex = 0;
      this.level = null;
      this.solids = [];
      this.movingPlatforms = [];
      this.hazards = [];
      this.enemies = [];
      this.player = null;

      this.score = 0;
      this.combo = 0;
      this.comboTimer = 0;
      this.timeRemaining = 0;
      this.elapsedTime = 0;
      this.hitstopTimer = 0;
      this.shakeTimer = 0;
      this.shakeIntensity = 0;
      this.victoryDelayTimer = 0;
      this.menuBgTime = 0;

      this.cam = { x: 0, y: 0 };
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;

      this.input = {
        left: false,
        right: false,
        reelIn: false,
        extendOut: false,
        wheelDelta: 0,
        mouseX: window.innerWidth * 0.5,
        mouseY: window.innerHeight * 0.4
      };

      this._cacheDOM();
      this._bindEvents();
      this._resize();
      this.effects.initAmbient(2200, 1100);
      this._refreshUI();
      this._applyTouchVisibility();

      this.lastFrameTime = performance.now();
      requestAnimationFrame((t) => this._loop(t));
    }

    _cacheDOM() {
      this.screens = {
        menu: document.getElementById('screen-menu'),
        levels: document.getElementById('screen-levels'),
        pause: document.getElementById('screen-pause'),
        victory: document.getElementById('screen-victory'),
        gameover: document.getElementById('screen-gameover'),
        howto: document.getElementById('modal-howto'),
        settings: document.getElementById('modal-settings')
      };
      this.hudLayer = document.getElementById('screen-hud');
      this.touchControlsEl = document.getElementById('touch-controls');

      this.dom = {
        menuSoundButton: document.getElementById('btn-menu-sound'),
        hudSoundButton: document.getElementById('btn-hud-sound'),
        menuSoundDot: document.getElementById('menu-sound-dot'),
        menuSoundLabel: document.getElementById('menu-sound-label'),
        levelCard2: document.getElementById('level-card-2'),
        l2LockNote: document.getElementById('l2-lock-note'),
        btnStartL2: document.getElementById('btn-start-level-2'),
        l1BestScore: document.getElementById('l1-best-score'),
        l1BestTime: document.getElementById('l1-best-time'),
        l2BestScore: document.getElementById('l2-best-score'),
        l2BestTime: document.getElementById('l2-best-time'),

        hudLevelCode: document.getElementById('hud-level-code'),
        hudLevelName: document.getElementById('hud-level-name'),
        hudHpText: document.getElementById('hud-hp-text'),
        hudHpTrack: document.querySelector('.hp-track'),
        hudHpFill: document.getElementById('hud-hp-fill'),
        hudHpTrail: document.getElementById('hud-hp-trail'),
        hudGrappleStatus: document.getElementById('hud-grapple-status'),
        hudComboBadge: document.getElementById('hud-combo-badge'),
        hudScore: document.getElementById('hud-score'),
        hudTimer: document.getElementById('hud-timer'),
        hudTimerCell: document.getElementById('hud-timer-cell'),
        hudEnemies: document.getElementById('hud-enemies'),
        hudSoundIcon: document.getElementById('hud-sound-icon'),
        hudBannerText: document.getElementById('hud-banner-text'),

        settingSound: document.getElementById('setting-sound'),
        settingVolume: document.getElementById('setting-volume'),
        settingShake: document.getElementById('setting-shake'),
        settingTouch: document.getElementById('setting-touch'),

        victoryHeading: document.getElementById('victory-heading'),
        victorySubtext: document.getElementById('victory-subtext'),
        victoryScore: document.getElementById('victory-score'),
        victoryTime: document.getElementById('victory-time'),
        btnVictoryNext: document.getElementById('btn-victory-next'),

        gameoverReason: document.getElementById('gameover-reason'),
        gameoverScore: document.getElementById('gameover-score'),
        gameoverEnemies: document.getElementById('gameover-enemies')
      };
    }

    _bindEvents() {
      window.addEventListener('resize', () => {
        this._resize();
        this._applyTouchVisibility();
      });
      window.addEventListener('blur', () => this._clearInputState());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this._clearInputState();
          if (this.state === 'playing') this.togglePause();
        }
      });

      // Unlock WebAudio on first gesture
      const unlock = () => this.sound.unlock();
      window.addEventListener('pointerdown', unlock, { once: true });
      window.addEventListener('keydown', unlock, { once: true });

      // Main Menu Buttons
      document.getElementById('btn-play').addEventListener('click', () => this.showScreen('levels'));
      document.getElementById('btn-howto').addEventListener('click', () => this.openModal('howto'));
      document.getElementById('btn-settings').addEventListener('click', () => this.openModal('settings'));
      document.getElementById('btn-menu-sound').addEventListener('click', () => this.toggleSound());

      // Level Select Buttons
      document.getElementById('btn-levels-back').addEventListener('click', () => this.showScreen('menu'));
      document.getElementById('btn-start-level-1').addEventListener('click', () => this.startLevel(0));
      document.getElementById('btn-start-level-2').addEventListener('click', () => {
        if (this.saveData.unlockedLevel >= 1) this.startLevel(1);
      });

      // Modals
      document.getElementById('btn-howto-close').addEventListener('click', () => this.closeModal('howto'));
      document.getElementById('btn-howto-ok').addEventListener('click', () => this.closeModal('howto'));
      document.getElementById('btn-settings-close').addEventListener('click', () => this.closeModal('settings'));
      document.getElementById('btn-settings-ok').addEventListener('click', () => this.closeModal('settings'));

      this.dom.settingSound.addEventListener('change', () => {
        this.saveData.settings.sound = this.dom.settingSound.checked;
        this.sound.setConfig(this.saveData.settings.sound, this.saveData.settings.volume);
        SaveManager.save(this.saveData);
        this._refreshUI();
      });

      this.dom.settingVolume.addEventListener('input', () => {
        this.saveData.settings.volume = Number(this.dom.settingVolume.value) / 100;
        this.sound.setConfig(this.saveData.settings.sound, this.saveData.settings.volume);
        SaveManager.save(this.saveData);
      });

      this.dom.settingShake.addEventListener('change', () => {
        this.saveData.settings.shake = this.dom.settingShake.checked;
        SaveManager.save(this.saveData);
      });

      this.dom.settingTouch.addEventListener('change', () => {
        this.saveData.settings.touch = this.dom.settingTouch.value;
        SaveManager.save(this.saveData);
        this._applyTouchVisibility();
      });

      document.getElementById('btn-reset-progress').addEventListener('click', () => {
        if (!window.confirm('Reset all unlocked levels and best scores?')) return;
        this.saveData.unlockedLevel = 0;
        this.saveData.bestScores = [0, 0];
        this.saveData.bestTimes = [null, null];
        SaveManager.save(this.saveData);
        this._refreshUI();
      });

      // HUD Buttons
      document.getElementById('btn-hud-sound').addEventListener('click', () => this.toggleSound());
      document.getElementById('btn-hud-restart').addEventListener('click', () => this.startLevel(this.currentLevelIndex));
      document.getElementById('btn-hud-pause').addEventListener('click', () => this.togglePause());

      // Pause Screen Buttons
      document.getElementById('btn-pause-resume').addEventListener('click', () => this.togglePause());
      document.getElementById('btn-pause-restart').addEventListener('click', () => this.startLevel(this.currentLevelIndex));
      document.getElementById('btn-pause-howto').addEventListener('click', () => this.openModal('howto'));
      document.getElementById('btn-pause-levels').addEventListener('click', () => this.showScreen('levels'));
      document.getElementById('btn-pause-menu').addEventListener('click', () => this.showScreen('menu'));

      // Victory Buttons
      document.getElementById('btn-victory-next').addEventListener('click', () => {
        if (this.currentLevelIndex < LEVELS.length - 1) {
          this.startLevel(this.currentLevelIndex + 1);
        } else {
          this.showScreen('levels');
        }
      });
      document.getElementById('btn-victory-replay').addEventListener('click', () => this.startLevel(this.currentLevelIndex));
      document.getElementById('btn-victory-levels').addEventListener('click', () => this.showScreen('levels'));
      document.getElementById('btn-victory-menu').addEventListener('click', () => this.showScreen('menu'));

      // Game Over Buttons
      document.getElementById('btn-gameover-retry').addEventListener('click', () => this.startLevel(this.currentLevelIndex));
      document.getElementById('btn-gameover-levels').addEventListener('click', () => this.showScreen('levels'));
      document.getElementById('btn-gameover-menu').addEventListener('click', () => this.showScreen('menu'));

      // Keyboard Controls
      window.addEventListener('keydown', (e) => this._onKeyDown(e));
      window.addEventListener('keyup', (e) => this._onKeyUp(e));

      // Mouse / Pointer Aiming & Actions on Canvas
      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      this.canvas.addEventListener('mousemove', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        this.input.mouseX = e.clientX - rect.left;
        this.input.mouseY = e.clientY - rect.top;
      });

      this.canvas.addEventListener('mousedown', (e) => {
        if (this.state !== 'playing') return;
        const rect = this.canvas.getBoundingClientRect();
        this.input.mouseX = e.clientX - rect.left;
        this.input.mouseY = e.clientY - rect.top;

        if (e.button === 0) {
          this._handleGrappleAction();
        } else if (e.button === 2) {
          this._handleAttackAction();
        }
      });

      this.canvas.addEventListener(
        'wheel',
        (e) => {
          if (this.state !== 'playing') return;
          e.preventDefault();
          if (this.rope.mode === 'attached') {
            this.input.wheelDelta += Math.sign(e.deltaY) * 44;
          }
        },
        { passive: false }
      );

      // Mobile Touch Controls
      this._bindTouchBtn('touch-left', (down) => (this.input.left = down));
      this._bindTouchBtn('touch-right', (down) => (this.input.right = down));
      this._bindTouchBtn('touch-jump', (down) => {
        if (down && this.state === 'playing' && this.player) this.player.triggerJump();
      });
      this._bindTouchBtn('touch-grapple', (down) => {
        if (down && this.state === 'playing') this._handleTouchGrapple();
      });
      this._bindTouchBtn('touch-attack', (down) => {
        if (down && this.state === 'playing') this._handleTouchAttack();
      });
    }

    _bindTouchBtn(id, handler) {
      const el = document.getElementById(id);
      if (!el) return;
      const start = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        this.sound.unlock();
        el.classList.add('active');
        handler(true);
        if (e.pointerId !== undefined) el.setPointerCapture(e.pointerId);
      };
      const end = (e) => {
        if (!el.classList.contains('active')) return;
        e.preventDefault();
        el.classList.remove('active');
        handler(false);
      };
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
    }

    _onKeyDown(e) {
      const code = e.code;
      if (code === 'Tab') {
        const dialog = document.querySelector('.screen--active[role="dialog"]');
        if (dialog) {
          const focusable = dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)');
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
            last.focus();
            e.preventDefault();
            return;
          }
          if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
            first.focus();
            e.preventDefault();
            return;
          }
        }
      }
      if (e.repeat && ['Escape', 'KeyM', 'KeyR'].includes(code)) return;
      if (this.state === 'playing' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'Escape') {
        if (this.screens.howto.classList.contains('screen--active')) {
          this.closeModal('howto');
          return;
        }
        if (this.screens.settings.classList.contains('screen--active')) {
          this.closeModal('settings');
          return;
        }
        if (this.state === 'playing' || this.state === 'paused') {
          this.togglePause();
        }
        return;
      }

      if (code === 'KeyM') {
        this.toggleSound();
        return;
      }

      if (this.state !== 'playing') return;

      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = true;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = true;
      if (code === 'KeyW' || code === 'ArrowUp') this.input.reelIn = true;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.extendOut = true;

      if (code === 'Space') {
        e.preventDefault();
        this.player.triggerJump();
      }
      if (code === 'KeyE') {
        this.rope.release(this.sound);
      }
      if (code === 'KeyR') {
        this.startLevel(this.currentLevelIndex);
      }
    }

    _onKeyUp(e) {
      const code = e.code;
      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = false;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = false;
      if (code === 'KeyW' || code === 'ArrowUp') this.input.reelIn = false;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.extendOut = false;
    }

    _clearInputState() {
      this.input.left = false;
      this.input.right = false;
      this.input.reelIn = false;
      this.input.extendOut = false;
      this.input.wheelDelta = 0;
      this.touchControlsEl.querySelectorAll('.touch-btn.active').forEach((button) => {
        button.classList.remove('active');
      });
    }

    _resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      this.canvas.width = Math.floor(this.viewW * dpr);
      this.canvas.height = Math.floor(this.viewH * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.level) {
        this.cam.x = clamp(this.cam.x, 0, Math.max(0, this.level.worldW - this.viewW));
        this.cam.y = clamp(this.cam.y, 0, Math.max(0, this.level.worldH - this.viewH));
      }
    }

    _applyTouchVisibility() {
      const mode = this.saveData.settings.touch;
      const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 820;
      const show = mode === 'on' || (mode === 'auto' && isTouch);
      this.touchControlsEl.classList.toggle('hidden', !show);
    }

    toggleSound() {
      this.sound.unlock();
      this.saveData.settings.sound = !this.saveData.settings.sound;
      this.sound.setConfig(this.saveData.settings.sound, this.saveData.settings.volume);
      SaveManager.save(this.saveData);
      this._refreshUI();
    }

    openModal(name) {
      this.modalReturnFocus = document.activeElement;
      this.screens[name].classList.add('screen--active');
      const firstFocusable = this.screens[name].querySelector('button:not(:disabled)');
      if (firstFocusable) firstFocusable.focus();
    }

    closeModal(name) {
      this.screens[name].classList.remove('screen--active');
      if (this.modalReturnFocus && this.modalReturnFocus.isConnected) {
        this.modalReturnFocus.focus();
      }
      this.modalReturnFocus = null;
    }

    showScreen(target) {
      Object.values(this.screens).forEach((s) => s.classList.remove('screen--active'));
      this.hudLayer.classList.remove('hud--active');

      if (target === 'playing') {
        this.state = 'playing';
        this.hudLayer.classList.add('hud--active');
      } else {
        this.state = target;
        if (this.screens[target]) {
          this.screens[target].classList.add('screen--active');
        }
      }
      this._refreshUI();
    }

    togglePause() {
      if (this.state === 'playing') {
        this._clearInputState();
        this.state = 'paused';
        this.screens.pause.classList.add('screen--active');
      } else if (this.state === 'paused') {
        this.state = 'playing';
        this.screens.pause.classList.remove('screen--active');
      }
    }

    _refreshUI() {
      const s = this.saveData.settings;
      this.dom.menuSoundButton.setAttribute('aria-pressed', String(s.sound));
      this.dom.hudSoundButton.setAttribute('aria-pressed', String(s.sound));
      this.dom.menuSoundDot.classList.toggle('sound-dot--off', !s.sound);
      this.dom.menuSoundLabel.textContent = s.sound ? 'SOUND: ON' : 'SOUND: OFF';
      this.dom.hudSoundIcon.textContent = s.sound ? 'SND' : 'MUTE';
      this.dom.settingSound.checked = s.sound;
      this.dom.settingVolume.value = Math.round(s.volume * 100);
      this.dom.settingShake.checked = s.shake;
      this.dom.settingTouch.value = s.touch;

      const unlocked = this.saveData.unlockedLevel >= 1;
      this.dom.levelCard2.classList.toggle('level-card--locked', !unlocked);
      this.dom.l2LockNote.classList.toggle('hidden', unlocked);
      this.dom.btnStartL2.disabled = !unlocked;
      this.dom.btnStartL2.textContent = unlocked ? 'DEPLOY' : 'LOCKED';

      this.dom.l1BestScore.textContent = `BEST SCORE: ${this.saveData.bestScores[0] || '--'}`;
      this.dom.l1BestTime.textContent =
        this.saveData.bestTimes[0] != null ? `BEST TIME: ${formatTime(this.saveData.bestTimes[0])}` : 'BEST TIME: --';
      this.dom.l2BestScore.textContent = `BEST SCORE: ${this.saveData.bestScores[1] || '--'}`;
      this.dom.l2BestTime.textContent =
        this.saveData.bestTimes[1] != null ? `BEST TIME: ${formatTime(this.saveData.bestTimes[1])}` : 'BEST TIME: --';
    }

    /* ==================== LEVEL INITIALIZATION ==================== */
    startLevel(index) {
      const def = LEVELS[index] || LEVELS[0];
      this.currentLevelIndex = def.id;
      this.level = def;

      this.movingPlatforms = def.movingPlatforms.map((m) => new MovingPlatform(m));
      this.solids = [...def.platforms, ...this.movingPlatforms];
      this.hazards = def.hazards.map((h) => new DynamicHazard(h));
      this.enemies = def.enemies.map((e) => new Enemy(e.type, e.x, e.y));

      this.player = new Player(def.spawn.x, def.spawn.y);
      this.rope.reset();
      this.effects.clearCombat();
      this.effects.initAmbient(def.worldW, def.worldH);

      this.score = 0;
      this.combo = 0;
      this.comboTimer = 0;
      this.timeRemaining = def.timeLimit;
      this.elapsedTime = 0;
      this.hitstopTimer = 0;
      this.shakeTimer = 0;
      this.victoryDelayTimer = 0;

      // Reset held keys so restart is completely clean
      this.input.left = false;
      this.input.right = false;
      this.input.reelIn = false;
      this.input.extendOut = false;
      this.input.wheelDelta = 0;

      this.cam.x = clamp(this.player.cx - this.viewW * 0.5, 0, Math.max(0, def.worldW - this.viewW));
      this.cam.y = clamp(this.player.cy - this.viewH * 0.55, 0, Math.max(0, def.worldH - this.viewH));

      this.dom.hudLevelCode.textContent = def.code;
      this.dom.hudLevelName.textContent = def.name;
      this.dom.hudHpTrail.style.width = '100%';

      this.showScreen('playing');
      this._syncHUD();
    }

    /* ==================== COMBAT & GRAPPLE ACTIONS ==================== */
    _getWorldAim() {
      return {
        x: this.input.mouseX + this.cam.x,
        y: this.input.mouseY + this.cam.y
      };
    }

    _handleGrappleAction() {
      if (this.rope.mode === 'attached') {
        // Re-grapple cleanly or release if clicking right on active pivot
        const aim = this._getWorldAim();
        const activePivot = this.rope.pivots[this.rope.pivots.length - 1];
        if (activePivot && dist(aim.x, aim.y, activePivot.x, activePivot.y) < 35) {
          this.rope.release(this.sound);
          return;
        }
        this.rope.release();
      }
      if (this.rope.mode === 'grabbed_enemy') {
        this.rope.release();
      }
      const aim = this._getWorldAim();
      this.rope.shootAnchor(this.player, aim.x, aim.y, this.level.anchors, this.solids, this.effects, this.sound);
    }

    _handleAttackAction() {
      const aim = this._getWorldAim();
      const result = this.rope.grabOrAttackEnemy(this.player, aim.x, aim.y, this.enemies, this.solids, this);
      if (result === 'whip') {
        this._performWhipStrike(aim.x, aim.y);
      }
    }

    _handleTouchGrapple() {
      if (this.rope.mode === 'attached') {
        this.rope.release(this.sound);
        return;
      }
      // Smart-select best forward/overhead anchor
      let best = null;
      let bestScore = Infinity;
      for (let i = 0; i < this.level.anchors.length; i++) {
        const a = this.level.anchors[i];
        const d = dist(this.player.cx, this.player.cy, a.x, a.y);
        if (d > MAX_ROPE_LENGTH || d < 45) continue;
        const forwardBias = Math.sign(a.x - this.player.cx) === this.player.facing ? -120 : 60;
        const score = d + forwardBias + (a.y < this.player.cy ? -80 : 120);
        if (score < bestScore) {
          bestScore = score;
          best = a;
        }
      }
      if (best) {
        this.rope.shootAnchor(this.player, best.x, best.y, this.level.anchors, this.solids, this.effects, this.sound);
      } else {
        this.rope.blockedTimer = 0.7;
        this.rope.setStatus('NO ANCHOR', 'status-blocked');
        this.sound.ropeBlocked();
      }
    }

    _handleTouchAttack() {
      if (this.rope.mode === 'grabbed_enemy' && this.rope.grabbedEnemy) {
        const tx = this.player.cx + this.player.facing * 280;
        const ty = this.player.cy - 60;
        this.rope.throwGrabbedEnemy(this.player, tx, ty, this);
        return;
      }
      // Smart-target nearest visible enemy
      let nearest = null;
      let minD = ENEMY_HOOK_RANGE;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        const d = dist(this.player.cx, this.player.cy, e.cx, e.cy);
        const blocked = this.solids.some((solid) => {
          const hit = segmentVsAABB(this.player.cx, this.player.cy - 6, e.cx, e.cy, solid, -2);
          return hit && hit.t < 0.95;
        });
        if (d < minD && !blocked) {
          minD = d;
          nearest = e;
        }
      }
      if (nearest) {
        const result = this.rope.grabOrAttackEnemy(
          this.player,
          nearest.cx,
          nearest.cy,
          this.enemies,
          this.solids,
          this
        );
        if (result === 'whip') this._performWhipStrike(nearest.cx, nearest.cy);
      } else {
        this._performWhipStrike(this.player.cx + this.player.facing * 120, this.player.cy);
      }
    }

    _performWhipStrike(aimX, aimY) {
      const px = this.player.cx;
      const py = this.player.cy - 6;
      const dx = aimX - px;
      const dy = aimY - py;
      const len = Math.hypot(dx, dy) || 1;
      const dirX = dx / len;
      const dirY = dy / len;
      const reach = 135;

      this.player.facing = dirX >= 0 ? 1 : -1;
      this.player.attackAnimTimer = 0.24;
      this.rope.whipAnim = {
        x1: px,
        y1: py,
        x2: px + dirX * reach,
        y2: py + dirY * reach,
        life: 0.16,
        maxLife: 0.16,
        color: '#00e5ff'
      };
      this.sound.ropeShoot();

      let hitAny = false;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        const dSeg = pointToSegmentDist(e.cx, e.cy, px, py, px + dirX * reach, py + dirY * reach);
        const blocked = this.solids.some((solid) => {
          const hit = segmentVsAABB(px, py, e.cx, e.cy, solid, -1);
          return hit && hit.t < 0.98;
        });
        if (dSeg <= 46 && !blocked) {
          hitAny = true;
          e.takeDamage(20, dirX * 360, -210, this, '#00e5ff');
          this.effects.spawnShockwave(e.cx, e.cy, '#00e5ff', 38);
          this.addScore(50);
        }
      }
      if (hitAny) {
        this.sound.hitImpact(false);
        this.addShake(4);
        this.hitstopTimer = 0.035;
      }
    }

    onEnemyKilled(enemy) {
      this.combo += 1;
      this.comboTimer = 3.8;
      const mult = Math.min(4, this.combo);
      const pts = enemy.spec.score * mult;
      this.score += pts;
      this.effects.spawnText(enemy.cx, enemy.y - 34, `+${pts} (${mult}x)`, '#00ff88', 1.2);
      if (this.rope.grabbedEnemy === enemy) {
        this.rope.release();
      }
    }

    addScore(points) {
      this.score += points;
    }

    addShake(intensity) {
      if (!this.saveData.settings.shake) return;
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
      this.shakeTimer = 0.18;
    }

    /* ==================== MAIN LOOP ==================== */
    _loop(now) {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(rawDt, 0.033);

      if (this.state === 'playing') {
        this._updateGameplay(dt);
      } else {
        this.menuBgTime += dt;
        this.effects.update(dt, 2200, 1100);
      }

      this._render();
      requestAnimationFrame((t) => this._loop(t));
    }

    _updateGameplay(dt) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
        return;
      }

      if (this.shakeTimer > 0) {
        this.shakeTimer -= dt;
        if (this.shakeTimer <= 0) this.shakeIntensity = 0;
      }

      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 0;
      }

      // Countdown Timer (paused during victory celebration)
      if (!this.player.victoryMode) {
        this.elapsedTime += dt;
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        if (this.timeRemaining <= 0) {
          this._triggerGameOver('Time expired before all hostiles were defeated.');
          return;
        }
      }

      // Moving Platforms
      for (let i = 0; i < this.movingPlatforms.length; i++) {
        const mp = this.movingPlatforms[i];
        mp.update(dt);
        // Carry grounded player smoothly
        if (
          this.player.grounded &&
          this.player.x + this.player.w > mp.x &&
          this.player.x < mp.x + mp.w &&
          Math.abs(this.player.y + this.player.h - mp.y) < 5
        ) {
          this.player.x += mp.dx;
          this.player.y += mp.dy;
        }
        for (let j = 0; j < this.enemies.length; j++) {
          const enemy = this.enemies[j];
          if (
            !enemy.dead &&
            enemy.grounded &&
            enemy.x + enemy.w > mp.x &&
            enemy.x < mp.x + mp.w &&
            Math.abs(enemy.y + enemy.h - mp.y) < 5
          ) {
            enemy.x += mp.dx;
            enemy.y += mp.dy;
          }
        }
      }

      // Dynamic Hazards
      for (let i = 0; i < this.hazards.length; i++) {
        const hz = this.hazards[i];
        hz.update(dt);
        if (!this.player.victoryMode && hz.overlaps(this.player)) {
          const pushDir = this.player.cx < hz.x + hz.w * 0.5 ? -1 : 1;
          this.player.takeDamage(hz.damage, pushDir * 320, -340, this);
        }
      }

      // Player & Rope Physics
      this.player.update(dt, this.input, this.solids, this.level.jumpPads, this.rope, this);
      this.rope.update(dt, this.player, this.solids, this.input, this);

      // Keep player inside world bounds safety
      if (this.player.y > this.level.worldH + 120) {
        this.player.takeDamage(100, 0, 0, this);
      }

      // Update Enemies
      let aliveCount = 0;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.dead) {
          e.update(dt, this.player, this.solids, this.hazards, this.enemies, this);
          if (!e.dead) aliveCount++;
        }
      }

      // Effects
      this.effects.update(dt, this.level.worldW, this.level.worldH);

      // Camera smooth follow with velocity look-ahead
      const targetCamX = clamp(
        this.player.cx + this.player.vx * 0.18 - this.viewW * 0.5,
        0,
        Math.max(0, this.level.worldW - this.viewW)
      );
      const targetCamY = clamp(
        this.player.cy + this.player.vy * 0.08 - this.viewH * 0.54,
        0,
        Math.max(0, this.level.worldH - this.viewH)
      );
      this.cam.x = lerp(this.cam.x, targetCamX, clamp(dt * 7.5, 0, 1));
      this.cam.y = lerp(this.cam.y, targetCamY, clamp(dt * 6.5, 0, 1));

      // Check defeat
      if (this.player.hp <= 0) {
        this._triggerGameOver('Your fighter fell in combat.');
        return;
      }

      // Check victory (celebrate briefly with Victory animation!)
      if (aliveCount === 0 && !this.player.victoryMode) {
        this.player.victoryMode = true;
        this.rope.release();
        this.victoryDelayTimer = 1.35;
        this.effects.spawnShockwave(this.player.cx, this.player.cy, '#00ff88', 90);
        this.effects.spawnSparks(this.player.cx, this.player.cy - 20, '#00ff88', 28, 380);
        this.effects.spawnText(this.player.cx, this.player.y - 36, 'ARENA CLEARED!', '#00ff88', 1.35);
        this.sound.victory();
      }

      if (this.player.victoryMode) {
        this.victoryDelayTimer -= dt;
        if (this.victoryDelayTimer <= 0) {
          this._triggerVictory();
          return;
        }
      }

      this._syncHUD(aliveCount);
    }

    _syncHUD(aliveCount = null) {
      if (!this.player) return;
      const alive =
        aliveCount !== null ? aliveCount : this.enemies.filter((e) => !e.dead).length;

      const hpPct = (this.player.hp / this.player.maxHp) * 100;
      this.dom.hudHpText.textContent = `${Math.ceil(this.player.hp)} / ${this.player.maxHp}`;
      this.dom.hudHpTrack.setAttribute('aria-valuemax', String(this.player.maxHp));
      this.dom.hudHpTrack.setAttribute('aria-valuenow', String(Math.ceil(this.player.hp)));
      this.dom.hudHpFill.style.width = `${hpPct}%`;
      this.dom.hudHpTrail.style.width = `${hpPct}%`;
      this.dom.hudHpFill.classList.toggle('hp-low', hpPct <= 30);

      this.dom.hudGrappleStatus.textContent = this.rope.statusText;
      this.dom.hudGrappleStatus.className = `grapple-pill ${this.rope.statusClass}`;

      if (this.combo > 1) {
        this.dom.hudComboBadge.textContent = `x${Math.min(4, this.combo)} COMBO`;
        this.dom.hudComboBadge.classList.remove('hidden');
      } else {
        this.dom.hudComboBadge.classList.add('hidden');
      }

      this.dom.hudScore.textContent = String(this.score).padStart(4, '0');
      this.dom.hudTimer.textContent = formatTime(this.timeRemaining);
      this.dom.hudTimerCell.classList.toggle('timer-warn', this.timeRemaining <= 35 && this.timeRemaining > 15);
      this.dom.hudTimerCell.classList.toggle('timer-crit', this.timeRemaining <= 15);
      this.dom.hudEnemies.textContent = String(alive);

      // Update tutorial/objective banner based on player X position
      for (let i = 0; i < this.level.tutorialSteps.length; i++) {
        const step = this.level.tutorialSteps[i];
        if (this.player.cx >= step.minX && this.player.cx <= step.maxX) {
          if (this.dom.hudBannerText.textContent !== step.banner) {
            this.dom.hudBannerText.textContent = step.banner;
          }
          break;
        }
      }
    }

    _triggerVictory() {
      const timeBonus = Math.round(this.timeRemaining * 10);
      const hpBonus = Math.round(this.player.hp * 5);
      const finalScore = this.score + timeBonus + hpBonus;
      const idx = this.currentLevelIndex;

      if (idx + 1 > this.saveData.unlockedLevel && idx + 1 < LEVELS.length) {
        this.saveData.unlockedLevel = idx + 1;
      }
      if (finalScore > this.saveData.bestScores[idx]) {
        this.saveData.bestScores[idx] = finalScore;
      }
      if (this.saveData.bestTimes[idx] == null || this.elapsedTime < this.saveData.bestTimes[idx]) {
        this.saveData.bestTimes[idx] = this.elapsedTime;
      }
      SaveManager.save(this.saveData);

      this.dom.victoryHeading.textContent =
        idx === 0 ? 'TRAINING ARENA CLEARED!' : 'CHAOS ARENA CONQUERED!';
      this.dom.victorySubtext.textContent =
        idx === 0
          ? `Time Bonus +${timeBonus} | Health Bonus +${hpBonus} — Level 2: Chaos Arena Unlocked!`
          : `All Arena Sectors Completed! Time Bonus +${timeBonus} | Health Bonus +${hpBonus}`;
      this.dom.victoryScore.textContent = finalScore.toLocaleString();
      this.dom.victoryTime.textContent = formatTime(this.elapsedTime);

      const hasNext = idx < LEVELS.length - 1;
      this.dom.btnVictoryNext.classList.toggle('hidden', !hasNext);
      this.showScreen('victory');
    }

    _triggerGameOver(reason) {
      this.rope.release();
      this.sound.gameOver();
      const alive = this.enemies.filter((e) => !e.dead).length;
      this.dom.gameoverReason.textContent = reason;
      this.dom.gameoverScore.textContent = this.score.toLocaleString();
      this.dom.gameoverEnemies.textContent = String(alive);
      this.showScreen('gameover');
    }

    /* ==================== RENDERING ==================== */
    _render() {
      const ctx = this.ctx;
      const w = this.viewW;
      const h = this.viewH;

      ctx.clearRect(0, 0, w, h);

      if (!this.level || this.state === 'menu' || this.state === 'levels') {
        this._renderMenuBackground(ctx, w, h);
        return;
      }

      // 1. Industrial Backdrop & Parallax Skyline
      this._renderArenaBackdrop(ctx, w, h, this.level.theme);

      // 2. World Space
      ctx.save();
      let sx = 0;
      let sy = 0;
      if (this.shakeTimer > 0) {
        sx = (Math.random() - 0.5) * this.shakeIntensity * 2;
        sy = (Math.random() - 0.5) * this.shakeIntensity * 2;
      }
      ctx.translate(-this.cam.x + sx, -this.cam.y + sy);

      // Ambient rain/embers
      this.effects.drawAmbient(ctx, this.cam.x, this.cam.y, w, h);

      // In-world Tutorial Signs
      this._renderWorldSigns(ctx);

      // Platforms & Static Obstacles
      this._renderSolids(ctx);

      // Jump Pads
      this._renderJumpPads(ctx);

      // Hazards
      for (let i = 0; i < this.hazards.length; i++) {
        this.hazards[i].draw(ctx);
      }

      // Anchors
      this._renderAnchors(ctx);

      // Rope (behind/connected to player)
      this.rope.draw(ctx, this.player);

      // Enemies
      for (let i = 0; i < this.enemies.length; i++) {
        this.enemies[i].draw(ctx);
      }

      // Player
      this.player.draw(ctx, this.rope);

      // Particles & Shockwaves
      this.effects.draw(ctx);

      // Aim Reticle & Lock-on indicator
      if (this.state === 'playing') {
        this._renderAimReticle(ctx);
      }

      ctx.restore();
    }

    _renderMenuBackground(ctx, w, h) {
      this._renderArenaBackdrop(ctx, w, h, 'rooftop', this.menuBgTime * 22);
      this.effects.drawAmbient(ctx, 0, 0, w, h);

      // Animated silhouetted grappling hook arc on menu background
      const ax = w * 0.5;
      const ay = h * 0.14;
      const ang = Math.sin(this.menuBgTime * 1.45) * 0.72;
      const len = Math.min(h * 0.42, 310);
      const px = ax + Math.sin(ang) * len;
      const py = ay + Math.cos(ang) * len;

      ctx.save();
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(px, py);
      ctx.stroke();

      ctx.fillStyle = '#ffaa00';
      ctx.beginPath();
      ctx.arc(ax, ay, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#00e5ff';
      ctx.beginPath();
      ctx.arc(px, py, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _renderArenaBackdrop(ctx, w, h, theme = 'rooftop', customShift = null) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      if (theme === 'foundry') {
        grad.addColorStop(0, '#0a070d');
        grad.addColorStop(0.55, '#170f1c');
        grad.addColorStop(1, '#090b10');
      } else {
        grad.addColorStop(0, '#050912');
        grad.addColorStop(0.55, '#0d1726');
        grad.addColorStop(1, '#060a10');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const shift = customShift !== null ? customShift : this.cam.x;

      // Distant industrial skyline / subterranean towers
      ctx.save();
      for (let i = 0; i < 16; i++) {
        const bw = 90 + ((i * 53) % 80);
        const bh = 180 + ((i * 97) % 280);
        const bx = ((i * 190 - shift * 0.18) % (w + 380)) - 140;
        const by = h - bh;

        ctx.fillStyle = theme === 'foundry' ? '#130c18' : '#0a121f';
        ctx.fillRect(bx, by, bw, bh);

        // Flickering industrial windows / vents
        ctx.fillStyle =
          theme === 'foundry'
            ? 'rgba(255, 110, 40, 0.22)'
            : i % 2 === 0
            ? 'rgba(0, 229, 255, 0.16)'
            : 'rgba(255, 170, 0, 0.14)';
        for (let wy = by + 24; wy < h - 40; wy += 36) {
          for (let wx = bx + 14; wx < bx + bw - 20; wx += 24) {
            if (((wx + wy + i) % 5) !== 0) {
              ctx.fillRect(wx, wy, 9, 14);
            }
          }
        }
      }

      // Midground steel girders
      ctx.strokeStyle = theme === 'foundry' ? 'rgba(255, 100, 40, 0.08)' : 'rgba(0, 229, 255, 0.07)';
      ctx.lineWidth = 4;
      for (let gx = -((shift * 0.38) % 280); gx < w + 280; gx += 280) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      ctx.restore();
    }

    _renderWorldSigns(ctx) {
      const signs = this.level.worldSigns || [];
      ctx.save();
      for (let i = 0; i < signs.length; i++) {
        const s = signs[i];
        ctx.fillStyle = 'rgba(8, 15, 25, 0.8)';
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(s.x - 180, s.y - 28, 360, 54, 10);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.font = '800 13px "Segoe UI", sans-serif';
        ctx.fillStyle = '#00e5ff';
        ctx.fillText(s.title, s.x, s.y - 6);

        ctx.font = '600 11px "Segoe UI", sans-serif';
        ctx.fillStyle = '#cfe5f7';
        ctx.fillText(s.sub, s.x, s.y + 14);
      }
      ctx.restore();
    }

    _renderSolids(ctx) {
      ctx.save();
      for (let i = 0; i < this.solids.length; i++) {
        const s = this.solids[i];
        if (s.kind === 'wall' || s.kind === 'ceiling') {
          ctx.fillStyle = '#0e1520';
          ctx.fillRect(s.x, s.y, s.w, s.h);
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
          ctx.lineWidth = 2;
          ctx.strokeRect(s.x, s.y, s.w, s.h);
        } else if (s.kind === 'catwalk') {
          ctx.fillStyle = '#182436';
          ctx.fillRect(s.x, s.y, s.w, s.h);
          ctx.fillStyle = '#00e5ff';
          ctx.fillRect(s.x, s.y, s.w, 3);
          ctx.strokeStyle = '#334d6e';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(s.x, s.y, s.w, s.h);
        } else if (s.kind === 'obstacle') {
          ctx.fillStyle = '#1c2636';
          ctx.fillRect(s.x, s.y, s.w, s.h);
          ctx.strokeStyle = '#ffaa00';
          ctx.lineWidth = 2;
          ctx.strokeRect(s.x, s.y, s.w, s.h);
          // Caution stripe
          ctx.fillStyle = 'rgba(255, 170, 0, 0.28)';
          ctx.fillRect(s.x + 4, s.y + 6, s.w - 8, 8);
        } else if (s.kind === 'safety') {
          ctx.fillStyle = '#10221c';
          ctx.fillRect(s.x, s.y, s.w, s.h);
          ctx.fillStyle = '#00ff88';
          ctx.fillRect(s.x, s.y, s.w, 3);
        } else {
          // Main industrial deck
          ctx.fillStyle = '#121b28';
          ctx.fillRect(s.x, s.y, s.w, s.h);
          ctx.fillStyle = '#253952';
          ctx.fillRect(s.x, s.y, s.w, 7);
          ctx.fillStyle = 'rgba(0, 229, 255, 0.65)';
          ctx.fillRect(s.x, s.y, s.w, 2);
        }
      }
      ctx.restore();
    }

    _renderJumpPads(ctx) {
      const pads = this.level.jumpPads || [];
      ctx.save();
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        ctx.shadowColor = '#00ff88';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#00ff88';
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.font = '800 10px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('RECOVERY PAD', p.x + p.w * 0.5, p.y - 8);
      }
      ctx.restore();
    }

    _renderAnchors(ctx) {
      const anchors = this.level.anchors;
      const aim = this._getWorldAim();
      const lockedAnchor =
        this.state === 'playing'
          ? this.rope.findTargetAnchor(this.player, aim.x, aim.y, anchors, this.solids)
          : null;

      ctx.save();
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        const inRange = dist(this.player.cx, this.player.cy, a.x, a.y) <= MAX_ROPE_LENGTH;
        const isLocked = lockedAnchor === a;

        // Mounting strut
        ctx.strokeStyle = 'rgba(130, 175, 220, 0.22)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(a.x, 36);
        ctx.lineTo(a.x, a.y);
        ctx.stroke();

        // Outer ring
        ctx.shadowColor = isLocked ? '#00ff88' : inRange ? '#00e5ff' : 'transparent';
        ctx.shadowBlur = isLocked ? 20 : inRange ? 12 : 0;
        ctx.strokeStyle = isLocked ? '#00ff88' : inRange ? '#00e5ff' : '#4a607a';
        ctx.lineWidth = isLocked ? 3.5 : 2.5;
        ctx.beginPath();
        ctx.arc(a.x, a.y, isLocked ? 18 : 13, 0, Math.PI * 2);
        ctx.stroke();

        // Core
        ctx.fillStyle = isLocked ? '#ffffff' : inRange ? '#ffaa00' : '#35485e';
        ctx.beginPath();
        ctx.arc(a.x, a.y, 5.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '700 10px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = inRange ? '#dff7ff' : '#8291a3';
        ctx.fillText(a.label, a.x, a.y + 31);
      }
      ctx.restore();
    }

    _renderAimReticle(ctx) {
      const aim = this._getWorldAim();
      const lockedEnemy = this.rope.findTargetEnemy(this.player, aim.x, aim.y, this.enemies, this.solids);
      const lockedAnchor = this.rope.findTargetAnchor(this.player, aim.x, aim.y, this.level.anchors, this.solids);

      ctx.save();
      // Subtle aim line from player hand
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.18)';
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(this.player.cx, this.player.cy - 6);
      ctx.lineTo(aim.x, aim.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Enemy target lock ring
      if (lockedEnemy && this.rope.mode !== 'grabbed_enemy') {
        ctx.strokeStyle = '#ff3355';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(lockedEnemy.cx, lockedEnemy.cy, 28, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crosshair at cursor
      const col = lockedEnemy ? '#ff3355' : lockedAnchor ? '#00ff88' : '#00e5ff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(aim.x, aim.y, 10, 0, Math.PI * 2);
      ctx.moveTo(aim.x - 15, aim.y);
      ctx.lineTo(aim.x - 6, aim.y);
      ctx.moveTo(aim.x + 6, aim.y);
      ctx.lineTo(aim.x + 15, aim.y);
      ctx.moveTo(aim.x, aim.y - 15);
      ctx.lineTo(aim.x, aim.y - 6);
      ctx.moveTo(aim.x, aim.y + 6);
      ctx.lineTo(aim.x, aim.y + 15);
      ctx.stroke();
      ctx.restore();
    }
  }

  /* ==========================================================================
   * BOOTSTRAP
   * ========================================================================== */
  window.addEventListener('DOMContentLoaded', () => {
    window.__ROPE_FIGHTER__ = new RopeFighterGame();
  });
})();
