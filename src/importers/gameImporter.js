import { Chess } from 'chess.js';
import {
  cleanEcoUrlToOpening,
  parseChessComPayload,
  sanitizeMetaText,
} from './chessComDecoder.js';

const CHESSCOM_PROXY_BASE = 'https://penelaah.fikrisalim-ra.workers.dev/';
const STANDARD_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Kamus kode ECO umum agar kode ECO seperti "B01" tanpa header [Opening]
 * tetap tampil dengan nama pembukaan yang benar dan tidak pernah "Undefined".
 */
const ECO_CODE_NAMES = {
  A00: 'Pembukaan Tidak Standar',
  A01: "Nimzowitsch-Larsen Attack",
  A02: "Bird's Opening",
  A04: 'Réti Opening',
  A06: 'Réti Opening',
  A10: 'English Opening',
  A40: "Queen's Pawn Opening",
  A45: 'Indian Game / London System',
  B00: "King's Pawn Opening",
  B01: 'Scandinavian Defense',
  B02: "Alekhine's Defense",
  B06: 'Modern Defense',
  B07: 'Pirc Defense',
  B10: 'Caro-Kann Defense',
  B12: 'Caro-Kann Defense',
  B20: 'Sicilian Defense',
  B21: 'Sicilian Defense: Smith-Morra / McDonnell',
  B22: 'Sicilian Defense: Alapin',
  B23: 'Sicilian Defense: Closed',
  B30: 'Sicilian Defense: Old Sicilian',
  B32: 'Sicilian Defense: Open',
  B50: 'Sicilian Defense',
  B90: 'Sicilian Defense: Najdorf',
  C00: 'French Defense',
  C01: 'French Defense: Exchange',
  C02: 'French Defense: Advance',
  C20: "King's Pawn Game",
  C23: "Bishop's Opening",
  C25: 'Vienna Game',
  C30: "King's Gambit",
  C40: "King's Knight Opening",
  C41: 'Philidor Defense',
  C42: "Petrov's Defense",
  C44: 'Scotch Game',
  C45: 'Scotch Game',
  C46: 'Three Knights Game',
  C47: 'Four Knights Game',
  C50: 'Italian Game',
  C53: 'Italian Game: Giuoco Piano',
  C55: 'Italian Game: Two Knights Defense',
  C60: 'Ruy Lopez',
  C65: 'Ruy Lopez: Berlin Defense',
  D00: "Queen's Pawn Game",
  D02: 'London System',
  D06: "Queen's Gambit",
  D10: 'Slav Defense',
  D20: "Queen's Gambit Accepted",
  D30: "Queen's Gambit Declined",
  E00: 'Catalan / Indian Defense',
  E20: 'Nimzo-Indian Defense',
  E60: "King's Indian Defense",
};

/**
 * Kamus pembukaan populer fallback untuk PGN manual yang tidak menyertakan header [ECO]/[Opening].
 */
const COMMON_OPENINGS = [
  ['e4 e5 Nf3 Nc6 Bb5', 'C60', 'Ruy Lopez'],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5', 'C50', 'Italian Game: Giuoco Piano'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6', 'C55', 'Italian Game: Two Knights Defense'],
  ['e4 e5 Nf3 Nc6 Bc4', 'C50', 'Italian Game'],
  ['e4 e5 Nf3 Nc6 d4', 'C44', 'Scotch Game'],
  ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'C47', 'Four Knights Game'],
  ['e4 e5 Nf3 Nf6', 'C42', "Petrov's Defense"],
  ['e4 e5 Nf3 d6', 'C41', 'Philidor Defense'],
  ['e4 e5 f4', 'C30', "King's Gambit"],
  ['e4 e5 Nc3', 'C25', 'Vienna Game'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'B90', 'Sicilian Defense: Najdorf'],
  ['e4 c5 Nf3 Nc6 d4', 'B32', 'Sicilian Defense: Open'],
  ['e4 c5 c3', 'B22', 'Sicilian Defense: Alapin'],
  ['e4 c5', 'B20', 'Sicilian Defense'],
  ['e4 e6', 'C00', 'French Defense'],
  ['e4 c6', 'B10', 'Caro-Kann Defense'],
  ['e4 d5', 'B01', 'Scandinavian Defense'],
  ['e4 Nf6', 'B02', "Alekhine's Defense"],
  ['e4 d6 d4 Nf6', 'B07', 'Pirc Defense'],
  ['d4 d5 c4 e6', 'D30', "Queen's Gambit Declined"],
  ['d4 d5 c4 dxc4', 'D20', "Queen's Gambit Accepted"],
  ['d4 d5 c4 c6', 'D10', 'Slav Defense'],
  ['d4 d5 c4', 'D06', "Queen's Gambit"],
  ['d4 d5 Bf4', 'D02', 'London System'],
  ['d4 Nf6 c4 g6 Nc3 Bg7', 'E60', "King's Indian Defense"],
  ['d4 Nf6 c4 e6 Nc3 Bb4', 'E20', 'Nimzo-Indian Defense'],
  ['d4 Nf6 Bf4', 'A45', 'London System'],
  ['c4', 'A10', 'English Opening'],
  ['Nf3', 'A04', 'Réti Opening'],
];

