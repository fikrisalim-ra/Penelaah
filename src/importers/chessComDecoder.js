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

const CHESSCOM_IMAGE_PROXY_BASE = 'https://penelaah.fikrisalim-ra.workers.dev/?img=';

/**
 * Bungkus URL gambar eksternal (PFP / Flair Chess.com) melalui image proxy Cloudflare Worker
 * agar lolos kebijakan COEP / coi-serviceworker di GitHub Pages.
 */
export function buildProxiedImageUrl(rawUrl) {
  const clean = sanitizeMetaText(rawUrl);
  if (!clean) return '';
  let normalized = clean;
  if (normalized.startsWith('//')) {
    normalized = `https:${normalized}`;
  }
  if (!/^https?:\/\//i.test(normalized)) {
    return '';
  }
  return `${CHESSCOM_IMAGE_PROXY_BASE}${encodeURIComponent(normalized)}`;
}

/**
 * Bersihkan nilai teks ECO/Opening dari potensi "undefined", "null", atau "?".
 */
export function sanitizeMetaText(val) {
  if (val == null) return '';
  const str = String(val).trim();
  if (!str) return '';
  const lower = str.toLowerCase();
  if (lower === 'undefined' || lower === 'null' || lower === 'nan' || str === '?') {
    return '';
  }
  return str;
}

/**
 * Bersihkan slug ECOUrl Chess.com menjadi nama pembukaan yang rapi.
 * Contoh: ".../openings/Scandinavian-Defense-Mieses-Kotrc-Variation-3...Qa5"
 *       -> "Scandinavian Defense Mieses Kotrc Variation"
 */
export function cleanEcoUrlToOpening(ecoUrl) {
  const safeUrl = sanitizeMetaText(ecoUrl);
  if (!safeUrl) return '';
  const slug = safeUrl.split('/').filter(Boolean).pop() || '';
  if (!slug || slug.toLowerCase() === 'undefined') return '';
  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    decoded = slug;
  }
  // Potong bagian urutan langkah di belakang slug (misal "-2.exd5-Qxd5" atau "-3...Qa5")
  const withoutMoves = decoded.replace(/-\d+\.{1,3}.*$/, '');
  const cleaned = withoutMoves.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  return sanitizeMetaText(cleaned);
}

/**
 * Ekstrak base time dalam detik dari TimeControl PGN (misal "600", "180+2")
 * atau `game.baseTime1` (deciseconds).
 */
function parseInitialClockSeconds(timeControl, baseTime1) {
  if (timeControl) {
    const str = String(timeControl).trim();
    if (!str.includes('/')) {
      const baseSec = Number(str.split('+')[0]);
      if (!Number.isNaN(baseSec) && baseSec > 0) return baseSec;
    }
  }
  if (typeof baseTime1 === 'number' && baseTime1 > 0) {
    // Di Chess.com callback, baseTime1 biasanya dalam deciseconds (misal 6000 = 600s)
    return baseTime1 >= 1000 ? baseTime1 / 10 : baseTime1;
  }
  return null;
}

/**
 * Parse `game.moveTimestamps` (string deciseconds dipisah koma, misal "5998,5985,...")
 * menjadi array snapshot clock per ply: `clocks[0] = awal`, `clocks[ply] = { w, b }` (dalam detik).
 *
 * @param {string | number[]} rawTimestamps
 * @param {Array<object>} moves - Verbose moves dari chess.js
 * @param {number | null} initialSeconds
 * @returns {Array<{ w: number | null, b: number | null }> | null}
 */
