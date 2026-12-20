/**
 * Quick Import Game Terbaru via Chess.com Public API:
 * `https://api.chess.com/pub/player/{username}/games/archives`
 * Dilengkapi penyimpanan daftar riwayat username di `localStorage`.
 */

const USERNAME_STORAGE_KEY = 'penelaah_chesscom_username';
const USERNAME_HISTORY_KEY = 'penelaah_chesscom_history';
const MAX_HISTORY_ITEMS = 8;
const PUB_API_BASE = 'https://api.chess.com/pub/player';

export function getSavedChessComUsername() {
  try {
    return localStorage.getItem(USERNAME_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function getChessComUsernameHistory() {
  try {
    const raw = localStorage.getItem(USERNAME_HISTORY_KEY);
    let list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) list = [];
    list = list.filter((u) => typeof u === 'string' && u.trim().length > 0);

    // Migrasi dari key tunggal lama bila history masih kosong
    if (list.length === 0) {
      const single = getSavedChessComUsername();
      if (single) list = [single];
    }
    return list.slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function saveChessComUsername(username) {
  try {
    const clean = (username || '').trim();
    if (!clean) return;
    localStorage.setItem(USERNAME_STORAGE_KEY, clean);

    const existing = getChessComUsernameHistory().filter(
      (u) => u.toLowerCase() !== clean.toLowerCase()
    );
    const updated = [clean, ...existing].slice(0, MAX_HISTORY_ITEMS);
    localStorage.setItem(USERNAME_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
}

export function removeChessComUsernameFromHistory(username) {
  try {
    const target = (username || '').trim().toLowerCase();
    const updated = getChessComUsernameHistory().filter((u) => u.toLowerCase() !== target);
    localStorage.setItem(USERNAME_HISTORY_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

function normalizeResultForUser(game, usernameLower) {
  const isWhite = game.white?.username?.toLowerCase() === usernameLower;
  const userSide = isWhite ? game.white : game.black;
  const oppSide = isWhite ? game.black : game.white;
  const res = String(userSide?.result || '').toLowerCase();

  let outcome = 'draw';
  let outcomeLabel = 'Remis';
  if (res === 'win') {
    outcome = 'win';
    outcomeLabel = 'Menang';
  } else if (
    [
      'checkmated',
      'resigned',
      'timeout',
      'abandoned',
      'lose',
      'kingofthehill',
      'threecheck',
      'bughousepartnerlose',
    ].includes(res)
  ) {
    outcome = 'loss';
    outcomeLabel = 'Kalah';
  }

  return {
    userColor: isWhite ? 'white' : 'black',
    userRating: userSide?.rating || '',
    opponentName: oppSide?.username || 'Lawan',
    opponentRating: oppSide?.rating || '',
    outcome,
    outcomeLabel,
  };
}

function formatShortDate(unixSeconds) {
  if (!unixSeconds) return '';
  try {
    const d = new Date(unixSeconds * 1000);
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function formatTimeClassLabel(timeClass, timeControl) {
  const map = {
    bullet: 'Bullet',
    blitz: 'Blitz',
    rapid: 'Rapid',
    daily: 'Daily',
  };
  const cls = map[String(timeClass || '').toLowerCase()] || timeClass || 'Live';
  if (!timeControl) return cls;
  const tcStr = String(timeControl);
  if (tcStr.includes('/')) return cls;
  const [baseStr, incStr] = tcStr.split('+');
  const baseSec = Number(baseStr);
  if (Number.isNaN(baseSec)) return cls;
  const baseLabel = baseSec >= 60 ? `${Math.floor(baseSec / 60)}m` : `${baseSec}s`;
  const fullTc = incStr && Number(incStr) > 0 ? `${baseLabel}+${incStr}` : baseLabel;
  return `${cls} ${fullTc}`;
}

/**
 * Ambil hingga 15 game catur standar terakhir milik username Chess.com.
 */
export async function fetchRecentChessComGames(rawUsername, limit = 15) {
  const clean = (rawUsername || '').trim();
  if (!clean) {
    throw new Error('Masukkan username Chess.com terlebih dahulu.');
  }
  if (!/^[a-zA-Z0-9_-]{2,40}$/.test(clean)) {
    throw new Error('Format username Chess.com tidak valid.');
  }

  const usernameLower = clean.toLowerCase();
  const archivesUrl = `${PUB_API_BASE}/${encodeURIComponent(usernameLower)}/games/archives`;

  let archivesRes;
  try {
    archivesRes = await fetch(archivesUrl, {
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    throw new Error(`Gagal terhubung ke Chess.com Public API (${err.message}).`);
  }

  if (archivesRes.status === 404) {
    throw new Error(`Username "${clean}" tidak ditemukan di Chess.com.`);
  }
  if (!archivesRes.ok) {
    throw new Error(`Chess.com API error HTTP ${archivesRes.status}.`);
  }

  const archivesJson = await archivesRes.json();
  const archiveUrls = Array.isArray(archivesJson?.archives) ? archivesJson.archives : [];
  if (archiveUrls.length === 0) {
    throw new Error(`Belum ada riwayat pertandingan publik untuk "${clean}".`);
  }

  const collected = [];
  const maxMonthsToScan = Math.min(3, archiveUrls.length);

  for (let i = 0; i < maxMonthsToScan && collected.length < limit; i++) {
    const monthUrl = archiveUrls[archiveUrls.length - 1 - i];
    const monthRes = await fetch(monthUrl, { headers: { Accept: 'application/json' } });
    if (!monthRes.ok) continue;

    const monthJson = await monthRes.json();
    const games = Array.isArray(monthJson?.games) ? monthJson.games : [];

    const standardGames = games
      .filter((g) => g && g.pgn && (!g.rules || g.rules === 'chess'))
      .sort((a, b) => (b.end_time || 0) - (a.end_time || 0));

    for (const g of standardGames) {
      if (collected.length >= limit) break;
      const summary = normalizeResultForUser(g, usernameLower);
      collected.push({
        url: g.url || '',
        pgn: g.pgn,
        endTime: g.end_time || 0,
        dateLabel: formatShortDate(g.end_time),
        timeLabel: formatTimeClassLabel(g.time_class, g.time_control),
        timeClass: g.time_class || 'live',
        rated: Boolean(g.rated),
        ...summary,
      });
    }
  }

  if (collected.length === 0) {
    throw new Error(`Tidak ditemukan pertandingan catur standar dengan PGN untuk "${clean}".`);
  }

  saveChessComUsername(clean);
  return {
    username: clean,
    games: collected,
  };
}
