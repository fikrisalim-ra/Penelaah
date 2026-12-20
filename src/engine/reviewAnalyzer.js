import { Chess } from 'chess.js';

/**
 * Metadata klasifikasi langkah untuk UI badge & breakdown.
 */
export const MOVE_CLASSIFICATIONS = {
  best: {
    key: 'best',
    label: 'Best',
    symbol: '★',
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.16)',
  },
  excellent: {
    key: 'excellent',
    label: 'Excellent',
    symbol: '!',
    color: '#34d399',
    bg: 'rgba(52, 211, 153, 0.14)',
  },
  good: {
    key: 'good',
    label: 'Good',
    symbol: '✓',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.14)',
  },
  inaccuracy: {
    key: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#facc15',
    bg: 'rgba(250, 204, 21, 0.16)',
  },
  mistake: {
    key: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.18)',
  },
  blunder: {
    key: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#f87171',
    bg: 'rgba(248, 113, 113, 0.2)',
  },
};

/**
 * Konversi skor Stockfish (White POV) ke Win% Putih (0 - 100)
 * menggunakan kurva logistik standar Lichess.
 *
 * @param {{ type: 'cp' | 'mate', value: number } | null} score
 * @returns {number} 0..100
 */
export function scoreToWhiteWinPercent(score) {
  if (!score) return 50;

  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }

  const clampedCp = Math.max(-1000, Math.min(1000, score.value));
  const winPct = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clampedCp)) - 1);
  return Math.max(0, Math.min(100, winPct));
}

/**
 * Format skor White POV ke teks ringkas (+1.4, -0.8, 0.0, M3, -M2).
 *
 * @param {{ type: 'cp' | 'mate', value: number } | null} score
 * @returns {string}
 */
