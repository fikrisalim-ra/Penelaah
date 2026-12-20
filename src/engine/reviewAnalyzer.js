import { Chess } from 'chess.js';

/**
 * Nilai material bidak untuk deteksi pengorbanan perwira (Brilliant Move).
 */
const PIECE_VALUE = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

/**
 * Metadata klasifikasi langkah untuk UI badge, papan, & tab Ringkasan.
 */
export const MOVE_CLASSIFICATIONS = {
  brilliant: {
    key: 'brilliant',
    label: 'Brilliant',
    symbol: '!!',
    color: '#22d3ee',
    bg: 'rgba(34, 211, 238, 0.2)',
    badgeBg: '#06b6d4',
    badgeText: '#042f2e',
  },
  great: {
    key: 'great',
    label: 'Great',
    symbol: '!',
    color: '#60a5fa',
    bg: 'rgba(96, 165, 250, 0.18)',
    badgeBg: '#3b82f6',
    badgeText: '#eff6ff',
  },
  best: {
    key: 'best',
    label: 'Best',
    symbol: '★',
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.16)',
    badgeBg: '#10b981',
    badgeText: '#022c22',
  },
  excellent: {
    key: 'excellent',
    label: 'Excellent',
    symbol: '✓',
    color: '#34d399',
    bg: 'rgba(52, 211, 153, 0.14)',
    badgeBg: '#059669',
    badgeText: '#ecfdf5',
  },
  good: {
    key: 'good',
    label: 'Good',
    symbol: '•',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.14)',
    badgeBg: '#0284c7',
    badgeText: '#f0f9ff',
  },
  inaccuracy: {
    key: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#facc15',
    bg: 'rgba(250, 204, 21, 0.16)',
    badgeBg: '#eab308',
    badgeText: '#1c1917',
  },
  mistake: {
    key: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.18)',
    badgeBg: '#f97316',
    badgeText: '#fff7ed',
  },
  blunder: {
    key: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#f87171',
    bg: 'rgba(248, 113, 113, 0.2)',
    badgeBg: '#ef4444',
    badgeText: '#fef2f2',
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
 * Konversi skor White POV menjadi nilai satuan pion dari perspektif pemain (`color`: 'w'|'b').
 * Mate positif = +100, mate negatif = -100.
 */
export function scoreToPlayerPawns(score, color) {
  if (!score) return 0;
  const sign = color === 'w' ? 1 : -1;
  if (score.type === 'mate') {
    if (score.value === 0) return 0;
    return score.value * sign > 0 ? 100 : -100;
  }
  return (score.value * sign) / 100;
}

/**
 * Format skor White POV ke teks ringkas (+1.4, -0.8, 0.0, +M3, -M2).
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
 * Format skor untuk Eval Bar.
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
 * Deteksi pengorbanan perwira (Kuda, Gajah, Benteng, atau Menteri) pada posisi sesudah langkah.
 *
 * Perwira milik pemain (`n`, `b`, `r`, `q`) dianggap terkorbankan jika:
 * - Lawan bisa memakannya secara legal di langkah berikutnya, DAN
 * - Perwira tersebut tidak dijaga (pemain tidak bisa langsung membalas makan di kotak itu), ATAU
 *   diserang oleh bidak lawan bernilai lebih kecil (misal pion/kuda menyerang benteng/menteri),
 * - Serta nilai perwira yang dikorbankan lebih besar daripada bidak lawan yang barusan dimakan
 *   (agar pertukaran setara seperti Qxd5 tidak salah dianggap pengorbanan).
 *
 * @param {string} fenAfter - FEN sesudah langkah pemain (giliran lawan)
 * @param {object} move - Verbose move dari chess.js (`color`, `to`, `piece`, `captured`)
 * @returns {boolean}
 */
export function detectPieceSacrifice(fenAfter, move) {
  if (!fenAfter || !move) return false;

  let chessAfter;
  try {
    chessAfter = new Chess(fenAfter);
  } catch {
    return false;
  }

  if (chessAfter.isGameOver()) return false;

  const playerColor = move.color;
  const capturedByPlayerVal = move.captured ? PIECE_VALUE[move.captured] || 0 : 0;

  // Daftar seluruh langkah legal lawan yang memakan perwira mayor/minor milik pemain
  const opponentMoves = chessAfter.moves({ verbose: true });
  const pieceCaptures = opponentMoves.filter((oppMv) => {
    if (!oppMv.captured) return false;
    const victimPiece = chessAfter.get(oppMv.to);
    if (!victimPiece || victimPiece.color !== playerColor) return false;
    // Hanya perwira: Kuda (n), Gajah (b), Benteng (r), Menteri (q)
    return ['n', 'b', 'r', 'q'].includes(victimPiece.type);
  });

  if (pieceCaptures.length === 0) return false;

  // Kelompokkan ancaman berdasarkan petak perwira pemain yang terancam
  const threatsBySquare = new Map();
  for (const cap of pieceCaptures) {
    if (!threatsBySquare.has(cap.to)) {
      threatsBySquare.set(cap.to, []);
    }
    threatsBySquare.get(cap.to).push(cap);
  }

  for (const [sq, attackers] of threatsBySquare.entries()) {
    const victim = chessAfter.get(sq);
    if (!victim) continue;
    const victimVal = PIECE_VALUE[victim.type] || 0;

    // Guard anti-trade: kalau pemain barusan makan bidak bernilai >= perwira yang terancam,
    // itu sekadar pertukaran atau menang materi langsung, bukan pengorbanan.
    if (victimVal <= capturedByPlayerVal) continue;

    // Urutkan penyerang lawan dari nilai terkecil (misal pion dulu)
    attackers.sort((a, b) => (PIECE_VALUE[a.piece] || 0) - (PIECE_VALUE[b.piece] || 0));
    const cheapestCapture = attackers[0];
    const attackerVal = PIECE_VALUE[cheapestCapture.piece] || 0;

    // Kondisi 1: Diserang oleh bidak lawan bernilai lebih kecil (misal Benteng/Menteri diserang pion/kuda)
    if (attackerVal < victimVal && victimVal - attackerVal >= 2) {
      return true;
    }

    // Kondisi 2: Tidak dijaga (hanging) — uji jika lawan memakan, apakah pemain bisa langsung balas makan?
    const testSim = new Chess(fenAfter);
    const appliedCap = testSim.move({
      from: cheapestCapture.from,
      to: cheapestCapture.to,
      promotion: cheapestCapture.promotion || undefined,
    });
    if (!appliedCap) continue;

    const recaptures = testSim.moves({ verbose: true }).filter((m) => m.to === sq);
    if (recaptures.length === 0) {
      // Benar-benar hanging / tidak dijaga (baik perwira yg baru digerakkan maupun yg dibiarkan hanging demi taktik!)
      return true;
    }
  }

  return false;
}

/**
 * Klasifikasikan satu langkah lengkap dengan dukungan Brilliant (`!!`) dan Great (`!`).
 */
export function classifyMove({
  winBefore,
  winAfter,
  playedUci,
  bestUci,
  evalBeforePawns = 0,
  evalAfterPawns = 0,
  legalMovesCount = 2,
  isSacrifice = false,
  wasInCheck = false,
  prevOpponentWinLoss = 0,
  foundNewForcedMate = false,
}) {
  const winLoss = Math.max(0, winBefore - winAfter);
  const isEngineBest = Boolean(playedUci && bestUci && playedUci === bestUci);

  // Rumus akurasi langkah standar Lichess (0..100%)
  const rawAcc = 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669;
  const accuracy = Math.max(0, Math.min(100, rawAcc));

  let classification;

  // 1. BRILLIANT (!!):
  //    - Langkah terbaik (winLoss < 2% atau cocok dengan bestMove)
  //    - Terdeteksi pengorbanan perwira (piece sacrifice)
  //    - Sebelum langkah belum unggul telak (eval < +3.5) & sesudah tetap seimbang/unggul (eval >= -0.5)
  //    - Bukan langkah paksa (jumlah langkah legal > 1)
  const qualifiesBrilliant =
    (isEngineBest || winLoss < 2.0) &&
    isSacrifice &&
    evalBeforePawns < 3.5 &&
    evalAfterPawns >= -0.5 &&
    legalMovesCount > 1;

  // 2. GREAT MOVE (!):
  //    - Langkah terbaik yang menemukan momen kritis (bukan langkah paksa):
  //      menemukan skakmat baru, menghukum blunder lawan secara akurat, atau bertahan kritis dari skak
  const isTopAccuracy = isEngineBest || winLoss <= 0.5;
  const qualifiesGreat =
    !qualifiesBrilliant &&
    isTopAccuracy &&
    legalMovesCount > 1 &&
    evalBeforePawns < 4.5 &&
    evalAfterPawns >= -0.3 &&
    (foundNewForcedMate ||
      (prevOpponentWinLoss >= 12.0 && evalAfterPawns >= 1.0) ||
      (wasInCheck && winBefore >= 25 && winBefore <= 68 && winLoss <= 0.4));

  if (qualifiesBrilliant) {
    classification = MOVE_CLASSIFICATIONS.brilliant;
  } else if (qualifiesGreat) {
    classification = MOVE_CLASSIFICATIONS.great;
  } else if (isEngineBest || winLoss <= 0.5) {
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
    return chess.turn() === 'w'
      ? { type: 'mate', value: -0.001 }
      : { type: 'mate', value: 0.001 };
  }
  return { type: 'cp', value: 0 };
}

/**
 * Jalankan Full Game Review secara berurutan pada seluruh langkah pertandingan.
 */
export async function runFullGameReview({
  engine,
  startFen,
  moves,
  depth = 12,
  onProgress,
  isCancelled,
}) {
  if (!moves || moves.length === 0) {
    throw new Error('Tidak ada langkah untuk dianalisis.');
  }

  // Bangun daftar seluruh FEN & info posisi sebelum setiap langkah
  const fens = [startFen];
  const legalCountsBefore = [];
  const inCheckBefore = [];
  const replay = new Chess(startFen);

  for (const mv of moves) {
    legalCountsBefore.push(replay.moves().length);
    inCheckBefore.push(replay.isCheck());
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

  const moveReviews = [];
  const makeEmptyCounts = () => ({
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  });

  const counts = { w: makeEmptyCounts(), b: makeEmptyCounts() };
  const accSum = { w: 0, b: 0 };
  const accCount = { w: 0, b: 0 };

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const beforeEval = evals[i];
    const afterEval = evals[i + 1];
    const color = mv.color;

    const winBefore = color === 'w' ? beforeEval.whiteWinPct : 100 - beforeEval.whiteWinPct;
    const winAfter = color === 'w' ? afterEval.whiteWinPct : 100 - afterEval.whiteWinPct;

    const evalBeforePawns = scoreToPlayerPawns(beforeEval.score, color);
    const evalAfterPawns = scoreToPlayerPawns(afterEval.score, color);

    const playedUci = `${mv.from}${mv.to}${mv.promotion || ''}`;
    const bestUci = beforeEval.bestMove;

    const legalMovesCount = legalCountsBefore[i] || 1;
    const wasInCheck = Boolean(inCheckBefore[i]);
    const prevOpponentWinLoss = i > 0 ? moveReviews[i - 1].winLoss : 0;

    const foundNewForcedMate =
      afterEval.score?.type === 'mate' &&
      evalAfterPawns > 0 &&
      !(beforeEval.score?.type === 'mate' && evalBeforePawns > 0);

    // Hanya jalankan deteksi pengorbanan bila kandidat kuat Brilliant agar super efisien
    const isCandidateBrilliant =
      legalMovesCount > 1 &&
      evalBeforePawns < 3.5 &&
      evalAfterPawns >= -0.5 &&
      (playedUci === bestUci || Math.max(0, winBefore - winAfter) < 2.0);

    const isSacrifice = isCandidateBrilliant ? detectPieceSacrifice(fens[i + 1], mv) : false;

    const { classification, winLoss, accuracy, isEngineBest } = classifyMove({
      winBefore,
      winAfter,
      playedUci,
      bestUci,
      evalBeforePawns,
      evalAfterPawns,
      legalMovesCount,
      isSacrifice,
      wasInCheck,
      prevOpponentWinLoss,
      foundNewForcedMate,
    });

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
      from: mv.from,
      to: mv.to,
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
      isSacrifice,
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