export function parseMoveTimestampsToClocks(rawTimestamps, moves, initialSeconds = null) {
  if (!rawTimestamps || !Array.isArray(moves) || moves.length === 0) return null;

  const list = Array.isArray(rawTimestamps)
    ? rawTimestamps.map(Number)
    : String(rawTimestamps)
        .split(',')
        .map((s) => Number(s.trim()));

  const validList = list.filter((n) => !Number.isNaN(n) && n >= 0);
  if (validList.length === 0) return null;

  // Deteksi skala: Chess.com live callback memakai deciseconds (persepuluh detik).
  // Jika baseTime tersedia & nilai pertama ~10x baseTime, bagi 10. Default bagi 10 sesuai spec Chess.com.
  let divisor = 10;
  if (initialSeconds && validList[0] > 0) {
    const ratio = validList[0] / initialSeconds;
    if (ratio >= 0.4 && ratio <= 1.6) {
      divisor = 1;
    } else if (ratio >= 400 && ratio <= 1600) {
      divisor = 1000;
    }
  }

  const startW = initialSeconds ?? (validList[0] != null ? validList[0] / divisor : null);
  const startB = initialSeconds ?? (validList[1] != null ? validList[1] / divisor : startW);

  const clocks = [{ w: startW, b: startB }];
  let curW = startW;
  let curB = startB;

  for (let i = 0; i < moves.length; i++) {
    const ts = list[i];
    if (ts != null && !Number.isNaN(ts) && ts >= 0) {
      const sec = ts / divisor;
      if (moves[i].color === 'w') {
        curW = sec;
      } else {
        curB = sec;
      }
    }
    clocks.push({ w: curW, b: curB });
  }

  return clocks;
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
 * Ekstrak nama pemain, rating, hasil, clock (`moveTimestamps`), ECO & pembukaan,
 * serta langkah legal dari response JSON Cloudflare Worker proxy.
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

  const extractPlayerVisuals = (playerObj) => ({
    avatarUrl: buildProxiedImageUrl(playerObj?.avatarUrl || playerObj?.avatar),
    flairUrl: buildProxiedImageUrl(playerObj?.flair?.images?.png),
    flairDescription: sanitizeMetaText(
      playerObj?.flair?.description || playerObj?.flair?.name
    ),
  });

  const whiteVisuals = extractPlayerVisuals(whiteObj);
  const blackVisuals = extractPlayerVisuals(blackObj);

  // Tentukan hasil pertandingan (1-0, 0-1, 1/2-1/2, *)
  let result = pgnHeaders.Result || '*';
  if (result === '*' && game.colorOfWinner) {
    const winner = String(game.colorOfWinner).toLowerCase();
    if (winner === 'white' || winner === 'w') result = '1-0';
    else if (winner === 'black' || winner === 'b') result = '0-1';
  } else if (result === '*' && game.isFinished) {
    result = '1/2-1/2';
  }

  const eco = sanitizeMetaText(pgnHeaders.ECO || game.eco);
  const opening =
    sanitizeMetaText(pgnHeaders.Opening) ||
    sanitizeMetaText(game.openingName) ||
    cleanEcoUrlToOpening(pgnHeaders.ECOUrl || game.ecoUrl || '');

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

  const initialSeconds = parseInitialClockSeconds(pgnHeaders.TimeControl, game.baseTime1);
  const clocks = parseMoveTimestampsToClocks(game.moveTimestamps, moves, initialSeconds);

  // Set header PGN pada instance chess agar fitur Salin PGN ikut rapi
  chess.setHeader('Event', pgnHeaders.Event || 'Live Chess');
  chess.setHeader('Site', 'Chess.com');
  chess.setHeader('White', String(whiteName));
  chess.setHeader('Black', String(blackName));
  if (whiteRating) chess.setHeader('WhiteElo', String(whiteRating));
  if (blackRating) chess.setHeader('BlackElo', String(blackRating));
  if (eco) chess.setHeader('ECO', String(eco));
  chess.setHeader('Result', result);

  return {
    source: 'Chess.com',
    gameId,
    startFen: resolvedStartFen,
    moves,
    clocks,
    pgn: chess.pgn(),
    meta: {
      white: {
        name: String(whiteName),
        rating: whiteRating ? String(whiteRating) : '',
        ...whiteVisuals,
      },
      black: {
        name: String(blackName),
        rating: blackRating ? String(blackRating) : '',
        ...blackVisuals,
      },
      result,
      resultMessage: game.resultMessage || pgnHeaders.Termination || '',
      event: pgnHeaders.Event || 'Chess.com Game',
      date: pgnHeaders.Date || '',
      timeControl: formatTimeControl(pgnHeaders.TimeControl || game.baseTime1),
      eco: String(eco || ''),
      opening: String(opening || ''),
    },
  };
}