export function formatScore(score) {
  if (!score) return '0.0';
  if (score.type === 'mate') {
    const abs = Math.abs(score.value);
    if (abs === 0) return '0-0';
    return score.value > 0 ? `+M${abs}` : `-M${abs}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

/**
 * Format skor untuk Eval Bar (tanpa tanda minus di M3 karena sisi atas/bawah sudah jelas).
 */
export function formatEvalBarLabel(score) {
  if (!score) return '0.0';
  if (score.type === 'mate') {
    const abs = Math.abs(score.value);
    return abs === 0 ? '#' : `M${abs}`;
  }
  const pawns = Math.abs(score.value / 100);
  if (pawns < 0.05) return '0.0';
  if (pawns >= 10) return pawns.toFixed(0);
  return `${score.value > 0 ? '+' : '-'}${pawns.toFixed(1)}`;
}

/**
 * Ubah daftar langkah UCI (pv) menjadi notasi SAN yang mudah dibaca manusia.
 *
 * @param {string} fen
 * @param {string[]} uciMoves
 * @param {number} [maxPlies=8]
 * @returns {{ text: string, firstSan: string | null }}
 */
export function uciLineToSan(fen, uciMoves, maxPlies = 8) {
  if (!fen || !Array.isArray(uciMoves) || uciMoves.length === 0) {
    return { text: '', firstSan: null };
  }

  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { text: uciMoves.slice(0, maxPlies).join(' '), firstSan: null };
  }

  const tokens = [];
  let firstSan = null;
  const limit = Math.min(uciMoves.length, maxPlies);

  for (let i = 0; i < limit; i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;

    const moveNumber = chess.moveNumber();
    const isWhite = chess.turn() === 'w';

    let result;
    try {
      result = chess.move({ from, to, promotion });
    } catch {
      break;
    }
    if (!result) break;

    if (i === 0) firstSan = result.san;

    if (isWhite) {
      tokens.push(`${moveNumber}. ${result.san}`);
    } else if (i === 0) {
      tokens.push(`${moveNumber}... ${result.san}`);
    } else {
      tokens.push(result.san);
    }
  }

  return { text: tokens.join(' '), firstSan };
}

/**
 * Klasifikasikan satu langkah berdasarkan perubahan Win% dari sudut pandang pemain
 * yang melakukan langkah tersebut.
 */
export function classifyMove({ winBefore, winAfter, playedUci, bestUci }) {
  const winLoss = Math.max(0, winBefore - winAfter);
  const isEngineBest = Boolean(playedUci && bestUci && playedUci === bestUci);

  // Rumus akurasi langkah standar Lichess (0..100%)
  const rawAcc = 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669;
  const accuracy = Math.max(0, Math.min(100, rawAcc));

  let classification;
  if (isEngineBest || winLoss <= 0.5) {
    classification = MOVE_CLASSIFICATIONS.best;
  } else if (winLoss <= 2.5) {
    classification = MOVE_CLASSIFICATIONS.excellent;
  } else if (winLoss <= 5.5) {
    classification = MOVE_CLASSIFICATIONS.good;
  } else if (winLoss <= 11.0) {
    classification = MOVE_CLASSIFICATIONS.inaccuracy;
  } else if (winLoss <= 20.0) {
    classification = MOVE_CLASSIFICATIONS.mistake;
  } else {
    classification = MOVE_CLASSIFICATIONS.blunder;
  }

  return {
    classification,
    winLoss: Number(winLoss.toFixed(1)),
    accuracy: Number(accuracy.toFixed(1)),
    isEngineBest,
  };
}

/**
 * Evaluasi posisi terminal (skakmat / remis) secara instan tanpa memanggil engine.
 */
function getTerminalScore(fen) {
  const chess = new Chess(fen);
  if (!chess.isGameOver()) return null;
  if (chess.isCheckmate()) {
    // Sisi yang sedang giliran jalan terkena skakmat
    return chess.turn() === 'w'
      ? { type: 'mate', value: -0.001 } // Hitam menang (skakmat)
      : { type: 'mate', value: 0.001 }; // Putih menang (skakmat)
  }
  return { type: 'cp', value: 0 };
}

/**
 * Jalankan Full Game Review secara berurutan pada seluruh langkah pertandingan.
 *
 * @param {object} params
 * @param {import('./stockfishEngine.js').StockfishEngine} params.engine
 * @param {string} params.startFen
 * @param {Array<object>} params.moves - Array verbose moves dari chess.js
 * @param {number} [params.depth=14]
 * @param {(progress: { current: number, total: number, percent: number }) => void} [params.onProgress]
 * @param {() => boolean} [params.isCancelled]
 */
export async function runFullGameReview({
  engine,
  startFen,
  moves,
  depth = 14,
  onProgress,
  isCancelled,
}) {
  if (!moves || moves.length === 0) {
    throw new Error('Tidak ada langkah untuk dianalisis.');
  }

  // Bangun daftar seluruh FEN (ply 0 = posisi awal, ply i = posisi setelah langkah ke-i)
  const fens = [startFen];
  const replay = new Chess(startFen);
  for (const mv of moves) {
    replay.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    fens.push(replay.fen());
  }

  const totalPositions = fens.length;
  const evals = new Array(totalPositions);

  for (let i = 0; i < totalPositions; i++) {
    if (isCancelled?.()) {
      return { cancelled: true };
    }

    const fen = fens[i];
    const terminal = getTerminalScore(fen);

    if (terminal) {
      evals[i] = {
        score: terminal,
        bestMove: null,
        whiteWinPct: scoreToWhiteWinPercent(terminal),
      };
    } else {
      const res = await engine.evaluatePosition(fen, depth);
      if (res.cancelled || isCancelled?.()) {
        return { cancelled: true };
      }
      evals[i] = {
        score: res.score,
        bestMove: res.bestMove,
        whiteWinPct: scoreToWhiteWinPercent(res.score),
      };
    }

    if (onProgress) {
      const current = i + 1;
      onProgress({
        current,
        total: totalPositions,
        percent: Math.round((current / totalPositions) * 100),
      });
    }
  }

  // Hitung klasifikasi & akurasi setiap langkah
  const moveReviews = [];
  const counts = {
    w: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
  };
  const accSum = { w: 0, b: 0 };
  const accCount = { w: 0, b: 0 };

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const beforeEval = evals[i];
    const afterEval = evals[i + 1];
    const color = mv.color; // 'w' atau 'b'

    const winBefore = color === 'w' ? beforeEval.whiteWinPct : 100 - beforeEval.whiteWinPct;
    const winAfter = color === 'w' ? afterEval.whiteWinPct : 100 - afterEval.whiteWinPct;

    const playedUci = `${mv.from}${mv.to}${mv.promotion || ''}`;
    const bestUci = beforeEval.bestMove;

    const { classification, winLoss, accuracy, isEngineBest } = classifyMove({
      winBefore,
      winAfter,
      playedUci,
      bestUci,
    });

    // Ubah bestUci ke SAN agar mudah dibaca user pada feedback langkah
    let bestSan = null;
    if (bestUci) {
      const converted = uciLineToSan(fens[i], [bestUci], 1);
      bestSan = converted.firstSan;
    }

    counts[color][classification.key]++;
    accSum[color] += accuracy;
    accCount[color]++;

    moveReviews.push({
      ply: i + 1,
      color,
      san: mv.san,
      playedUci,
      bestUci,
      bestSan,
      classification,
      winBefore: Number(winBefore.toFixed(1)),
      winAfter: Number(winAfter.toFixed(1)),
      winLoss,
      accuracy,
      isEngineBest,
      evalAfter: afterEval.score,
      whiteWinAfter: afterEval.whiteWinPct,
    });
  }

  const whiteAccuracy = accCount.w > 0 ? Number((accSum.w / accCount.w).toFixed(1)) : 0;
  const blackAccuracy = accCount.b > 0 ? Number((accSum.b / accCount.b).toFixed(1)) : 0;

  return {
    cancelled: false,
    depth,
    evals,
    moveReviews,
    summary: {
      whiteAccuracy,
      blackAccuracy,
      counts,
    },
  };
}
