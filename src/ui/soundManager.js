/**
 * SoundManager — Memutar aset SFX kustom dari folder `public/sfx/`
 * (`brilliant.mp3`, `check.mp3`, `checkmate.mp3`, `eat.mp3`, `move.ogg`)
 * dengan path relatif aman untuk GitHub Pages dan preferensi Mute di localStorage.
 */

const STORAGE_KEY = 'penelaah_sfx_muted';

const SFX_FILES = {
  move: './sfx/move.ogg',
  capture: './sfx/eat.mp3',
  check: './sfx/check.mp3',
  checkmate: './sfx/checkmate.mp3',
  brilliant: './sfx/brilliant.mp3',
};

export class SoundManager {
  constructor() {
    this.muted = this._loadMuteState();
    this.templates = {};
    this._preload();
  }

  _loadMuteState() {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  _preload() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    for (const [key, relPath] of Object.entries(SFX_FILES)) {
      try {
        const url = new URL(relPath, document.baseURI).href;
        const audio = new Audio(url);
        audio.preload = 'auto';
        this.templates[key] = audio;
      } catch {
        // Abaikan bila environment non-browser
      }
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

  _playKey(key, volume = 0.85) {
    if (this.muted) return;
    const tpl = this.templates[key];
    if (!tpl) return;

    try {
      // Clone node agar pemutaran cepat berturut-turut (tap panah kanan) tidak saling memotong
      const node = tpl.cloneNode();
      node.volume = volume;
      const playPromise = node.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Abaikan autoplay block sebelum interaksi user
        });
      }
    } catch {
      // Abaikan error playback
    }
  }

  playMove() {
    this._playKey('move', 0.85);
  }

  playCapture() {
    this._playKey('capture', 0.9);
  }

  playCastle() {
    this._playKey('move', 0.85);
    setTimeout(() => this._playKey('move', 0.78), 85);
  }

  playCheck() {
    this._playKey('check', 0.9);
  }

  playCheckmate() {
    this._playKey('checkmate', 0.92);
  }

  playBrilliant() {
    this._playKey('brilliant', 0.95);
  }

  /**
   * Putar SFX yang paling sesuai berdasarkan objek langkah `chess.js`,
   * status akhir game, dan hasil klasifikasi (prioritas tertinggi: Brilliant `!!`!).
   *
   * @param {object | null} move - Verbose move dari chess.js
   * @param {{ isGameOver?: boolean, classificationKey?: string | null }} [options]
   */
  playForMove(move, { isGameOver = false, classificationKey = null } = {}) {
    if (!move || this.muted) return;

    // 1. Jika langkah terklasifikasi Brilliant (!!), langsung mainkan brilliant.mp3!
    if (classificationKey === 'brilliant') {
      this.playBrilliant();
      return;
    }

    // 2. Skakmat / akhir game
    if (isGameOver || move.san?.endsWith('#')) {
      this.playCheckmate();
      return;
    }

    // 3. Skak
    if (move.san?.endsWith('+')) {
      this.playCheck();
      return;
    }

    // 4. Rokade
    if (move.flags?.includes('k') || move.flags?.includes('q')) {
      this.playCastle();
      return;
    }

    // 5. Capture (makan bidak)
    if (move.captured) {
      this.playCapture();
      return;
    }

    // 6. Langkah standar
    this.playMove();
  }
}
