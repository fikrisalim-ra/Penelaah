import { Chess } from 'chess.js';
import { parseChessComPayload } from './chessComDecoder.js';

const CHESSCOM_PROXY_BASE = 'https://penelaah.fikrisalim-ra.workers.dev/';
const STANDARD_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Deteksi otomatis jenis input dari user.
 * @param {string} rawInput
 * @returns {{ type: 'chesscom' | 'lichess' | 'fen' | 'pgn' | 'empty', id?: string, value?: string }}
 */
export function detectInputType(rawInput) {
  const input = (rawInput || '').trim();
  if (!input) return { type: 'empty' };

  // 1. Link Chess.com (live, daily, analysis, mobile, dll.)
  // Contoh: https://www.chess.com/game/live/190128333064
  //         https://www.chess.com/live/game/190128333064
  //         https://www.chess.com/analysis/game/live/190128333064
  const chessComMatch = input.match(
    /(?:https?:\/\/)?(?:www\.|m\.)?chess\.com\/(?:analysis\/)?(?:game\/(?:live|daily)\/|live\/game\/|daily\/game\/)(\d+)/i
  );
  if (chessComMatch) {
    return { type: 'chesscom', id: chessComMatch[1], value: input };
  }

  // 2. Link Lichess
  // Contoh: https://lichess.org/q7ZvsdUF
  //         https://lichess.org/q7ZvsdUF/black
  //         https://lichess.org/q7ZvsdUF1234 (12-char player link -> ambil 8 char pertama)
  //         https://lichess.org/game/export/q7ZvsdUF
  const lichessMatch = input.match(
    /(?:https?:\/\/)?(?:www\.)?lichess\.org\/(?:game\/export\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(?:white|black))?(?:[?#].*)?$/i
  );
  if (lichessMatch) {
    return { type: 'lichess', id: lichessMatch[1], value: input };
  }

  // 3. Cek apakah FEN valid (single line, 7 buah '/' pada bagian papan)
  const firstLine = input.split(/\r?\n/)[0].trim();
  const isSingleLine = !input.includes('\n');
  if (isSingleLine && /^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s+[wb]\s+[KQkq-]+\s+[a-h36-](?:\s+\d+\s+\d+)?)?$/.test(firstLine)) {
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

  return parseChessComPayload(data, gameId);
}

/**
 * Impor PGN dari API publik Lichess.
 * @param {string} gameId
 */
async function importFromLichess(gameId) {
  const url = `https://lichess.org/game/export/${encodeURIComponent(gameId)}?clocks=false&evals=false&opening=true`;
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
 * Parse teks PGN menggunakan `chess.js`.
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

  // Tentukan FEN awal (bisa custom FEN bila PGN memakai header [SetUp "1"] & [FEN "..."])
  let startFen = STANDARD_START_FEN;
  if (headers?.FEN) {
    startFen = headers.FEN;
  } else if (moves.length > 0 && moves[0].before) {
    startFen = moves[0].before;
  } else {
    startFen = chess.fen();
  }

  return {
    source,
    gameId,
    startFen,
    moves,
    pgn: chess.pgn(),
    meta: {
      white: {
        name: headers?.White || 'Putih',
        rating: headers?.WhiteElo && headers.WhiteElo !== '?' ? String(headers.WhiteElo) : '',
      },
      black: {
        name: headers?.Black || 'Hitam',
        rating: headers?.BlackElo && headers.BlackElo !== '?' ? String(headers.BlackElo) : '',
      },
      result: headers?.Result || '*',
      resultMessage: headers?.Termination || '',
      event: headers?.Event || (source === 'Lichess' ? 'Lichess Game' : 'PGN Manual'),
      date: headers?.Date || headers?.UTCDate || '',
      timeControl: headers?.TimeControl || '',
      opening: headers?.Opening || '',
    },
  };
}

/**
 * Parse string FEN posisi tunggal.
 * @param {string} fenText
 */
export function parseFenText(fenText) {
  let normalized = fenText.trim();
  // Lengkapi FEN singkat yang hanya memiliki piece placement saja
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
    pgn: '',
    meta: {
      white: { name: 'Putih', rating: '' },
      black: { name: 'Hitam', rating: '' },
      result: '*',
      resultMessage: '',
      event: 'Posisi FEN Kustom',
      date: '',
      timeControl: '',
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
