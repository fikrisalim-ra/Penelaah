import { Chess } from 'chess.js';
import './style.css';
import {
  STANDARD_START_FEN,
  detectInputType,
  formatClockSeconds,
  importGameFromInput,
  parsePgnText,
} from './importers/gameImporter.js';
import {
  fetchRecentChessComGames,
  getChessComUsernameHistory,
  getSavedChessComUsername,
  removeChessComUsernameFromHistory,
} from './importers/chessComUserApi.js';
import { StockfishEngine } from './engine/stockfishEngine.js';
import {
  formatScore,
  runFullGameReview,
  uciLineToSan,
} from './engine/reviewAnalyzer.js';
import { BoardController } from './ui/boardController.js';
import { EvalBarController } from './ui/evalBar.js';
import { MoveListView } from './ui/moveListView.js';
import { SoundManager } from './ui/soundManager.js';

const AUTO_REVIEW_STORAGE_KEY = 'penelaah_auto_review';
const WELCOME_STORAGE_KEY = 'penelaah_welcome_seen';

// Contoh cepat untuk modal PGN / FEN (Morphy's Opera Game punya banyak pengorbanan!)
const SAMPLE_OPERA_PGN = `[Event "A Night at the Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[WhiteElo "2600"]
[BlackElo "1950"]
[ECO "C41"]
[Opening "Philidor Defense"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6
7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7
12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

const SAMPLE_TACTIC_FEN =
  'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 6';

function loadAutoReviewPref() {
  try {
    const saved = localStorage.getItem(AUTO_REVIEW_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

function saveAutoReviewPref(enabled) {
  try {
    localStorage.setItem(AUTO_REVIEW_STORAGE_KEY, String(Boolean(enabled)));
  } catch {
    // Abaikan bila localStorage tidak tersedia
  }
}

function hasSeenWelcome() {
  try {
    return localStorage.getItem(WELCOME_STORAGE_KEY) === 'true';
  } catch {
    return true;
  }
}

function markWelcomeSeen() {
  try {
    localStorage.setItem(WELCOME_STORAGE_KEY, 'true');
  } catch {
    // Abaikan bila localStorage tidak tersedia
  }
}

// ==========================================
// Application State
// ==========================================
const state = {
  source: 'Board',
  startFen: STANDARD_START_FEN,
  moves: [],
  fens: [STANDARD_START_FEN],
  clocks: null,
  currentPly: 0,
  meta: {
    white: { name: 'Putih', rating: '', avatarUrl: '', flairUrl: '', flairDescription: '' },
    black: { name: 'Hitam', rating: '', avatarUrl: '', flairUrl: '', flairDescription: '' },
    result: '*',
    resultMessage: '',
    event: '',
    date: '',
    timeControl: '',
    eco: '',
    opening: '',
  },
  exploreChess: null,
  exploreLastMove: null,

  liveEnabled: true,
  autoReview: loadAutoReviewPref(),
  pendingAutoReview: false,
  reviewing: false,
  reviewRunId: 0,
  reviewData: null,
  orientation: 'white',
  activeTab: 'notation',
};

// ==========================================
// DOM Elements
// ==========================================
const els = {
  importForm: document.getElementById('import-form'),
  importInput: document.getElementById('import-input'),
  inputTypePill: document.getElementById('input-type-pill'),
  btnClearInput: document.getElementById('btn-clear-input'),
  btnImport: document.getElementById('btn-import'),
  btnOpenModal: document.getElementById('btn-open-modal'),
  btnOpenUsername: document.getElementById('btn-open-username'),
  btnOpenInfo: document.getElementById('btn-open-info'),

  engineStatusPill: document.getElementById('engine-status-pill'),
  engineStatusText: document.getElementById('engine-status-text'),
  engineDepthBadge: document.getElementById('engine-depth-badge'),
  toggleLiveEngine: document.getElementById('toggle-live-engine'),
  pvLines: document.getElementById('pv-lines'),

  btnFirst: document.getElementById('btn-first'),
  btnPrev: document.getElementById('btn-prev'),
  btnNext: document.getElementById('btn-next'),
  btnLast: document.getElementById('btn-last'),
  btnSound: document.getElementById('btn-sound'),
  btnFlip: document.getElementById('btn-flip'),
  btnCopyFen: document.getElementById('btn-copy-fen'),
  btnCopyPgn: document.getElementById('btn-copy-pgn'),
  btnResetBoard: document.getElementById('btn-reset-board'),

  exploreBanner: document.getElementById('explore-banner'),
  btnExitExplore: document.getElementById('btn-exit-explore'),

  playerTopAvatar: document.getElementById('player-top-avatar'),
  playerTopAvatarImg: document.getElementById('player-top-avatar-img'),
  playerTopAvatarFallback: document.getElementById('player-top-avatar-fallback'),
  playerTopName: document.getElementById('player-top-name'),
  playerTopFlair: document.getElementById('player-top-flair'),
  playerTopRating: document.getElementById('player-top-rating'),
  playerTopAccuracy: document.getElementById('player-top-accuracy'),
  playerTopResult: document.getElementById('player-top-result'),
  playerTopClock: document.getElementById('player-top-clock'),

  playerBottomAvatar: document.getElementById('player-bottom-avatar'),
  playerBottomAvatarImg: document.getElementById('player-bottom-avatar-img'),
  playerBottomAvatarFallback: document.getElementById('player-bottom-avatar-fallback'),
  playerBottomName: document.getElementById('player-bottom-name'),
  playerBottomFlair: document.getElementById('player-bottom-flair'),
  playerBottomRating: document.getElementById('player-bottom-rating'),
  playerBottomAccuracy: document.getElementById('player-bottom-accuracy'),
  playerBottomResult: document.getElementById('player-bottom-result'),
  playerBottomClock: document.getElementById('player-bottom-clock'),

  toggleAutoReview: document.getElementById('toggle-auto-review'),
  reviewDepthSelect: document.getElementById('review-depth-select'),
  btnFullReview: document.getElementById('btn-full-review'),
  btnCancelReview: document.getElementById('btn-cancel-review'),
  reviewProgressWrap: document.getElementById('review-progress-wrap'),
  reviewProgressLabel: document.getElementById('review-progress-label'),
  reviewProgressPct: document.getElementById('review-progress-pct'),
  reviewProgressBar: document.getElementById('review-progress-bar'),

  tabBtnNotation: document.getElementById('tab-btn-notation'),
  tabBtnSummary: document.getElementById('tab-btn-summary'),
  tabPanelNotation: document.getElementById('tab-panel-notation'),
  tabPanelSummary: document.getElementById('tab-panel-summary'),

  pgnModal: document.getElementById('pgn-modal'),
  modalTextarea: document.getElementById('modal-textarea'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnCancelModal: document.getElementById('btn-cancel-modal'),
  btnSubmitModal: document.getElementById('btn-submit-modal'),
  btnSampleOpera: document.getElementById('btn-sample-opera'),
  btnSampleFen: document.getElementById('btn-sample-fen'),

  usernameModal: document.getElementById('username-modal'),
  usernameForm: document.getElementById('username-form'),
  usernameInput: document.getElementById('username-input'),
  usernameHistoryWrap: document.getElementById('username-history-wrap'),
  usernameHistoryChips: document.getElementById('username-history-chips'),
  btnCloseUsername: document.getElementById('btn-close-username'),
  btnSearchUsername: document.getElementById('btn-search-username'),
  usernameStatus: document.getElementById('username-status'),
  usernameGamesList: document.getElementById('username-games-list'),

  welcomeModal: document.getElementById('welcome-modal'),
  btnAcceptWelcome: document.getElementById('btn-accept-welcome'),
  chkWelcomeLite: document.getElementById('chk-welcome-lite'),

  infoModal: document.getElementById('info-modal'),
  btnCloseInfo: document.getElementById('btn-close-info'),
  btnOkInfo: document.getElementById('btn-ok-info'),
  btnReopenWelcome: document.getElementById('btn-reopen-welcome'),

  toastContainer: document.getElementById('toast-container'),
};

// ==========================================
// Controllers
// ==========================================
const engine = new StockfishEngine();
const evalBar = new EvalBarController();
const sound = new SoundManager();
const moveListView = new MoveListView({
  onSelectPly: (ply) => goToPly(ply, { playSound: true }),
});
const board = new BoardController(document.getElementById('chessboard'), {
  onUserMove: handleBoardUserMove,
});

// ==========================================
// Helpers
// ==========================================
function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s';
    setTimeout(() => toast.remove(), 260);
  }, 3200);
}

function getCurrentChess() {
  if (state.exploreChess) return state.exploreChess;
  return new Chess(state.fens[state.currentPly] || state.startFen);
}

function getCurrentFen() {
  return getCurrentChess().fen();
}

function rebuildFens() {
  const fens = [state.startFen];
  const replay = new Chess(state.startFen);
  for (const mv of state.moves) {
    replay.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    fens.push(replay.fen());
  }
  state.fens = fens;
}

function updateSoundButton() {
  const muted = sound.isMuted();
  els.btnSound.textContent = muted ? '🔇' : '🔊';
  els.btnSound.classList.toggle('is-muted', muted);
  els.btnSound.title = muted
    ? 'Suara dimatikan (klik untuk menyalakan)'
    : 'Suara aktif (klik untuk membisukan)';
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const isNotation = tabName === 'notation';
  els.tabBtnNotation.classList.toggle('active', isNotation);
  els.tabBtnNotation.setAttribute('aria-selected', String(isNotation));
  els.tabPanelNotation.classList.toggle('active', isNotation);

  els.tabBtnSummary.classList.toggle('active', !isNotation);
  els.tabBtnSummary.setAttribute('aria-selected', String(!isNotation));
  els.tabPanelSummary.classList.toggle('active', !isNotation);

  if (isNotation) {
    moveListView.setActivePly(state.currentPly);
  }
}

// ==========================================
// UI Rendering
// ==========================================
function renderClocks(currentTurn) {
  const isWhiteBottom = state.orientation === 'white';
  const bottomColor = isWhiteBottom ? 'w' : 'b';
  const topColor = isWhiteBottom ? 'b' : 'w';

  const clockSnapshot =
    !state.exploreChess && state.clocks ? state.clocks[state.currentPly] : null;

  const applyClock = (el, color) => {
    const sec = clockSnapshot ? clockSnapshot[color] : null;
    if (sec == null) {
      el.classList.add('hidden');
      el.classList.remove('clock-active', 'clock-low');
      return;
    }
    el.textContent = formatClockSeconds(sec);
    el.classList.remove('hidden');
    el.classList.toggle('clock-active', currentTurn === color);
    el.classList.toggle('clock-low', sec <= 30);
  };

  applyClock(els.playerBottomClock, bottomColor);
  applyClock(els.playerTopClock, topColor);
}

function renderPlayerAvatarAndFlair(
  { wrapEl, imgEl, fallbackEl, flairEl },
  player,
  color
) {
  wrapEl.className = `player-avatar-wrap ${color === 'w' ? 'avatar-white' : 'avatar-black'}`;
  fallbackEl.textContent = color === 'w' ? '♔' : '♚';

  const avatarUrl = player?.avatarUrl || '';
  if (avatarUrl) {
    if (imgEl.dataset.src !== avatarUrl) {
      imgEl.dataset.src = avatarUrl;
      imgEl.crossOrigin = 'anonymous';
      imgEl.classList.add('hidden');
      fallbackEl.classList.remove('hidden');

      imgEl.onload = () => {
        if (imgEl.dataset.src === avatarUrl) {
          imgEl.classList.remove('hidden');
          fallbackEl.classList.add('hidden');
        }
      };
      imgEl.onerror = () => {
        if (imgEl.dataset.src === avatarUrl) {
          imgEl.classList.add('hidden');
          fallbackEl.classList.remove('hidden');
        }
      };
      imgEl.src = avatarUrl;
    }
  } else {
    delete imgEl.dataset.src;
    imgEl.removeAttribute('src');
    imgEl.classList.add('hidden');
    fallbackEl.classList.remove('hidden');
  }

  const flairUrl = player?.flairUrl || '';
  const flairDesc = player?.flairDescription || '';
  if (flairUrl) {
    flairEl.title = flairDesc || 'Flair pemain';
    flairEl.alt = flairDesc || 'Flair';
    if (flairEl.dataset.src !== flairUrl) {
      flairEl.dataset.src = flairUrl;
      flairEl.crossOrigin = 'anonymous';
      flairEl.classList.add('hidden');

      flairEl.onload = () => {
        if (flairEl.dataset.src === flairUrl) {
          flairEl.classList.remove('hidden');
        }
      };
      flairEl.onerror = () => {
        if (flairEl.dataset.src === flairUrl) {
          flairEl.classList.add('hidden');
        }
      };
      flairEl.src = flairUrl;
    }
  } else {
    delete flairEl.dataset.src;
    flairEl.removeAttribute('src');
    flairEl.title = '';
    flairEl.classList.add('hidden');
  }
}

function renderPlayerBars() {
  const isWhiteBottom = state.orientation === 'white';
  const bottomPlayer = isWhiteBottom ? state.meta.white : state.meta.black;
  const topPlayer = isWhiteBottom ? state.meta.black : state.meta.white;

  const bottomColor = isWhiteBottom ? 'w' : 'b';
  const topColor = isWhiteBottom ? 'b' : 'w';

  renderPlayerAvatarAndFlair(
    {
      wrapEl: els.playerBottomAvatar,
      imgEl: els.playerBottomAvatarImg,
      fallbackEl: els.playerBottomAvatarFallback,
      flairEl: els.playerBottomFlair,
    },
    bottomPlayer,
    bottomColor
  );
  renderPlayerAvatarAndFlair(
    {
      wrapEl: els.playerTopAvatar,
      imgEl: els.playerTopAvatarImg,
      fallbackEl: els.playerTopAvatarFallback,
      flairEl: els.playerTopFlair,
    },
    topPlayer,
    topColor
  );

  els.playerBottomName.textContent = bottomPlayer.name || (bottomColor === 'w' ? 'Putih' : 'Hitam');
  els.playerBottomRating.textContent = bottomPlayer.rating ? `(${bottomPlayer.rating})` : '';

  els.playerTopName.textContent = topPlayer.name || (topColor === 'w' ? 'Putih' : 'Hitam');
  els.playerTopRating.textContent = topPlayer.rating ? `(${topPlayer.rating})` : '';

  const applyResultTag = (el, color) => {
    const res = state.meta.result;
    if (!res || res === '*') {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden', 'winner', 'draw');
    if (res === '1/2-1/2') {
      el.textContent = '½';
      el.classList.add('draw');
    } else if ((res === '1-0' && color === 'w') || (res === '0-1' && color === 'b')) {
      el.textContent = '1';
      el.classList.add('winner');
    } else {
      el.textContent = '0';
    }
  };

  applyResultTag(els.playerBottomResult, bottomColor);
  applyResultTag(els.playerTopResult, topColor);

  const applyAcc = (el, color) => {
    if (!state.reviewData) {
      el.classList.add('hidden');
      return;
    }
    const acc =
      color === 'w'
        ? state.reviewData.summary.whiteAccuracy
        : state.reviewData.summary.blackAccuracy;
    el.textContent = `${acc.toFixed(1)}%`;
    el.classList.remove('hidden');
  };

  applyAcc(els.playerBottomAccuracy, bottomColor);
  applyAcc(els.playerTopAccuracy, topColor);

  renderClocks(getCurrentChess().turn());
}

function updateNavButtons() {
  const inExplore = Boolean(state.exploreChess);
  els.exploreBanner.classList.toggle('hidden', !inExplore);

  els.btnFirst.disabled = !inExplore && state.currentPly <= 0;
  els.btnPrev.disabled = !inExplore && state.currentPly <= 0;
  els.btnNext.disabled = inExplore || state.currentPly >= state.moves.length;
  els.btnLast.disabled = inExplore || state.currentPly >= state.moves.length;

  els.btnFullReview.disabled = state.reviewing || !engine.isReady || state.moves.length === 0;
}

function updateBoardClassificationBadge() {
  if (!state.exploreChess && state.reviewData && state.currentPly > 0) {
    const reviewItem = state.reviewData.moveReviews[state.currentPly - 1];
    if (reviewItem?.to && reviewItem?.classification) {
      board.setMoveBadge(reviewItem.to, reviewItem.classification);
      return;
    }
  }
  board.setMoveBadge(null, null);
}

function renderCurrentPosition() {
  const chess = getCurrentChess();
  let lastMove;

  if (state.exploreChess) {
    lastMove = state.exploreLastMove || undefined;
  } else if (state.currentPly > 0) {
    const mv = state.moves[state.currentPly - 1];
    lastMove = [mv.from, mv.to];
  }

  board.setPosition(chess, lastMove);
  board.clearArrows();
  updateBoardClassificationBadge();

  if (!state.exploreChess) {
    moveListView.setActivePly(state.currentPly);
  }

  renderClocks(chess.turn());
  updateNavButtons();

  if (!state.exploreChess && state.reviewData?.evals?.[state.currentPly]) {
    evalBar.update(state.reviewData.evals[state.currentPly].score);
  }

  triggerLiveAnalysis();
}

function renderPvLines(fen, depth, lines) {
  els.engineDepthBadge.textContent = `D${depth}`;
  els.pvLines.classList.remove('is-stale');

  if (!lines || lines.length === 0) {
    els.pvLines.innerHTML = '<div class="pv-empty">Akhir permainan (tidak ada langkah legal).</div>';
    board.setBestMoveArrow(null);
    return;
  }

  const topLine = lines[0];
  evalBar.update(topLine.score);
  board.setBestMoveArrow(topLine.pv?.[0] || null);

  const fragment = document.createDocumentFragment();
  for (let idx = 0; idx < 3; idx++) {
    const line = lines[idx];
    if (!line) {
      // Baris placeholder agar tinggi panel MultiPV selalu 3 baris persis (anti-jitter)
      const placeholder = document.createElement('div');
      placeholder.className = 'pv-row pv-placeholder';
      placeholder.innerHTML = '<span class="pv-score placeholder-score">—</span><span class="pv-moves"></span>';
      fragment.appendChild(placeholder);
      continue;
    }

    const row = document.createElement('button');
    row.type = 'button';
    row.className = `pv-row ${idx === 0 ? 'pv-best' : ''}`;
    row.title = 'Klik untuk menjalankan langkah rekomendasi ini di papan';

    const scoreText = formatScore(line.score);
    const isPos =
      line.score.type === 'mate' ? line.score.value > 0 : line.score.value >= 0;

    const scoreEl = document.createElement('span');
    scoreEl.className = `pv-score ${isPos ? 'pos' : 'neg'}`;
    scoreEl.textContent = scoreText;

    const { text: sanLine } = uciLineToSan(fen, line.pv, 7);
    const movesEl = document.createElement('span');
    movesEl.className = 'pv-moves';
    movesEl.textContent = sanLine || line.pv.slice(0, 6).join(' ');

    row.appendChild(scoreEl);
    row.appendChild(movesEl);

    const firstUci = line.pv?.[0] || null;
    row.addEventListener('mouseenter', () => {
      if (idx > 0 && firstUci) board.setPreviewArrow(firstUci);
    });
    row.addEventListener('mouseleave', () => {
      board.setPreviewArrow(null);
    });
    row.addEventListener('click', () => {
      if (!firstUci || firstUci.length < 4) return;
      const from = firstUci.slice(0, 2);
      const to = firstUci.slice(2, 4);
      const promo = firstUci.length > 4 ? firstUci[4] : undefined;
      handleBoardUserMove(from, to, promo);
    });

    fragment.appendChild(row);
  }

  els.pvLines.innerHTML = '';
  els.pvLines.appendChild(fragment);
}

// ==========================================
// Live Engine Analysis
// ==========================================
function triggerLiveAnalysis() {
  if (state.reviewing) return;

  if (!state.liveEnabled) {
    engine.stop();
    board.clearArrows();
    els.engineDepthBadge.textContent = 'Jeda';
    els.pvLines.classList.remove('is-stale');
    els.pvLines.innerHTML = '<div class="pv-empty">Analisis live dimatikan.</div>';
    return;
  }

  if (!engine.isReady) {
    els.pvLines.innerHTML = '<div class="pv-empty">Menunggu Stockfish WASM siap...</div>';
    return;
  }

  const chess = getCurrentChess();
  const fen = chess.fen();

  if (chess.isGameOver()) {
    engine.stop();
    board.clearArrows();
    els.engineDepthBadge.textContent = 'Selesai';
    els.pvLines.classList.remove('is-stale');

    let statusMsg = 'Permainan berakhir (Remis).';
    if (chess.isCheckmate()) {
      const winner = chess.turn() === 'w' ? 'Hitam' : 'Putih';
      statusMsg = `Skakmat! ${winner} menang.`;
      evalBar.update({ type: 'mate', value: chess.turn() === 'w' ? -1 : 1 });
    } else {
      evalBar.update({ type: 'cp', value: 0 });
    }
    els.pvLines.innerHTML = `<div class="pv-empty">${statusMsg}</div>`;
    return;
  }

  // Pertahankan 3 baris lama dengan opacity redup (is-stale) agar tinggi container 0% bergetar
  els.engineDepthBadge.textContent = '...';
  els.pvLines.classList.add('is-stale');

  engine.analyzeLive(fen, {
    depth: 20,
    multiPv: 3,
    onUpdate: ({ depth, lines }) => {
      if (getCurrentFen() !== fen || state.reviewing) return;
      renderPvLines(fen, depth, lines);
    },
  });
}

// ==========================================
// Board & Navigation Actions
// ==========================================
function goToPly(ply, { playSound = false } = {}) {
  const clamped = Math.max(0, Math.min(state.moves.length, ply));
  const changed = clamped !== state.currentPly || Boolean(state.exploreChess);

  state.exploreChess = null;
  state.exploreLastMove = null;
  state.currentPly = clamped;
  renderCurrentPosition();

  if (playSound && changed && clamped > 0) {
    const mv = state.moves[clamped - 1];
    const isGameOver = getCurrentChess().isGameOver();
    const classificationKey = state.reviewData?.moveReviews?.[clamped - 1]?.classification?.key || null;
    sound.playForMove(mv, { isGameOver, classificationKey });
  } else if (playSound && changed && clamped === 0) {
    sound.playMove();
  }
}

function handleBoardUserMove(from, to, promotion) {
  if (!state.exploreChess && state.currentPly === state.moves.length) {
    const chess = new Chess(state.fens[state.currentPly]);
    const mv = chess.move({ from, to, promotion: promotion || undefined });
    if (!mv) {
      board.setPosition(chess);
      return;
    }

    if (state.source !== 'Board' && state.source !== 'FEN') {
      state.exploreChess = chess;
      state.exploreLastMove = [mv.from, mv.to];
      renderCurrentPosition();
      sound.playForMove(mv, { isGameOver: chess.isGameOver() });
      return;
    }

    state.moves.push(mv);
    state.fens.push(chess.fen());
    state.currentPly = state.moves.length;
    state.reviewData = null;
    moveListView.renderReviewSummary(null, 0);
    moveListView.renderMoves(state.moves, state.currentPly, null);
    renderPlayerBars();
    renderCurrentPosition();
    sound.playForMove(mv, { isGameOver: chess.isGameOver() });
    return;
  }

  if (!state.exploreChess && state.currentPly < state.moves.length) {
    const nextMain = state.moves[state.currentPly];
    if (
      nextMain.from === from &&
      nextMain.to === to &&
      (nextMain.promotion || undefined) === (promotion || undefined)
    ) {
      goToPly(state.currentPly + 1, { playSound: true });
      return;
    }
  }

  const baseChess = new Chess(getCurrentFen());
  const mv = baseChess.move({ from, to, promotion: promotion || undefined });
  if (!mv) {
    board.setPosition(getCurrentChess());
    return;
  }

  state.exploreChess = baseChess;
  state.exploreLastMove = [mv.from, mv.to];
  renderCurrentPosition();
  sound.playForMove(mv, { isGameOver: baseChess.isGameOver() });
}

function loadParsedGame(gameData, { orientation } = {}) {
  // Batalkan analisis sebelumnya secara aman jika sedang berjalan
  cancelFullReview({ silent: true });

  state.source = gameData.source;
  state.startFen = gameData.startFen;
  state.moves = gameData.moves || [];
  state.clocks = gameData.clocks || null;
  state.meta = gameData.meta;
  state.exploreChess = null;
  state.exploreLastMove = null;
  state.reviewData = null;
  state.currentPly = 0;
  state.pendingAutoReview = false;

  if (orientation === 'white' || orientation === 'black') {
    state.orientation = orientation;
    board.setOrientation(orientation);
    evalBar.setOrientation(orientation);
  }

  rebuildFens();

  moveListView.renderReviewSummary(null, 0);
  moveListView.renderGameMetadata(state.source, state.meta, state.moves.length);
  moveListView.renderMoves(state.moves, state.currentPly, null);
  switchTab('notation');
  renderPlayerBars();
  renderCurrentPosition();

  const totalText =
    state.moves.length > 0 ? `${state.moves.length} ply dimuat` : 'Posisi FEN dimuat';
  showToast(`Berhasil memuat game dari ${gameData.source} (${totalText}).`, 'success');

  // Auto-Analisis saat game selesai dimuat (default aktif di Depth 12)
  if (state.autoReview && state.moves.length > 0) {
    if (engine.isReady) {
      setTimeout(() => {
        if (state.autoReview && !state.reviewing && state.moves.length > 0) {
          startFullReview({ isAuto: true });
        }
      }, 60);
    } else {
      state.pendingAutoReview = true;
    }
  }
}

function resetBoard() {
  cancelFullReview({ silent: true });
  state.source = 'Board';
  state.startFen = STANDARD_START_FEN;
  state.moves = [];
  state.fens = [STANDARD_START_FEN];
  state.clocks = null;
  state.currentPly = 0;
  state.exploreChess = null;
  state.exploreLastMove = null;
  state.reviewData = null;
  state.pendingAutoReview = false;
  state.meta = {
    white: { name: 'Putih', rating: '', avatarUrl: '', flairUrl: '', flairDescription: '' },
    black: { name: 'Hitam', rating: '', avatarUrl: '', flairUrl: '', flairDescription: '' },
    result: '*',
    resultMessage: '',
    event: '',
    date: '',
    timeControl: '',
    eco: '',
    opening: '',
  };

  moveListView.renderReviewSummary(null, 0);
  moveListView.renderGameMetadata('Board', state.meta, 0);
  moveListView.renderMoves([], 0, null);
  renderPlayerBars();
  evalBar.update({ type: 'cp', value: 0 });
  renderCurrentPosition();
}

// ==========================================
// Full Game Review Flow (Safe Cancel with Run ID)
// ==========================================
async function startFullReview({ isAuto = false } = {}) {
  if (!engine.isReady) return;
  if (state.moves.length === 0) {
    if (!isAuto) showToast('Belum ada langkah untuk dianalisis.', 'error');
    return;
  }

  // Jika ada review lama yang masih berjalan, batalkan dulu
  if (state.reviewing) {
    cancelFullReview({ silent: true });
  }

  const myRunId = ++state.reviewRunId;
  const depth = parseInt(els.reviewDepthSelect.value, 10) || 12;

  state.reviewing = true;
  state.pendingAutoReview = false;
  state.exploreChess = null;
  state.exploreLastMove = null;

  els.btnFullReview.classList.add('hidden');
  els.btnCancelReview.classList.remove('hidden');
  els.reviewDepthSelect.disabled = true;
  els.reviewProgressWrap.classList.remove('hidden');
  els.reviewProgressBar.style.width = '0%';
  els.reviewProgressPct.textContent = '0%';
  els.reviewProgressLabel.textContent = isAuto
    ? `Auto-Analisis (D${depth})...`
    : `Menyiapkan Depth ${depth}...`;

  const snapshotStartFen = state.startFen;
  const snapshotMoves = [...state.moves];

  try {
    const result = await runFullGameReview({
      engine,
      startFen: snapshotStartFen,
      moves: snapshotMoves,
      depth,
      isCancelled: () => myRunId !== state.reviewRunId,
      onProgress: ({ current, total, percent }) => {
        if (myRunId !== state.reviewRunId) return;
        els.reviewProgressBar.style.width = `${percent}%`;
        els.reviewProgressPct.textContent = `${percent}%`;
        els.reviewProgressLabel.textContent = `Menganalisis ${current} / ${total} (D${depth})...`;
      },
    });

    // Jika run ini sudah digantikan oleh game baru atau dibatalkan, abaikan hasilnya
    if (myRunId !== state.reviewRunId) return;

    if (!result.cancelled) {
      state.reviewData = result;
      moveListView.renderReviewSummary(result, state.currentPly);
      moveListView.renderMoves(state.moves, state.currentPly, result);
      renderPlayerBars();
      updateBoardClassificationBadge();

      const brCount =
        (result.summary.counts.w.brilliant || 0) + (result.summary.counts.b.brilliant || 0);
      const brSuffix = brCount > 0 ? ` · ${brCount} Brilliant (!!)` : '';
      showToast(
        `Analisis selesai! Putih ${result.summary.whiteAccuracy}% · Hitam ${result.summary.blackAccuracy}%${brSuffix}`,
        'success'
      );
    }
  } catch (err) {
    if (myRunId !== state.reviewRunId) return;
    console.error('[Penelaah] Full review error:', err);
    showToast(`Gagal menjalankan analisis: ${err.message}`, 'error');
  } finally {
    if (myRunId === state.reviewRunId) {
      state.reviewing = false;
      els.btnFullReview.classList.remove('hidden');
      els.btnCancelReview.classList.add('hidden');
      els.reviewDepthSelect.disabled = false;
      els.reviewProgressWrap.classList.add('hidden');
      updateNavButtons();
      renderCurrentPosition();
    }
  }
}

function cancelFullReview({ silent = false } = {}) {
  const wasRunning = state.reviewing;
  state.reviewRunId++;
  state.reviewing = false;
  state.pendingAutoReview = false;

  if (wasRunning) {
    engine.stop();
    els.btnFullReview.classList.remove('hidden');
    els.btnCancelReview.classList.add('hidden');
    els.reviewDepthSelect.disabled = false;
    els.reviewProgressWrap.classList.add('hidden');
    updateNavButtons();
    if (!silent) {
      showToast('Analisis penuh dibatalkan.', 'info');
      triggerLiveAnalysis();
    }
  }
}

// ==========================================
// Import Handlers & Modals
// ==========================================
function updateInputTypeBadge() {
  const val = els.importInput.value;
  els.btnClearInput.classList.toggle('hidden', !val.length);

  const detected = detectInputType(val);
  const labels = {
    empty: ['Auto', ''],
    chesscom: ['Chess.com', 'type-chesscom'],
    lichess: ['Lichess', 'type-lichess'],
    fen: ['FEN', 'type-fen'],
    pgn: ['PGN', 'type-pgn'],
  };

  const [text, cls] = labels[detected.type] || labels.empty;
  els.inputTypePill.textContent = text;
  els.inputTypePill.className = `input-type-pill ${cls}`;
}

async function handleImportSubmit(rawText) {
  const originalLabel = els.btnImport.innerHTML;
  els.btnImport.disabled = true;
  els.btnImport.textContent = 'Memuat...';

  try {
    const gameData = await importGameFromInput(rawText);
    loadParsedGame(gameData);
  } catch (err) {
    console.error('[Penelaah] Import error:', err);
    showToast(err.message || 'Gagal memuat game.', 'error');
  } finally {
    els.btnImport.disabled = false;
    els.btnImport.innerHTML = originalLabel;
  }
}

function openPgnModal() {
  els.pgnModal.classList.remove('hidden');
  els.modalTextarea.focus();
}

function closePgnModal() {
  els.pgnModal.classList.add('hidden');
}

function openInfoModal() {
  els.infoModal.classList.remove('hidden');
}

function closeInfoModal() {
  els.infoModal.classList.add('hidden');
}

function openWelcomeModal() {
  if (els.chkWelcomeLite) {
    els.chkWelcomeLite.checked = !state.autoReview;
  }
  els.welcomeModal.classList.remove('hidden');
}

function closeWelcomeModal() {
  if (els.chkWelcomeLite?.checked) {
    state.autoReview = false;
    els.toggleAutoReview.checked = false;
    saveAutoReviewPref(false);
  }
  els.welcomeModal.classList.add('hidden');
  markWelcomeSeen();
}

// Quick Import via Username Chess.com + History Chips
function renderUsernameHistory() {
  const history = getChessComUsernameHistory();
  if (history.length === 0) {
    els.usernameHistoryWrap.classList.add('hidden');
    els.usernameHistoryChips.innerHTML = '';
    return;
  }

  els.usernameHistoryWrap.classList.remove('hidden');
  els.usernameHistoryChips.innerHTML = '';

  const fragment = document.createDocumentFragment();
  history.forEach((uname) => {
    const chip = document.createElement('div');
    chip.className = 'history-chip';

    const nameBtn = document.createElement('button');
    nameBtn.type = 'button';
    nameBtn.className = 'history-chip-name';
    nameBtn.textContent = uname;
    nameBtn.title = `Cari game terbaru ${uname}`;
    nameBtn.addEventListener('click', () => {
      els.usernameInput.value = uname;
      runUsernameSearch(uname);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'history-chip-del';
    delBtn.textContent = '×';
    delBtn.title = `Hapus ${uname} dari riwayat`;
    delBtn.setAttribute('aria-label', `Hapus ${uname}`);
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeChessComUsernameFromHistory(uname);
      renderUsernameHistory();
    });

    chip.appendChild(nameBtn);
    chip.appendChild(delBtn);
    fragment.appendChild(chip);
  });

  els.usernameHistoryChips.appendChild(fragment);
}

function openUsernameModal() {
  els.usernameModal.classList.remove('hidden');
  renderUsernameHistory();
  const saved = getSavedChessComUsername();
  if (saved && !els.usernameInput.value.trim()) {
    els.usernameInput.value = saved;
  }
  els.usernameInput.focus();
  els.usernameInput.select();
}

function closeUsernameModal() {
  els.usernameModal.classList.add('hidden');
}

function renderUsernameGames(username, games) {
  els.usernameGamesList.innerHTML = '';
  const fragment = document.createDocumentFragment();

  games.forEach((g) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'user-game-item';

    const colorDot = g.userColor === 'white' ? 'dot-white' : 'dot-black';
    const outcomeCls = `outcome-${g.outcome}`;

    item.innerHTML = `
      <div class="ug-main">
        <span class="player-color-dot ${colorDot}" title="Kamu main sebagai ${g.userColor === 'white' ? 'Putih' : 'Hitam'}"></span>
        <span class="ug-opp">vs <strong>${g.opponentName}</strong>${g.opponentRating ? ` <span class="mono ug-elo">(${g.opponentRating})</span>` : ''}</span>
      </div>
      <div class="ug-meta">
        <span class="ug-time">${g.timeLabel}</span>
        <span class="ug-date">${g.dateLabel}</span>
        <span class="ug-outcome ${outcomeCls}">${g.outcomeLabel}</span>
      </div>
    `;

    item.addEventListener('click', () => {
      handleSelectUsernameGame(g, item);
    });

    fragment.appendChild(item);
  });

  els.usernameGamesList.appendChild(fragment);
  els.usernameStatus.textContent = `Menampilkan ${games.length} game terakhir milik ${username}. Klik salah satu untuk langsung dianalisis.`;
}

/**
 * Muat game pilihan dari modal Cari Username melalui alur link Chess.com (Cloudflare Worker ?id=...)
 * agar PFP (avatarUrl), Flair, dan moveTimestamps ikut terbaca lengkap.
 * Jika fetch lewat Worker gagal (misal game daily), otomatis fallback ke PGN dari Public API.
 */
async function handleSelectUsernameGame(gameItem, clickedEl) {
  const allItems = els.usernameGamesList.querySelectorAll('.user-game-item');
  allItems.forEach((el) => {
    el.disabled = true;
  });
  clickedEl.classList.add('is-loading');

  const prevStatus = els.usernameStatus.textContent;
  const detected = gameItem.url ? detectInputType(gameItem.url) : { type: 'empty' };
  const canUseWorker = detected.type === 'chesscom';

  try {
    let parsedGame = null;

    if (canUseWorker) {
      els.usernameStatus.textContent = `Memuat game #${detected.id} (PFP, Flair & Clock)...`;
      try {
        parsedGame = await importGameFromInput(gameItem.url);
      } catch (workerErr) {
        console.warn(
          '[Penelaah] Fetch via Worker gagal (kemungkinan game daily/non-live), fallback ke PGN Public API:',
          workerErr
        );
      }
    }

    // Fallback ke PGN dari Chess.com Public API bila Worker gagal atau URL tidak tersedia
    if (!parsedGame) {
      if (!gameItem.pgn) {
        throw new Error('Data PGN cadangan tidak tersedia untuk game ini.');
      }
      parsedGame = parsePgnText(gameItem.pgn, 'Chess.com', detected.id || '');
    }

    if (gameItem.url) {
      els.importInput.value = gameItem.url;
      updateInputTypeBadge();
    }

    closeUsernameModal();
    loadParsedGame(parsedGame, { orientation: gameItem.userColor });
  } catch (err) {
    console.error('[Penelaah] Gagal memuat game dari riwayat username:', err);
    els.usernameStatus.textContent = prevStatus;
    showToast(`Gagal memuat game: ${err.message}`, 'error');
  } finally {
    allItems.forEach((el) => {
      el.disabled = false;
    });
    clickedEl.classList.remove('is-loading');
  }
}

