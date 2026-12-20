import { Chess } from 'chess.js';

/**
 * Alfabet resmi Chess.com TCN (Thin Compressed Notation).
 * Indeks 0..63 merepresentasikan 64 kotak papan (a1..h8).
 * Indeks 64..75 merepresentasikan promosi (4 jenis bidak x 3 arah gerak pion).
 * Indeks > 75 merepresentasikan drop (untuk varian seperti Crazyhouse).
 */
const TCN_ALPHABET =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=';
const PROMO_PIECES = 'qnrbkp';

function indexToSquare(index) {
  if (index < 0 || index > 63) return null;
  const file = index % 8;
  const rank = Math.floor(index / 8) + 1;
  return String.fromCharCode(97 + file) + rank;
}

/**
 * Decode string `game.moveList` (format TCN khas Chess.com) menjadi daftar objek langkah
 * `{ from, to, promotion? }` yang bisa langsung dijalankan oleh `chess.js`.
 *
 * @param {string} moveList - String TCN dari Chess.com callback JSON
 * @returns {Array<{ from: string, to: string, promotion?: string }>}
 */
export function decodeChessComMoveList(moveList) {
  if (!moveList || typeof moveList !== 'string') {
    return [];
  }

  const trimmed = moveList.trim();
  const decoded = [];

  for (let i = 0; i + 1 < trimmed.length; i += 2) {
    const code1 = TCN_ALPHABET.indexOf(trimmed[i]);
    let code2 = TCN_ALPHABET.indexOf(trimmed[i + 1]);

    if (code1 < 0 || code2 < 0) {
      throw new Error(`Karakter TCN tidak dikenali pada posisi ${i}: "${trimmed.slice(i, i + 2)}"`);
    }

    const move = {};

    // Tangani promosi pion (code2 > 63)
    if (code2 > 63) {
      const promoIndex = Math.floor((code2 - 64) / 3);
      move.promotion = PROMO_PIECES[promoIndex] || 'q';

      // Hitung kotak tujuan aktual berdasarkan arah gerak pion (-1 kiri, 0 lurus, +1 kanan)
      const fileOffset = ((code2 - 1) % 3) - 1;
      const rankDelta = code1 < 16 ? -8 : 8;
      code2 = code1 + rankDelta + fileOffset;
    }

    // Tangani drop (varian Crazyhouse/Bughouse) vs langkah biasa
    if (code1 > 75) {
      const dropIndex = code1 - 79;
      move.drop = PROMO_PIECES[dropIndex];
    } else {
      move.from = indexToSquare(code1);
    }

    move.to = indexToSquare(code2);
    decoded.push(move);
  }

  return decoded;
}

/**
 * Konversi `moveList` + opsional FEN awal menjadi instance `Chess` yang berisi
 * seluruh langkah legal yang sudah divalidasi oleh `chess.js`.
 *
 * @param {string} moveList
 * @param {string} [initialFen]
 * @returns {{ chess: Chess, moves: Array<object>, startFen: string }}
 */
export function replayChessComMoves(moveList, initialFen) {
  const chess = initialFen ? new Chess(initialFen) : new Chess();
  const startFen = chess.fen();
  const rawMoves = decodeChessComMoveList(moveList);
  const legalMoves = [];

  for (let idx = 0; idx < rawMoves.length; idx++) {
    const raw = rawMoves[idx];
    if (!raw.from || !raw.to) {
      throw new Error(`Langkah #${idx + 1} bukan langkah catur standar (drop/varian tidak didukung).`);
    }

    const applied = chess.move({
      from: raw.from,
      to: raw.to,
      promotion: raw.promotion || undefined,
    });

    if (!applied) {
      throw new Error(
        `Gagal memvalidasi langkah #${idx + 1} (${raw.from}${raw.to}${raw.promotion || ''}) dengan chess.js.`
      );
    }
    legalMoves.push(applied);
  }

  return { chess, moves: legalMoves, startFen };
}

/**
 * Helper: format time control mentah (misal "600", "180+2") ke label ringkas.
 */
function formatTimeControl(tc) {
  if (!tc) return '';
  const str = String(tc);
  if (str.includes('/')) return `Daily (${str})`;
  const [baseStr, incStr] = str.split('+');
  const baseSec = Number(baseStr);
  if (Number.isNaN(baseSec)) return str;
  const mins = baseSec >= 60 ? `${Math.floor(baseSec / 60)}m` : `${baseSec}s`;
  return incStr && Number(incStr) > 0 ? `${mins}+${incStr}` : mins;
}