/**
 * Lookup nama pembukaan dari kode ECO (misal B01 -> Scandinavian Defense).
 */
export function lookupEcoCodeName(ecoCode) {
  const clean = sanitizeMetaText(ecoCode).toUpperCase();
  if (!clean) return '';
  if (ECO_CODE_NAMES[clean]) return ECO_CODE_NAMES[clean];
  // Fallback berdasarkan grup huruf/puluhan terdekat bila kode ECO spesifik belum ada
  const groupPrefix = `${clean.slice(0, 2)}0`;
  if (ECO_CODE_NAMES[groupPrefix]) return ECO_CODE_NAMES[groupPrefix];
  return '';
}

/**
 * Deteksi pembukaan fallback dari daftar langkah SAN jika header ECO/Opening kosong.
 */
function detectOpeningFromMoves(moves) {
  if (!Array.isArray(moves) || moves.length === 0) return { eco: '', opening: '' };
  const sanSeq = moves
    .slice(0, 12)
    .map((m) => m.san)
    .join(' ');
  for (const [prefix, eco, name] of COMMON_OPENINGS) {
    if (sanSeq === prefix || sanSeq.startsWith(`${prefix} `)) {
      return { eco, opening: name };
    }
  }
  return { eco: '', opening: '' };
}

/**
 * Parse format `[%clk H:MM:SS.s]` dari komentar PGN (Chess.com PubAPI & Lichess)
 * menjadi array snapshot clock per ply: `clocks[0] = awal`, `clocks[ply] = { w, b }` (detik).
 */
export function parsePgnClocks(pgnText, moves, timeControlHeader = '') {
  if (!pgnText || !Array.isArray(moves) || moves.length === 0) return null;

  const clkRegex = /\[%clk\s+(\d+):(\d{2}):(\d{2}(?:\.\d+)?)\]/g;
  const clkSeconds = [];
  let match;
  while ((match = clkRegex.exec(pgnText)) !== null) {
    const hours = Number(match[1]);
    const mins = Number(match[2]);
    const secs = Number(match[3]);
    clkSeconds.push(hours * 3600 + mins * 60 + secs);
  }

  if (clkSeconds.length === 0) return null;

  let initialSec = null;
  if (timeControlHeader && !String(timeControlHeader).includes('/')) {
    const parsedBase = Number(String(timeControlHeader).split('+')[0]);
    if (!Number.isNaN(parsedBase) && parsedBase > 0) {
      initialSec = parsedBase;
    }
  }

  const startW = initialSec ?? clkSeconds[0] ?? null;
  const startB = initialSec ?? clkSeconds[1] ?? startW;

  const clocks = [{ w: startW, b: startB }];
  let curW = startW;
  let curB = startB;

  for (let i = 0; i < moves.length; i++) {
    const val = clkSeconds[i];
    if (val != null) {
      if (moves[i].color === 'w') curW = val;
      else curB = val;
    }
    clocks.push({ w: curW, b: curB });
  }

  return clocks;
}

/**
 * Format detik sisa waktu menjadi `M:SS` (atau `0:SS.d` bila < 20 detik, dan `H:MM:SS` bila >= 1 jam).
 */