async function runUsernameSearch(rawUsername) {
  const username = (rawUsername || '').trim();
  if (!username) {
    showToast('Masukkan username Chess.com terlebih dahulu.', 'error');
    return;
  }

  els.btnSearchUsername.disabled = true;
  els.btnSearchUsername.textContent = 'Mencari...';
  els.usernameStatus.textContent = `Mengambil daftar pertandingan terbaru ${username} dari Chess.com...`;
  els.usernameGamesList.innerHTML = '';

  try {
    const { username: cleanUser, games } = await fetchRecentChessComGames(username, 15);
    renderUsernameHistory();
    renderUsernameGames(cleanUser, games);
  } catch (err) {
    console.error('[Penelaah] Username fetch error:', err);
    els.usernameStatus.textContent = err.message || 'Gagal mengambil data dari Chess.com.';
    showToast(err.message || 'Gagal mengambil game username.', 'error');
  } finally {
    els.btnSearchUsername.disabled = false;
    els.btnSearchUsername.textContent = 'Cari';
  }
}

// ==========================================
// Event Bindings
// ==========================================
function bindEvents() {
  els.importInput.addEventListener('input', updateInputTypeBadge);
  els.btnClearInput.addEventListener('click', () => {
    els.importInput.value = '';
    updateInputTypeBadge();
    els.importInput.focus();
  });

  els.importForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleImportSubmit(els.importInput.value);
  });

  // Tabs (Notasi vs Ringkasan)
  els.tabBtnNotation.addEventListener('click', () => switchTab('notation'));
  els.tabBtnSummary.addEventListener('click', () => switchTab('summary'));

  // Modal PGN/FEN
  els.btnOpenModal.addEventListener('click', openPgnModal);
  els.btnCloseModal.addEventListener('click', closePgnModal);
  els.btnCancelModal.addEventListener('click', closePgnModal);
  els.pgnModal.addEventListener('click', (e) => {
    if (e.target === els.pgnModal) closePgnModal();
  });
  els.btnSampleOpera.addEventListener('click', () => {
    els.modalTextarea.value = SAMPLE_OPERA_PGN;
  });
  els.btnSampleFen.addEventListener('click', () => {
    els.modalTextarea.value = SAMPLE_TACTIC_FEN;
  });
  els.btnSubmitModal.addEventListener('click', async () => {
    const val = els.modalTextarea.value.trim();
    if (!val) {
      showToast('Tempel PGN atau FEN terlebih dahulu.', 'error');
      return;
    }
    closePgnModal();
    await handleImportSubmit(val);
  });

  // Modal Username Chess.com
  els.btnOpenUsername.addEventListener('click', openUsernameModal);
  els.btnCloseUsername.addEventListener('click', closeUsernameModal);
  els.usernameModal.addEventListener('click', (e) => {
    if (e.target === els.usernameModal) closeUsernameModal();
  });
  els.usernameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runUsernameSearch(els.usernameInput.value);
  });

  // Modal Info (?) & Welcome Disclaimer
  els.btnOpenInfo.addEventListener('click', openInfoModal);
  els.btnCloseInfo.addEventListener('click', closeInfoModal);
  els.btnOkInfo.addEventListener('click', closeInfoModal);
  els.infoModal.addEventListener('click', (e) => {
    if (e.target === els.infoModal) closeInfoModal();
  });
  els.btnReopenWelcome.addEventListener('click', () => {
    closeInfoModal();
    openWelcomeModal();
  });

  els.btnAcceptWelcome.addEventListener('click', closeWelcomeModal);
  els.welcomeModal.addEventListener('click', (e) => {
    if (e.target === els.welcomeModal) closeWelcomeModal();
  });

  // Board Controls
  els.btnFirst.addEventListener('click', () => goToPly(0, { playSound: true }));
  els.btnPrev.addEventListener('click', () => {
    if (state.exploreChess) goToPly(state.currentPly, { playSound: true });
    else goToPly(state.currentPly - 1, { playSound: true });
  });
  els.btnNext.addEventListener('click', () => goToPly(state.currentPly + 1, { playSound: true }));
  els.btnLast.addEventListener('click', () => goToPly(state.moves.length, { playSound: true }));

  els.btnSound.addEventListener('click', () => {
    const muted = sound.toggleMute();
    updateSoundButton();
    if (!muted) sound.playMove();
  });

  els.btnFlip.addEventListener('click', () => {
    state.orientation = board.flip();
    evalBar.setOrientation(state.orientation);
    renderPlayerBars();
  });

  els.btnExitExplore.addEventListener('click', () => goToPly(state.currentPly));
  els.btnResetBoard.addEventListener('click', resetBoard);

  els.btnCopyFen.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getCurrentFen());
      showToast('FEN posisi saat ini disalin.', 'success');
    } catch {
      showToast('Gagal menyalin FEN.', 'error');
    }
  });

  els.btnCopyPgn.addEventListener('click', async () => {
    const chess = new Chess(state.startFen);
    for (const mv of state.moves) {
      chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    }
    const pgn = chess.pgn();
    if (!pgn) {
      showToast('Belum ada notasi PGN untuk disalin.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(pgn);
      showToast('Notasi PGN disalin.', 'success');
    } catch {
      showToast('Gagal menyalin PGN.', 'error');
    }
  });

  // Live Engine Toggle & Auto-Review Toggle
  els.toggleLiveEngine.addEventListener('change', () => {
    state.liveEnabled = els.toggleLiveEngine.checked;
    triggerLiveAnalysis();
  });

  els.toggleAutoReview.checked = state.autoReview;
  els.toggleAutoReview.addEventListener('change', () => {
    state.autoReview = els.toggleAutoReview.checked;
    saveAutoReviewPref(state.autoReview);
  });

  els.btnFullReview.addEventListener('click', () => startFullReview({ isAuto: false }));
  els.btnCancelReview.addEventListener('click', () => cancelFullReview({ silent: false }));

  // Keyboard Navigation
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.welcomeModal.classList.contains('hidden')) {
        closeWelcomeModal();
        return;
      }
      if (!els.pgnModal.classList.contains('hidden')) {
        closePgnModal();
        return;
      }
      if (!els.usernameModal.classList.contains('hidden')) {
        closeUsernameModal();
        return;
      }
      if (!els.infoModal.classList.contains('hidden')) {
        closeInfoModal();
        return;
      }
    }

    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        if (state.exploreChess) goToPly(state.currentPly, { playSound: true });
        else goToPly(state.currentPly - 1, { playSound: true });
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (!state.exploreChess) goToPly(state.currentPly + 1, { playSound: true });
        break;
      case 'ArrowUp':
      case 'Home':
        e.preventDefault();
        goToPly(0, { playSound: true });
        break;
      case 'ArrowDown':
      case 'End':
        e.preventDefault();
        goToPly(state.moves.length, { playSound: true });
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        state.orientation = board.flip();
        evalBar.setOrientation(state.orientation);
        renderPlayerBars();
        break;
    }
  });

  window.addEventListener('resize', () => board.redraw());
}

