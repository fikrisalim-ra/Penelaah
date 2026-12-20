/**
 * Stockfish 19 WASM Web Worker Controller.
 *
 * - Memprioritaskan build multi-threaded (`stockfish-19-lite.js`) saat `crossOriginIsolated`
 *   & `SharedArrayBuffer` aktif (dibantu oleh `coi-serviceworker.min.js` di GitHub Pages).
 * - Otomatis fallback ke build single-threaded (`stockfish-19-lite-single.js`) jika
 *   browser tidak mendukung/belum mengaktifkan SharedArrayBuffer agar tetap berjalan lancar.
 * - Menggunakan sinkronisasi `stop` -> `isready` -> `readyok` agar tidak terjadi race condition
 *   output `info` antar posisi saat user menavigasi langkah dengan cepat.
 */

export class StockfishEngine {
  constructor() {
    this.worker = null;
    this.isReady = false;
    this.isMultiThreaded = false;
    this.threads = 1;
    this.engineLabel = 'Memuat...';

    // State internal untuk sinkronisasi antrian UCI
    this._readyResolvers = [];
    this._activeSearch = null;
    this._searchSeq = 0;
    this._currentMultiPv = 3;
  }

  /**
   * Inisialisasi Web Worker Stockfish dan handshake UCI.
   */
  async init() {
    const canMultiThread =
      typeof window !== 'undefined' &&
      Boolean(window.crossOriginIsolated) &&
      typeof SharedArrayBuffer !== 'undefined';

    const preferredFile = canMultiThread
      ? './engine/stockfish-19-lite.js'
      : './engine/stockfish-19-lite-single.js';

    try {
      await this._bootWorker(preferredFile, canMultiThread);
    } catch (err) {
      // Jika multi-thread gagal boot (misal pembatasan CSP/COEP tertentu), fallback ke single-thread
      if (canMultiThread) {
        console.warn('[Penelaah] Multi-thread Stockfish gagal dimuat, beralih ke single-thread:', err);
        await this._bootWorker('./engine/stockfish-19-lite-single.js', false);
      } else {
        throw err;
      }
    }

    return {
      multiThreaded: this.isMultiThreaded,
      threads: this.threads,
      label: this.engineLabel,
    };
  }

  async _bootWorker(relativePath, multiThreaded) {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }

    // Resolve terhadap document.baseURI agar 100% aman di subpath GitHub Pages
    const workerUrl = new URL(relativePath, document.baseURI).href;
    const worker = new Worker(workerUrl);

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        worker.terminate();
        reject(new Error('Timeout inisialisasi Stockfish WASM worker.'));
      }, 20000);

      worker.onerror = (ev) => {
        clearTimeout(timeout);
        reject(new Error(ev?.message || 'Gagal memuat Stockfish worker.'));
      };

      worker.onmessage = (ev) => {
        const line = typeof ev.data === 'string' ? ev.data : String(ev.data || '');
        if (line === 'uciok') {
          clearTimeout(timeout);
          resolve();
        }
      };

      worker.postMessage('uci');
    });

    this.worker = worker;
    this.isMultiThreaded = multiThreaded;
    this.threads = multiThreaded
      ? Math.min(4, Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) / 2) || 2))
      : 1;

    this.worker.onmessage = (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : String(ev.data || '');
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        if (line) this._handleLine(line.trim());
      }
    };

    // Konfigurasi UCI standar
    if (this.isMultiThreaded) {
      this._post(`setoption name Threads value ${this.threads}`);
    }
    this._post('setoption name Hash value 32');
    this._post('setoption name MultiPV value 3');
    this._currentMultiPv = 3;

    await this._waitReady();

    this.isReady = true;
    this.engineLabel = this.isMultiThreaded
      ? `Stockfish 19 · ${this.threads}T WASM`
      : 'Stockfish 19 · 1T WASM';
  }

  _post(cmd) {
    if (this.worker) {
      this.worker.postMessage(cmd);
    }
  }

  _waitReady() {
    return new Promise((resolve) => {
      this._readyResolvers.push(resolve);
      this._post('isready');
    });
  }

  /**
   * Hentikan pencarian yang sedang berjalan secara bersih.
   */
  async stop() {
    this._searchSeq++;
    if (this._activeSearch?.resolveDone) {
      this._activeSearch.resolveDone({ cancelled: true, lines: [], bestMove: null });
    }
    this._activeSearch = null;
    if (!this.isReady) return;
    this._post('stop');
    await this._waitReady();
  }

  /**
   * Analisis posisi secara live dengan MultiPV = 3.
   *
   * @param {string} fen - Posisi FEN
   * @param {object} options
   * @param {number} [options.depth=20]
   * @param {number} [options.multiPv=3]
   * @param {(update: { depth: number, lines: Array, bestMove?: string }) => void} [options.onUpdate]
   */
  async analyzeLive(fen, { depth = 20, multiPv = 3, onUpdate } = {}) {
    if (!this.isReady) return;

    const mySeq = ++this._searchSeq;
    // Batalkan search sebelumnya jika ada
    if (this._activeSearch?.resolveDone) {
      this._activeSearch.resolveDone({ cancelled: true, lines: [], bestMove: null });
    }
    this._activeSearch = null;

    this._post('stop');
    await this._waitReady();

    // Jika sudah ada panggilan analyze baru selama menunggu readyok, hentikan
    if (mySeq !== this._searchSeq) return;

    if (this._currentMultiPv !== multiPv) {
      this._post(`setoption name MultiPV value ${multiPv}`);
      this._currentMultiPv = multiPv;
      await this._waitReady();
      if (mySeq !== this._searchSeq) return;
    }

    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const linesMap = new Map();

    this._activeSearch = {
      seq: mySeq,
      turn,
      linesMap,
      maxDepth: 0,
      onUpdate,
      resolveDone: null,
    };

    this._post(`position fen ${fen}`);
    this._post(`go depth ${depth}`);
  }

  /**
   * Evaluasi satu posisi hingga depth tertentu (MultiPV = 1) untuk Full Game Review.
   * Mengembalikan skor dari perspektif Putih (White POV) serta bestMove UCI.
   *
   * @param {string} fen
   * @param {number} [depth=14]
   * @returns {Promise<{ cancelled?: boolean, score: { type: 'cp'|'mate', value: number } | null, bestMove: string | null, depth: number }>}
   */
  async evaluatePosition(fen, depth = 14) {
    if (!this.isReady) {
      throw new Error('Engine belum siap.');
    }

    const mySeq = ++this._searchSeq;
    if (this._activeSearch?.resolveDone) {
      this._activeSearch.resolveDone({ cancelled: true, score: null, bestMove: null, depth: 0 });
    }
    this._activeSearch = null;

    this._post('stop');
    await this._waitReady();
    if (mySeq !== this._searchSeq) {
      return { cancelled: true, score: null, bestMove: null, depth: 0 };
    }

    if (this._currentMultiPv !== 1) {
      this._post('setoption name MultiPV value 1');
      this._currentMultiPv = 1;
      await this._waitReady();
      if (mySeq !== this._searchSeq) {
        return { cancelled: true, score: null, bestMove: null, depth: 0 };
      }
    }

    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const linesMap = new Map();

    return new Promise((resolve) => {
      this._activeSearch = {
        seq: mySeq,
        turn,
        linesMap,
        maxDepth: 0,
        onUpdate: null,
        resolveDone: resolve,
      };

      this._post(`position fen ${fen}`);
      this._post(`go depth ${depth}`);
    });
  }

  _handleLine(line) {
    if (line === 'readyok') {
      const resolver = this._readyResolvers.shift();
      if (resolver) resolver();
      return;
    }

    const search = this._activeSearch;
    if (!search) return;

    // Parse baris `info depth ... multipv ... score cp/mate ... pv ...`
    if (line.startsWith('info ') && line.includes(' score ') && line.includes(' pv ')) {
      // Abaikan info upperbound / lowerbound sementara jika tidak ingin skor loncat-loncat ekstrem
      if (line.includes(' upperbound ') || line.includes(' lowerbound ')) {
        return;
      }

      const depthMatch = line.match(/\bdepth (\d+)/);
      const multiPvMatch = line.match(/\bmultipv (\d+)/);
      const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
      const pvMatch = line.match(/\bpv (.+)$/);

      if (!depthMatch || !scoreMatch || !pvMatch) return;

      const depth = parseInt(depthMatch[1], 10);
      const multipv = multiPvMatch ? parseInt(multiPvMatch[1], 10) : 1;
      const scoreType = scoreMatch[1];
      let scoreVal = parseInt(scoreMatch[2], 10);

      // Normalisasi ke perspektif Putih (White POV)
      if (search.turn === 'b') {
        scoreVal = -scoreVal;
      }

      const pvMoves = pvMatch[1].trim().split(/\s+/);

      search.maxDepth = Math.max(search.maxDepth, depth);
      search.linesMap.set(multipv, {
        multipv,
        depth,
        score: { type: scoreType, value: scoreVal },
        pv: pvMoves,
      });

      if (search.onUpdate) {
        const sortedLines = Array.from(search.linesMap.values()).sort(
          (a, b) => a.multipv - b.multipv
        );
        search.onUpdate({
          depth: search.maxDepth,
          lines: sortedLines,
        });
      }
      return;
    }

    // Parse baris `bestmove e2e4 ...`
    if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const bestMove = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
      const sortedLines = Array.from(search.linesMap.values()).sort(
        (a, b) => a.multipv - b.multipv
      );
      const topLine = sortedLines[0] || null;

      if (search.onUpdate && sortedLines.length > 0) {
        search.onUpdate({
          depth: search.maxDepth,
          lines: sortedLines,
          bestMove,
          finished: true,
        });
      }

      if (search.resolveDone) {
        const doneFn = search.resolveDone;
        this._activeSearch = null;
        doneFn({
          cancelled: false,
          score: topLine?.score || { type: 'cp', value: 0 },
          bestMove: bestMove || topLine?.pv?.[0] || null,
          depth: search.maxDepth,
          lines: sortedLines,
        });
      }
    }
  }

  terminate() {
    this._searchSeq++;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.isReady = false;
  }
}
