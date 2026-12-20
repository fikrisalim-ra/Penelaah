import { Chess } from 'chess.js';
import './style.css';
import {
  STANDARD_START_FEN,
  detectInputType,
  importGameFromInput,
} from './importers/gameImporter.js';
import { StockfishEngine } from './engine/stockfishEngine.js';
import {
  formatScore,
  runFullGameReview,
  uciLineToSan,
} from './engine/reviewAnalyzer.js';
import { BoardController } from './ui/boardController.js';
import { EvalBarController } from './ui/evalBar.js';
import { MoveListView } from './ui/moveListView.js';

// Contoh cepat untuk modal PGN / FEN agar pengguna bisa langsung menguji fitur
const SAMPLE_OPERA_PGN = `[Event "A Night at the Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[WhiteElo "2600"]
[BlackElo "1950"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6
7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7
12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

const SAMPLE_TACTIC_FEN =
  'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 6';

// ==========================================
// Application State
// ==========================================
const state = {
  source: 'Board',
  startFen: STANDARD_START_FEN,
  moves: [], // Array verbose moves dari chess.js (game utama)
  fens: [STANDARD_START_FEN], // fens[0] = posisi awal, fens[i] = setelah langkah ke-i
  currentPly: 0,
  meta: {
    white: { name: 'Putih', rating: '' },
    black: { name: 'Hitam', rating: '' },
    result: '*',
    resultMessage: '',
    event: '',
    date: '',
    timeControl: '',
    opening: '',
  },
  // Mode eksplorasi (ketika user menggerakkan bidak keluar dari game utama)
  exploreChess: null,
  exploreLastMove: null,

  // Engine & Review
  liveEnabled: true,
  reviewing: false,
  reviewCancelled: false,
  reviewData: null,
  orientation: 'white',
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

  engineStatusPill: document.getElementById('engine-status-pill'),
  engineStatusText: document.getElementById('engine-status-text'),
  engineDepthBadge: document.getElementById('engine-depth-badge'),
  toggleLiveEngine: document.getElementById('toggle-live-engine'),
  pvLines: document.getElementById('pv-lines'),

  btnFirst: document.getElementById('btn-first'),
  btnPrev: document.getElementById('btn-prev'),
  btnNext: document.getElementById('btn-next'),
  btnLast: document.getElementById('btn-last'),
  btnFlip: document.getElementById('btn-flip'),
  btnCopyFen: document.getElementById('btn-copy-fen'),
  btnCopyPgn: document.getElementById('btn-copy-pgn'),
  btnResetBoard: document.getElementById('btn-reset-board'),

  exploreBanner: document.getElementById('explore-banner'),
  btnExitExplore: document.getElementById('btn-exit-explore'),

  gameMetaBar: document.getElementById('game-meta-bar'),
  metaSource: document.getElementById('meta-source'),
  metaEvent: document.getElementById('meta-event'),
  metaResult: document.getElementById('meta-result'),
  metaSub: document.getElementById('meta-sub'),

  playerTopDot: document.getElementById('player-top-dot'),
  playerTopName: document.getElementById('player-top-name'),
  playerTopRating: document.getElementById('player-top-rating'),
  playerTopAccuracy: document.getElementById('player-top-accuracy'),
  playerTopResult: document.getElementById('player-top-result'),

  playerBottomDot: document.getElementById('player-bottom-dot'),
  playerBottomName: document.getElementById('player-bottom-name'),
  playerBottomRating: document.getElementById('player-bottom-rating'),
  playerBottomAccuracy: document.getElementById('player-bottom-accuracy'),
  playerBottomResult: document.getElementById('player-bottom-result'),

  reviewDepthSelect: document.getElementById('review-depth-select'),
  btnFullReview: document.getElementById('btn-full-review'),
  btnCancelReview: document.getElementById('btn-cancel-review'),
  reviewProgressWrap: document.getElementById('review-progress-wrap'),
  reviewProgressLabel: document.getElementById('review-progress-label'),
  reviewProgressPct: document.getElementById('review-progress-pct'),
  reviewProgressBar: document.getElementById('review-progress-bar'),

  pgnModal: document.getElementById('pgn-modal'),
  modalTextarea: document.getElementById('modal-textarea'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnCancelModal: document.getElementById('btn-cancel-modal'),
  btnSubmitModal: document.getElementById('btn-submit-modal'),
  btnSampleOpera: document.getElementById('btn-sample-opera'),
  btnSampleFen: document.getElementById('btn-sample-fen'),

  toastContainer: document.getElementById('toast-container'),
};

// ==========================================
// Controllers
// ==========================================
const engine = new StockfishEngine();
const evalBar = new EvalBarController();
const moveListView = new MoveListView({
  onSelectPly: (ply) => goToPly(ply),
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
  }, 3400);
}

function getCurrentChess() {
  if (state.exploreChess) {
    return state.exploreChess;
  }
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

// ==========================================
// UI Rendering
// ==========================================
function renderPlayerBars() {
  const isWhiteBottom = state.orientation === 'white';
  const bottomPlayer = isWhiteBottom ? state.meta.white : state.meta.black;
  const topPlayer = isWhiteBottom ? state.meta.black : state.meta.white;

  const bottomColor = isWhiteBottom ? 'w' : 'b';
  const topColor = isWhiteBottom ? 'b' : 'w';

  els.playerBottomDot.className = `player-color-dot ${bottomColor === 'w' ? 'dot-white' : 'dot-black'}`;
  els.playerTopDot.className = `player-color-dot ${topColor === 'w' ? 'dot-white' : 'dot-black'}`;

  els.playerBottomName.textContent = bottomPlayer.name || (bottomColor === 'w' ? 'Putih' : 'Hitam');
  els.playerBottomRating.textContent = bottomPlayer.rating ? `(${bottomPlayer.rating})` : '';

  els.playerTopName.textContent = topPlayer.name || (topColor === 'w' ? 'Putih' : 'Hitam');
  els.playerTopRating.textContent = topPlayer.rating ? `(${topPlayer.rating})` : '';

  // Result tag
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
      el.textContent = '1 · Menang';
      el.classList.add('winner');
    } else {
      el.textContent = '0';
    }
  };

  applyResultTag(els.playerBottomResult, bottomColor);
  applyResultTag(els.playerTopResult, topColor);

  // Accuracy pill di player bar jika Full Review tersedia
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
}

function renderGameMeta() {
  const hasMeta =
    state.source !== 'Board' &&
    (state.meta.event || state.meta.opening || state.meta.result !== '*');

  if (!hasMeta) {
    els.gameMetaBar.classList.add('hidden');
    return;
  }

  els.gameMetaBar.classList.remove('hidden');
  els.metaSource.textContent = state.source;
  els.metaEvent.textContent = state.meta.event || 'Pertandingan';
  els.metaResult.textContent = state.meta.result || '*';

  const subParts = [
    state.meta.opening,
    state.meta.timeControl ? `⏱ ${state.meta.timeControl}` : '',
    state.meta.date,
    state.meta.resultMessage,
  ].filter(Boolean);
  els.metaSub.textContent = subParts.join(' · ');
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

  if (!state.exploreChess) {
    moveListView.setActivePly(state.currentPly);
  }

  updateNavButtons();

  // Jika ada data review dan tidak sedang eksplorasi, langsung tampilkan eval awal biar responsif
  if (!state.exploreChess && state.reviewData?.evals?.[state.currentPly]) {
    evalBar.update(state.reviewData.evals[state.currentPly].score);
  }

  triggerLiveAnalysis();
}

function renderPvLines(fen, depth, lines) {
  els.engineDepthBadge.textContent = `Depth ${depth}`;

  if (!lines || lines.length === 0) {
    els.pvLines.innerHTML = '<div class="pv-empty">Tidak ada langkah legal (akhir permainan).</div>';
    board.setBestMoveArrow(null);
    return;
  }

  // Update eval bar & panah langkah terbaik (#1)
  const topLine = lines[0];
  evalBar.update(topLine.score);
  board.setBestMoveArrow(topLine.pv?.[0] || null);

  const fragment = document.createDocumentFragment();
  lines.slice(0, 3).forEach((line, idx) => {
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

    const { text: sanLine } = uciLineToSan(fen, line.pv, 8);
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
  });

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
    els.pvLines.innerHTML = '<div class="pv-empty">Analisis live dimatikan. Aktifkan sakelar di atas untuk melihat rekomendasi Stockfish.</div>';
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

  els.engineDepthBadge.textContent = 'Menghitung...';
  engine.analyzeLive(fen, {
    depth: 20,
    multiPv: 3,
    onUpdate: ({ depth, lines }) => {
      // Pastikan posisi papan belum berubah saat hasil masuk
      if (getCurrentFen() !== fen || state.reviewing) return;
      renderPvLines(fen, depth, lines);
    },
  });
}

// ==========================================
// Board & Navigation Actions
// ==========================================
function goToPly(ply) {
  const clamped = Math.max(0, Math.min(state.moves.length, ply));
  state.exploreChess = null;
  state.exploreLastMove = null;
  state.currentPly = clamped;
  renderCurrentPosition();
}

function handleBoardUserMove(from, to, promotion) {
  // Jika belum ada langkah di game (papan bebas / FEN), tambahkan langsung ke daftar langkah utama
  if (!state.exploreChess && state.currentPly === state.moves.length) {
    const chess = new Chess(state.fens[state.currentPly]);
    const mv = chess.move({ from, to, promotion: promotion || undefined });
    if (!mv) {
      board.setPosition(chess);
      return;
    }

    // Jika sedang membuka game hasil impor yang punya review, masuk mode eksplorasi agar tidak merusak review
    if (state.source !== 'Board' && state.source !== 'FEN') {
      state.exploreChess = chess;
      state.exploreLastMove = [mv.from, mv.to];
      renderCurrentPosition();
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
    return;
  }

  // Jika user menggerakkan bidak sesuai langkah berikutnya pada game utama, cukup maju 1 ply
  if (!state.exploreChess && state.currentPly < state.moves.length) {
    const nextMain = state.moves[state.currentPly];
    if (
      nextMain.from === from &&
      nextMain.to === to &&
      (nextMain.promotion || undefined) === (promotion || undefined)
    ) {
      goToPly(state.currentPly + 1);
      return;
    }
  }

  // Selain itu, masuk Mode Eksplorasi (mencoba variasi alternatif)
  const baseChess = new Chess(getCurrentFen());
  const mv = baseChess.move({ from, to, promotion: promotion || undefined });
  if (!mv) {
    board.setPosition(getCurrentChess());
    return;
  }

  state.exploreChess = baseChess;
  state.exploreLastMove = [mv.from, mv.to];
  renderCurrentPosition();
}

function loadParsedGame(gameData) {
  if (state.reviewing) {
    cancelFullReview();
  }

  state.source = gameData.source;
  state.startFen = gameData.startFen;
  state.moves = gameData.moves || [];
  state.meta = gameData.meta;
  state.exploreChess = null;
  state.exploreLastMove = null;
  state.reviewData = null;
  state.currentPly = 0;

  rebuildFens();

  moveListView.renderReviewSummary(null, 0);
  moveListView.renderMoves(state.moves, state.currentPly, null);
  renderGameMeta();
  renderPlayerBars();
  renderCurrentPosition();

  const totalText =
    state.moves.length > 0 ? `${state.moves.length} ply dimuat` : 'Posisi FEN dimuat';
  showToast(`Berhasil memuat game dari ${gameData.source} (${totalText}).`, 'success');
}

function resetBoard() {
  if (state.reviewing) cancelFullReview();
  state.source = 'Board';
  state.startFen = STANDARD_START_FEN;
  state.moves = [];
  state.fens = [STANDARD_START_FEN];
  state.currentPly = 0;
  state.exploreChess = null;
  state.exploreLastMove = null;
  state.reviewData = null;
  state.meta = {
    white: { name: 'Putih', rating: '' },
    black: { name: 'Hitam', rating: '' },
    result: '*',
    resultMessage: '',
    event: '',
    date: '',
    timeControl: '',
    opening: '',
  };

  moveListView.renderReviewSummary(null, 0);
  moveListView.renderMoves([], 0, null);
  renderGameMeta();
  renderPlayerBars();
  evalBar.update({ type: 'cp', value: 0 });
  renderCurrentPosition();
}

// ==========================================
// Full Game Review Flow
// ==========================================
async function startFullReview() {
  if (state.reviewing || !engine.isReady) return;
  if (state.moves.length === 0) {
    showToast('Belum ada langkah untuk dianalisis penuh.', 'error');
    return;
  }

  const depth = parseInt(els.reviewDepthSelect.value, 10) || 14;
  state.reviewing = true;
  state.reviewCancelled = false;
  state.exploreChess = null;
  state.exploreLastMove = null;

  els.btnFullReview.classList.add('hidden');
  els.btnCancelReview.classList.remove('hidden');
  els.reviewDepthSelect.disabled = true;
  els.reviewProgressWrap.classList.remove('hidden');
  els.reviewProgressBar.style.width = '0%';
  els.reviewProgressPct.textContent = '0%';
  els.reviewProgressLabel.textContent = `Menyiapkan analisis Depth ${depth}...`;

  try {
    const result = await runFullGameReview({
      engine,
      startFen: state.startFen,
      moves: state.moves,
      depth,
      isCancelled: () => state.reviewCancelled,
      onProgress: ({ current, total, percent }) => {
        els.reviewProgressBar.style.width = `${percent}%`;
        els.reviewProgressPct.textContent = `${percent}%`;
        els.reviewProgressLabel.textContent = `Menganalisis posisi ${current} / ${total} (Depth ${depth})...`;
      },
    });

    if (!result.cancelled) {
      state.reviewData = result;
      moveListView.renderReviewSummary(result, state.currentPly);
      moveListView.renderMoves(state.moves, state.currentPly, result);
      renderPlayerBars();
      showToast(
        `Analisis Penuh selesai! Akurasi Putih ${result.summary.whiteAccuracy}% · Hitam ${result.summary.blackAccuracy}%`,
        'success'
      );
    } else {
      showToast('Analisis penuh dibatalkan.', 'info');
    }
  } catch (err) {
    console.error('[Penelaah] Full review error:', err);
    showToast(`Gagal menjalankan analisis penuh: ${err.message}`, 'error');
  } finally {
    state.reviewing = false;
    state.reviewCancelled = false;
    els.btnFullReview.classList.remove('hidden');
    els.btnCancelReview.classList.add('hidden');
    els.reviewDepthSelect.disabled = false;
    els.reviewProgressWrap.classList.add('hidden');
    updateNavButtons();
    renderCurrentPosition();
  }
}

function cancelFullReview() {
  if (!state.reviewing) return;
  state.reviewCancelled = true;
  engine.stop();
}

// ==========================================
// Import Handlers & Modal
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

function openModal() {
  els.pgnModal.classList.remove('hidden');
  els.modalTextarea.focus();
}

function closeModal() {
  els.pgnModal.classList.add('hidden');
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

  // Modal PGN/FEN
  els.btnOpenModal.addEventListener('click', openModal);
  els.btnCloseModal.addEventListener('click', closeModal);
  els.btnCancelModal.addEventListener('click', closeModal);
  els.pgnModal.addEventListener('click', (e) => {
    if (e.target === els.pgnModal) closeModal();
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
    closeModal();
    await handleImportSubmit(val);
  });

  // Board Controls
  els.btnFirst.addEventListener('click', () => goToPly(0));
  els.btnPrev.addEventListener('click', () => {
    if (state.exploreChess) {
      goToPly(state.currentPly);
    } else {
      goToPly(state.currentPly - 1);
    }
  });
  els.btnNext.addEventListener('click', () => goToPly(state.currentPly + 1));
  els.btnLast.addEventListener('click', () => goToPly(state.moves.length));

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
      showToast('FEN posisi saat ini disalin ke clipboard.', 'success');
    } catch {
      showToast('Gagal menyalin FEN ke clipboard.', 'error');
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
      showToast('Notasi PGN disalin ke clipboard.', 'success');
    } catch {
      showToast('Gagal menyalin PGN ke clipboard.', 'error');
    }
  });

  // Live Engine Toggle & Full Review
  els.toggleLiveEngine.addEventListener('change', () => {
    state.liveEnabled = els.toggleLiveEngine.checked;
    triggerLiveAnalysis();
  });

  els.btnFullReview.addEventListener('click', startFullReview);
  els.btnCancelReview.addEventListener('click', cancelFullReview);

  // Keyboard Navigation (Arrow Left/Right/Up/Down, Home/End, F for Flip, Escape modal)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.pgnModal.classList.contains('hidden')) {
      closeModal();
      return;
    }

    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        if (state.exploreChess) goToPly(state.currentPly);
        else goToPly(state.currentPly - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (!state.exploreChess) goToPly(state.currentPly + 1);
        break;
      case 'ArrowUp':
      case 'Home':
        e.preventDefault();
        goToPly(0);
        break;
      case 'ArrowDown':
      case 'End':
        e.preventDefault();
        goToPly(state.moves.length);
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
  updateInputTypeBadge();
  renderPlayerBars();
  renderCurrentPosition();

  try {
    const info = await engine.init();
    els.engineStatusPill.className = 'status-pill status-ready';
    els.engineStatusText.textContent = info.label;
    els.engineStatusPill.title = info.multiThreaded
      ? `SharedArrayBuffer aktif · Multi-threaded (${info.threads} thread)`
      : 'Single-threaded fallback (SharedArrayBuffer belum aktif di sesi ini)';
    updateNavButtons();
    triggerLiveAnalysis();
  } catch (err) {
    console.error('[Penelaah] Engine boot failed:', err);
    els.engineStatusPill.className = 'status-pill status-error';
    els.engineStatusText.textContent = 'Engine Error';
    els.pvLines.innerHTML = `<div class="pv-empty">Gagal memuat Stockfish WASM: ${err.message}</div>`;
    showToast('Gagal memuat Stockfish WASM. Coba muat ulang halaman.', 'error');
  }
}

boot();
