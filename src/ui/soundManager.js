/**
 * SoundManager — Efek suara catur halus berbasis Web Audio API (0 file eksternal).
 * Mendukung langkah biasa, capture, check, castle, promosi, dan akhir game,
 * dengan preferensi Mute/Unmute yang disimpan di localStorage.
 */

const STORAGE_KEY = 'penelaah_sfx_muted';

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = this._loadMuteState();
    this._noiseBuffer = null;
  }

  _loadMuteState() {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      localStorage.setItem(STORAGE_KEY, String(this.muted));
    } catch {
      // Abaikan jika storage tidak tersedia
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _ensureContext() {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this._noiseBuffer) {
      // Buat white noise buffer pendek (80ms) untuk tekstur "thock" bidak kayu
      const length = Math.floor(this.ctx.sampleRate * 0.08);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25));
      }
      this._noiseBuffer = buffer;
    }
    return this.ctx;
  }

  /**
   * Suara "thock" kayu lembut untuk pijakan bidak di papan.
   */
  _playWoodTap(ctx, startTime, { pitch = 165, gain = 0.22, brightness = 900 } = {}) {
    // Komponen body rendah (sine drop)
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(48, pitch * 0.45), startTime + 0.055);

    oscGain.gain.setValueAtTime(0.0001, startTime);
    oscGain.gain.linearRampToValueAtTime(gain, startTime + 0.004);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.065);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + 0.07);

    // Komponen transient kayu (filtered noise burst)
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(brightness, startTime);
    filter.Q.setValueAtTime(1.4, startTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(gain * 0.7, startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(startTime);
    noise.stop(startTime + 0.05);
  }

  playMove() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    this._playWoodTap(ctx, ctx.currentTime, { pitch: 170, gain: 0.2, brightness: 850 });
  }

  playCapture() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._playWoodTap(ctx, now, { pitch: 135, gain: 0.3, brightness: 1350 });
    this._playWoodTap(ctx, now + 0.018, { pitch: 220, gain: 0.16, brightness: 1700 });
  }

  playCastle() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._playWoodTap(ctx, now, { pitch: 165, gain: 0.2, brightness: 850 });
    this._playWoodTap(ctx, now + 0.085, { pitch: 195, gain: 0.18, brightness: 1050 });
  }

  playPromote() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._playWoodTap(ctx, now, { pitch: 185, gain: 0.2, brightness: 1000 });
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.03 + i * 0.055);
      g.gain.setValueAtTime(0.0001, now + 0.03 + i * 0.055);
      g.gain.linearRampToValueAtTime(0.09, now + 0.04 + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.17 + i * 0.055);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + 0.03 + i * 0.055);
      osc.stop(now + 0.18 + i * 0.055);
    });
  }

  playCheck() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._playWoodTap(ctx, now, { pitch: 155, gain: 0.24, brightness: 1200 });

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now + 0.01); // D5
    osc.frequency.exponentialRampToValueAtTime(493.88, now + 0.14); // B4

    g.gain.setValueAtTime(0.0001, now + 0.01);
    g.gain.linearRampToValueAtTime(0.11, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now + 0.01);
    osc.stop(now + 0.19);
  }

  playGameEnd() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Chord lembut C5 -> E5 -> G5
    [392.0, 523.25, 659.25].forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.09, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  }

  /**
   * Pilih efek suara otomatis berdasarkan objek langkah `chess.js` dan kondisi papan sesudahnya.
   *
   * @param {object | null} move - Verbose move dari chess.js (`san`, `captured`, `flags`, `promotion`)
   * @param {boolean} [isGameOver=false]
   */
  playForMove(move, isGameOver = false) {
    if (!move || this.muted) return;

    if (isGameOver || move.san?.endsWith('#')) {
      this.playGameEnd();
      return;
    }
    if (move.san?.endsWith('+')) {
      this.playCheck();
      return;
    }
    if (move.flags?.includes('k') || move.flags?.includes('q')) {
      this.playCastle();
      return;
    }
    if (move.promotion) {
      this.playPromote();
      return;
    }
    if (move.captured) {
      this.playCapture();
      return;
    }
    this.playMove();
  }
}