/**
 * Ekstrak nama pemain, rating, hasil, dan metadata pertandingan dari response JSON
 * Cloudflare Worker proxy (`chess.com/callback/live/game/{id}`).
 *
 * @param {object} payload - Response JSON dari worker proxy
 * @param {string} gameId
 */
export function parseChessComPayload(payload, gameId) {
  const game = payload?.game || payload;
  if (!game || typeof game !== 'object') {
    throw new Error('Struktur JSON dari proxy Chess.com tidak valid.');
  }

  const pgnHeaders = game.pgnHeaders || {};
  const players = payload?.players || game.players || {};

  // Cari pemain putih & hitam dari players.top / players.bottom bila tersedia
  const playerEntries = [players.top, players.bottom].filter(Boolean);
  const findPlayerByColor = (target) =>
    playerEntries.find((p) => {
      const c = String(p.color || '').toLowerCase();
      return target === 'white' ? c === 'white' || c === 'w' : c === 'black' || c === 'b';
    });

  const whiteObj = findPlayerByColor('white');
  const blackObj = findPlayerByColor('black');

  const whiteName = pgnHeaders.White || whiteObj?.username || 'Putih';
  const blackName = pgnHeaders.Black || blackObj?.username || 'Hitam';
  const whiteRating = pgnHeaders.WhiteElo || whiteObj?.rating || null;
  const blackRating = pgnHeaders.BlackElo || blackObj?.rating || null;

  // Tentukan hasil pertandingan (1-0, 0-1, 1/2-1/2, *)
  let result = pgnHeaders.Result || '*';
  if (result === '*' && game.colorOfWinner) {
    const winner = String(game.colorOfWinner).toLowerCase();
    if (winner === 'white' || winner === 'w') result = '1-0';
    else if (winner === 'black' || winner === 'b') result = '0-1';
  } else if (result === '*' && game.isFinished) {
    result = '1/2-1/2';
  }

  // Ambil pembukaan dari ECOUrl atau Opening header jika ada
  let opening = pgnHeaders.Opening || '';
  if (!opening && pgnHeaders.ECOUrl) {
    const slug = pgnHeaders.ECOUrl.split('/').filter(Boolean).pop() || '';
    opening = decodeURIComponent(slug).replace(/-/g, ' ');
  }

  const startFen =
    pgnHeaders.SetUp === '1' && pgnHeaders.FEN
      ? pgnHeaders.FEN
      : game.initialSetup || undefined;

  const moveList = game.moveList;
  if (!moveList && !game.pgn) {
    throw new Error('Data game tidak memiliki field moveList atau PGN.');
  }

  let chess;
  let moves;
  let resolvedStartFen;

  if (moveList) {
    const replayed = replayChessComMoves(moveList, startFen);
    chess = replayed.chess;
    moves = replayed.moves;
    resolvedStartFen = replayed.startFen;
  } else {
    chess = new Chess();
    chess.loadPgn(game.pgn);
    moves = chess.history({ verbose: true });
    resolvedStartFen = startFen || new Chess().fen();
  }

  // Set header PGN pada instance chess agar fitur Salin PGN ikut rapi
  chess.setHeader('Event', pgnHeaders.Event || 'Live Chess');
  chess.setHeader('Site', 'Chess.com');
  chess.setHeader('White', String(whiteName));
  chess.setHeader('Black', String(blackName));
  if (whiteRating) chess.setHeader('WhiteElo', String(whiteRating));
  if (blackRating) chess.setHeader('BlackElo', String(blackRating));
  chess.setHeader('Result', result);

  return {
    source: 'Chess.com',
    gameId,
    startFen: resolvedStartFen,
    moves,
    pgn: chess.pgn(),
    meta: {
      white: { name: String(whiteName), rating: whiteRating ? String(whiteRating) : '' },
      black: { name: String(blackName), rating: blackRating ? String(blackRating) : '' },
      result,
      resultMessage: game.resultMessage || pgnHeaders.Termination || '',
      event: pgnHeaders.Event || 'Chess.com Game',
      date: pgnHeaders.Date || '',
      timeControl: formatTimeControl(pgnHeaders.TimeControl || game.baseTime1),
      opening,
    },
  };
}