export function formatClockSeconds(seconds) {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) return '';
  const totalSec = Math.max(0, seconds);

  if (totalSec >= 3600) {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = Math.floor(totalSec % 60);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  if (totalSec < 20 && totalSec % 1 !== 0) {
    const tenths = Math.floor((totalSec % 1) * 10);
    return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Format label ECO + nama pembukaan secara ringkas, misal `B01 · Scandinavian Defense`.
 * Dijamin tidak pernah menghasilkan kata "Undefined" — menggunakan kamus ECO atau
 * fallback "Pembukaan Tidak Standar" bila nama pembukaan tidak ditemukan.
 */
export function formatEcoOpening(eco, opening, hasMoves = false) {
  const cleanEco = sanitizeMetaText(eco);
  let cleanOpening = sanitizeMetaText(opening);

  if (!cleanOpening && cleanEco) {
    cleanOpening = lookupEcoCodeName(cleanEco);
  }

  if (cleanEco && cleanOpening) {
    return `${cleanEco} · ${cleanOpening}`;
  }
  if (cleanEco && !cleanOpening) {
    return `${cleanEco} · Pembukaan Tidak Standar`;
  }
  if (cleanOpening) {
    return cleanOpening;
  }
  return hasMoves ? 'Pembukaan Tidak Standar' : '';
}

function formatTimeControlLabel(tc) {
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
 * Deteksi otomatis jenis input dari user.
 * @param {string} rawInput
 * @returns {{ type: 'chesscom' | 'lichess' | 'fen' | 'pgn' | 'empty', id?: string, value?: string }}
 */
export function detectInputType(rawInput) {
  const input = (rawInput || '').trim();
  if (!input) return { type: 'empty' };

  // 1. Link Chess.com (live, daily, analysis, mobile, dll.)
  const chessComMatch = input.match(
    /(?:https?:\/\/)?(?:www\.|m\.)?chess\.com\/(?:analysis\/)?(?:game\/(?:live|daily)\/|live\/game\/|daily\/game\/)(\d+)/i
  );
  if (chessComMatch) {
    return { type: 'chesscom', id: chessComMatch[1], value: input };
  }

  // 2. Link Lichess
  const lichessMatch = input.match(
    /(?:https?:\/\/)?(?:www\.)?lichess\.org\/(?:game\/export\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(?:white|black))?(?:[?#].*)?$/i
  );
  if (lichessMatch) {
    return { type: 'lichess', id: lichessMatch[1], value: input };
  }

  // 3. Cek apakah FEN valid (single line, 7 buah '/' pada bagian papan)
  const firstLine = input.split(/\r?\n/)[0].trim();
  const isSingleLine = !input.includes('\n');
  if (
    isSingleLine &&
    /^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s+[wb]\s+[KQkq-]+\s+[a-h36-](?:\s+\d+\s+\d+)?)?$/.test(
      firstLine
    )
  ) {
    return { type: 'fen', value: firstLine };
  }

  // 4. Default anggap PGN manual
  return { type: 'pgn', value: input };
}

/**
 * Impor pertandingan dari Chess.com via Cloudflare Worker proxy.
 * @param {string} gameId
 */
async function importFromChessCom(gameId) {
  const url = `${CHESSCOM_PROXY_BASE}?id=${encodeURIComponent(gameId)}`;
  let response;

  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    throw new Error(
      `Gagal menghubungi proxy Chess.com (${err.message}). Pastikan koneksi internet aktif.`
    );
  }

  if (!response.ok) {
    throw new Error(`Proxy Chess.com merespons error HTTP ${response.status} untuk Game ID ${gameId}.`);
  }

  const data = await response.json();
  if (data?.error) {
    throw new Error(`Chess.com proxy error: ${data.error}`);
  }

  const parsed = parseChessComPayload(data, gameId);
  const fallback = detectOpeningFromMoves(parsed.moves);
  if (!parsed.meta.eco) parsed.meta.eco = fallback.eco;
  if (!parsed.meta.opening) {
    parsed.meta.opening = lookupEcoCodeName(parsed.meta.eco) || fallback.opening;
  }
  return parsed;
}

/**
 * Impor PGN dari API publik Lichess (termasuk clock & opening).
 * @param {string} gameId
 */
async function importFromLichess(gameId) {
  const url = `https://lichess.org/game/export/${encodeURIComponent(gameId)}?clocks=true&evals=false&opening=true`;
  let response;

  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/x-chess-pgn' },
    });
  } catch (err) {
    throw new Error(`Gagal menghubungi Lichess (${err.message}). Cek koneksi internet kamu.`);
  }

  if (response.status === 404) {
    throw new Error(`Game Lichess dengan ID "${gameId}" tidak ditemukan atau bersifat privat.`);
  }
  if (!response.ok) {
    throw new Error(`Lichess API merespons error HTTP ${response.status}.`);
  }

  const pgnText = await response.text();
  if (!pgnText || !pgnText.trim()) {
    throw new Error('PGN dari Lichess kosong.');
  }

  return parsePgnText(pgnText, 'Lichess', gameId);
}