// ==========================================
// Bootstrap
// ==========================================
async function boot() {
  bindEvents();
  updateSoundButton();
  updateInputTypeBadge();
  moveListView.renderGameMetadata('Board', state.meta, 0);
  renderPlayerBars();
  renderCurrentPosition();

  // Tampilkan pop-up Welcome & Performance Disclaimer hanya pada kunjungan pertama
  if (!hasSeenWelcome()) {
    openWelcomeModal();
  }

  try {
    const info = await engine.init();
    els.engineStatusPill.className = 'status-pill status-ready';
    els.engineStatusText.textContent = info.label;
    els.engineStatusPill.title = info.multiThreaded
      ? `SharedArrayBuffer aktif · Multi-threaded (${info.threads} thread)`
      : 'Single-threaded fallback (SharedArrayBuffer belum aktif di sesi ini)';
    updateNavButtons();

    if (state.pendingAutoReview && state.autoReview && state.moves.length > 0) {
      startFullReview({ isAuto: true });
    } else {
      triggerLiveAnalysis();
    }
  } catch (err) {
    console.error('[Penelaah] Engine boot failed:', err);
    els.engineStatusPill.className = 'status-pill status-error';
    els.engineStatusText.textContent = 'Engine Error';
    els.pvLines.classList.remove('is-stale');
    els.pvLines.innerHTML = `<div class="pv-empty">Gagal memuat Stockfish WASM: ${err.message}</div>`;
    showToast('Gagal memuat Stockfish WASM. Coba muat ulang halaman.', 'error');
  }
}

boot();
