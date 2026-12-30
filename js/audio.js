/**
 * Procedural Web Audio Synthesizer (Zero external audio files)
 * รองรับเสียงครบทั้ง 7 แบบ + จัดการ Browser Autoplay Policy
 */

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;
    this._starCombo = 0;
    this._lastStarAt = 0;
  }

  /**
   * ปลดล็อก AudioContext เมื่อผู้ใช้คลิก/แตะหน้าจอครั้งแรก
   */
  async unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.muted) this.stopWindLoop();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopWindLoop();
    return this.muted;
  }

  isMuted() {
    return this.muted;
  }

  _ready() {
    return Boolean(!this.muted && this.ctx && this.ctx.state === 'running');
  }

  /**
   * 1. Whoosh — ตอนปล่อยเครื่องบิน
   */
  playWhoosh() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const duration = 0.28;

    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(420, now + duration);
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  /**
   * 2. Turbo Sweep — ลอด Tailwind Ring (+300m)
   */
  playTurbo() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(1120, now + 0.28);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, now);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  playItem(kind) {
    if (!this._ready()) return;
    const [start, end, duration, shape] = {
      rocket: [80, 680, 0.46, 'triangle'],
      storm: [280, 37, 0.6, 'triangle'],
      magnet: [400, 1600, 0.32, 'sine'],
      shield: [2600, 410, 0.21, 'triangle'],
      barrier: [170, 820, 0.28, 'sine'],
      gold: [560, 2040, 0.55, 'sine'],
      zap: [1700, 110, 0.25, 'sawtooth'],
      strike: [640, 46, 0.31, 'sawtooth'],
    }[kind] || [380, 760, 0.24, 'sine'];
    const t = this.ctx.currentTime,
      o = this.ctx.createOscillator(),
      g = this.ctx.createGain();
    o.type = shape;
    o.frequency.setValueAtTime(start, t);
    o.frequency.exponentialRampToValueAtTime(end, t + duration);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.055, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t);
    o.stop(t + duration);
  }

  playRingTick() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const bell = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    bell.frequency.setValueAtTime(1190, t);
    bell.frequency.exponentialRampToValueAtTime(1850, t + 0.047);
    gain.gain.setValueAtTime(0.026, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.083);
    bell.connect(gain);
    gain.connect(this.ctx.destination);
    bell.start(t);
    bell.stop(t + 0.085);
  }

  /**
   * 3. Sparkle Chime — เก็บ Star Ring (ไล่ระดับเสียงขึ้นตามคอมโบ)
   */
  playStarChime() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const ms = Date.now();
    if (ms - this._lastStarAt < 2500) {
      this._starCombo = Math.min(5, this._starCombo + 1);
    } else {
      this._starCombo = 0;
    }
    this._lastStarAt = ms;

    const baseFreqs = [659.25, 783.99, 880, 987.77, 1046.5, 1174.66];
    const f1 = baseFreqs[this._starCombo] || 659.25;
    const f2 = f1 * 1.25;

    [f1, f2].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.2, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  /**
   * 4. Soft Boing — ชนเมฆนุ่ม
   */
  playCloudBoing() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.24);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /**
   * 5. Silly Chirp/Pop — ชนนกหรือลูกโป่งการ์ตูน
   */
  playBirdPop() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.16);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /**
   * 6. Fanfare & Pop — ทำลายสถิติใหม่ / ขึ้นอันดับ 1
   */
  playFanfare() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6

    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const t0 = now + idx * 0.095;
      const dur = idx === notes.length - 1 ? 0.52 : 0.2;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.22, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    });
  }

  /**
   * 7. Countdown Beep — 3-2-1-GO (โหมด Round)
   */
  playCountdownBeep(isGo = false) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    if (isGo) {
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.18);
    }

    const dur = isGo ? 0.34 : 0.16;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  /**
   * 8. Paper Fold Crisp — เสียงพับกระดาษฟึ่บๆ น่ารักตอนเด็กพับจรวด 3D
   */
  playPaperFold() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const duration = 0.16;

    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.sin((i / bufferSize) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + duration);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  /**
   * 9. Speed-Reactive Flight Wind Loop (เสียงลมร่อนตามความเร็วเครื่องบิน)
   */
  startWindLoop() {
    if (!this._ready() || this._windLoop) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 380;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.001;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this._windLoop = { src, filter, gain };
  }

  updateWindLoop(speed = 35, isBoosting = false) {
    if (!this._ready()) {
      this.stopWindLoop();
      return;
    }
    if (!this._windLoop) this.startWindLoop();
    if (!this._windLoop) return;

    const now = this.ctx.currentTime;
    const norm = Math.max(0, Math.min(1, (speed - 20) / 55));
    const targetFreq = 240 + norm * 680 + (isBoosting ? 320 : 0);
    const targetGain = 0.02 + norm * 0.055 + (isBoosting ? 0.03 : 0);

    this._windLoop.filter.frequency.setTargetAtTime(targetFreq, now, 0.08);
    this._windLoop.gain.gain.setTargetAtTime(targetGain, now, 0.08);
  }

  stopWindLoop() {
    if (!this._windLoop) return;
    try {
      this._windLoop.src.stop();
      this._windLoop.src.disconnect();
      this._windLoop.filter.disconnect();
      this._windLoop.gain.disconnect();
    } catch {
      // ignore
    }
    this._windLoop = null;
  }

  /**
   * 10. Biome Transition Swell (คอร์ดระยิบตอนเปลี่ยนฉาก 4 Biome)
   */
  playBiomeSwell() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 587.33, 783.99, 1174.66]; // G4 D5 G5 D6
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.11, t0 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.65);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.68);
    });
  }

  /**
   * 11. Soft Paper Landing Thump (เสียงลงจอดนุ่มๆ)
   */
  playLandingThump() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.18);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  /**
   * 12. Airport Airspace Clear Chime ("ติ๊ง-ต่อง!" น่านฟ้าว่างแล้ว!)
   */
  playAirspaceClear() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    [659.25, 880.0].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.16;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.18, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }

  /**
   * 13. Cartoon Paper Bonk + Crumple (ชนอุปสรรค — เสียงโป๊ก+กระดาษยับน่ารักไม่รุนแรง)
   */
  playObstacleBonk() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;

    // 1. Soft playful boing/bonk
    const osc = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.18);
    g1.gain.setValueAtTime(0.32, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g1);
    g1.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);

    // 2. Crisp paper crumple burst
    const dur = 0.18;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1350;
    bp.Q.value = 1.2;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.28, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(bp);
    bp.connect(g2);
    g2.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + dur);
  }

  /**
   * 14. Near-Miss Thrill Zip + Ping (เฉียดอุปสรรคหวุดหวิด +50!)
   */
  playNearMissWhoosh() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }
}