/**
 * Parse teks PGN menggunakan `chess.js`, termasuk ekstraksi clock `[%clk ...]` dan ECO/Opening.
 * @param {string} pgnText
 * @param {string} [source='PGN']
 * @param {string} [gameId='']
 */
export function parsePgnText(pgnText, source = 'PGN', gameId = '') {
  const chess = new Chess();
  try {
    chess.loadPgn(pgnText.trim());
  } catch (err) {
    throw new Error(`Format PGN tidak valid: ${err.message}`);
  }

  const headers = chess.getHeaders ? chess.getHeaders() : chess.header();
  const moves = chess.history({ verbose: true });

  let startFen = STANDARD_START_FEN;
  if (headers?.FEN) {
    startFen = headers.FEN;
  } else if (moves.length > 0 && moves[0].before) {
    startFen = moves[0].before;
  } else {
    startFen = chess.fen();
  }

  const fallback = detectOpeningFromMoves(moves);
  let eco = sanitizeMetaText(headers?.ECO) || fallback.eco;
  let opening =
    sanitizeMetaText(headers?.Opening) ||
    cleanEcoUrlToOpening(headers?.ECOUrl || '') ||
    lookupEcoCodeName(eco) ||
    fallback.opening;

  const clocks = parsePgnClocks(pgnText, moves, headers?.TimeControl || '');

  return {
    source,
    gameId,
    startFen,
    moves,
    clocks,
    pgn: chess.pgn(),
    meta: {
      white: {
        name: headers?.White || 'Putih',
        rating: headers?.WhiteElo && headers.WhiteElo !== '?' ? String(headers.WhiteElo) : '',
        avatarUrl: '',
        flairUrl: '',
        flairDescription: '',
      },
      black: {
        name: headers?.Black || 'Hitam',
        rating: headers?.BlackElo && headers.BlackElo !== '?' ? String(headers.BlackElo) : '',
        avatarUrl: '',
        flairUrl: '',
        flairDescription: '',
      },
      result: headers?.Result || '*',
      resultMessage: headers?.Termination || '',
      event: headers?.Event || (source === 'Lichess' ? 'Lichess Game' : 'PGN Manual'),
      date: headers?.Date || headers?.UTCDate || '',
      timeControl: formatTimeControlLabel(headers?.TimeControl || ''),
      eco,
      opening,
    },
  };
}

/**
 * Parse string FEN posisi tunggal.
 * @param {string} fenText
 */
export function parseFenText(fenText) {
  let normalized = fenText.trim();
  const parts = normalized.split(/\s+/);
  if (parts.length === 1) {
    normalized = `${parts[0]} w - - 0 1`;
  } else if (parts.length === 4) {
    normalized = `${normalized} 0 1`;
  }

  let chess;
  try {
    chess = new Chess(normalized);
  } catch (err) {
    throw new Error(`Format FEN tidak valid: ${err.message}`);
  }

  return {
    source: 'FEN',
    gameId: '',
    startFen: chess.fen(),
    moves: [],
    clocks: null,
    pgn: '',
    meta: {
      white: { name: 'Putih', rating: '', avatarUrl: '', flairUrl: '', flairDescription: '' },
      black: { name: 'Hitam', rating: '', avatarUrl: '', flairUrl: '', flairDescription: '' },
      result: '*',
      resultMessage: '',
      event: 'Posisi FEN Kustom',
      date: '',
      timeControl: '',
      eco: '',
      opening: '',
    },
  };
}

/**
 * Entry point universal untuk mengimpor game dari 3 jenis input:
 * Link Chess.com, Link Lichess, atau teks PGN/FEN manual.
 *
 * @param {string} rawInput
 */
export async function importGameFromInput(rawInput) {
  const detected = detectInputType(rawInput);

  switch (detected.type) {
    case 'empty':
      throw new Error('Masukkan link Chess.com, link Lichess, PGN, atau FEN terlebih dahulu.');
    case 'chesscom':
      return importFromChessCom(detected.id);
    case 'lichess':
      return importFromLichess(detected.id);
    case 'fen':
      return parseFenText(detected.value);
    case 'pgn':
      return parsePgnText(detected.value, 'PGN');
    default:
      throw new Error('Format input tidak dikenali.');
  }
}

export { STANDARD_START_FEN };
