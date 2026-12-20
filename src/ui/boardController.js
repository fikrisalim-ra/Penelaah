import { Chessground } from '@lichess-org/chessground';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';

/**
 * Hitung peta langkah legal (`Map<orig, dest[]>`) dari instance `chess.js`.
 */
function computeLegalDests(chess) {
  const dests = new Map();
  const moves = chess.moves({ verbose: true });
  for (const mv of moves) {
    if (!dests.has(mv.from)) {
      dests.set(mv.from, []);
    }
    const list = dests.get(mv.from);
    if (!list.includes(mv.to)) {
      list.push(mv.to);
    }
  }
  return dests;
}

/**
 * Cari koordinat petak Raja (misal "e1") untuk warna tertentu dari instance `chess.js`.
 */
function findKingSquare(chess, color) {
  const grid = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const cell = grid[r][f];
      if (cell && cell.type === 'k' && cell.color === color) {
        return cell.square;
      }
    }
  }
  return null;
}

/**
 * Controller wrapper untuk papan interaktif `@lichess-org/chessground`
 * lengkap dengan overlay ikon badge klasifikasi langkah (!!, !, ★, ??, dll)
 * pada pojok kanan atas petak tujuan dan ikon panik (!) pada Raja yang kena skak.
 */
export class BoardController {
  constructor(mountEl, { onUserMove }) {
    this.mountEl = mountEl;
    this.onUserMove = onUserMove;
    this.orientation = 'white';
    this.pendingPromo = null;

    this.promoOverlay = document.getElementById('promo-overlay');
    this.badgeLayer = document.getElementById('board-badge-layer');
    this.alertLayer = document.getElementById('board-alert-layer');
    this._bindPromoDialog();

    this.cg = Chessground(mountEl, {
      orientation: 'white',
      coordinates: true,
      animation: {
        enabled: true,
        duration: 180,
      },
      highlight: {
        lastMove: true,
        check: true,
      },
      movable: {
        free: false,
        color: 'both',
        showDests: true,
        events: {
          after: (orig, dest) => this._handleMoveAttempt(orig, dest),
        },
      },
      drawable: {
        enabled: true,
        visible: true,
        eraseOnClick: false,
        brushes: {
          best: { key: 'best', color: '#10b981', opacity: 0.85, lineWidth: 10 },
          alt: { key: 'alt', color: '#38bdf8', opacity: 0.65, lineWidth: 8 },
          blunder: { key: 'blunder', color: '#ef4444', opacity: 0.75, lineWidth: 9 },
        },
      },
    });

    this._currentChess = null;
    this._bestArrowShape = null;
    this._hoverArrowShape = null;
    this._activeBadge = null; // { square: string, classification: object }
    this._kingAlert = null; // { square: string, isMate: boolean }
  }

  _bindPromoDialog() {
    if (!this.promoOverlay) return;
    this.promoOverlay.querySelectorAll('.promo-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const piece = btn.dataset.piece || 'q';
        if (this.pendingPromo) {
          const { orig, dest } = this.pendingPromo;
          this.pendingPromo = null;
          this.promoOverlay.classList.add('hidden');
          this.onUserMove(orig, dest, piece);
        }
      });
    });

    this.promoOverlay.addEventListener('click', (e) => {
      if (e.target === this.promoOverlay && this.pendingPromo) {
        this.pendingPromo = null;
        this.promoOverlay.classList.add('hidden');
        if (this._currentChess) {
          this.setPosition(this._currentChess);
        }
      }
    });
  }

  _handleMoveAttempt(orig, dest) {
    if (!this._currentChess) return;

    const piece = this._currentChess.get(orig);
    const isPromotion =
      piece &&
      piece.type === 'p' &&
      ((piece.color === 'w' && dest[1] === '8') || (piece.color === 'b' && dest[1] === '1'));

    if (isPromotion) {
      this.pendingPromo = { orig, dest };
      this.promoOverlay?.classList.remove('hidden');
      return;
    }

    this.onUserMove(orig, dest);
  }

  setPosition(chess, lastMove) {
    this._currentChess = chess;
    const turnColor = chess.turn() === 'w' ? 'white' : 'black';
    const dests = chess.isGameOver() ? new Map() : computeLegalDests(chess);
    const inCheck = chess.isCheck();

    this.cg.set({
      fen: chess.fen(),
      turnColor,
      check: inCheck,
      lastMove: lastMove || undefined,
      movable: {
        color: chess.isGameOver() ? undefined : turnColor,
        dests,
      },
    });

    if (inCheck) {
      const kingSq = findKingSquare(chess, chess.turn());
      this._kingAlert = kingSq ? { square: kingSq, isMate: chess.isCheckmate() } : null;
    } else {
      this._kingAlert = null;
    }
    this._renderKingAlert();
  }

  /**
   * Render ikon panik (!) ala meme tepat pada bidak Raja yang sedang kena skak.
   */
  _renderKingAlert() {
    if (!this.alertLayer) return;
    if (!this._kingAlert) {
      this.alertLayer.innerHTML = '';
      return;
    }

    const { square, isMate } = this._kingAlert;
    if (!/^[a-h][1-8]$/.test(square)) {
      this.alertLayer.innerHTML = '';
      return;
    }

    const file = square.charCodeAt(0) - 97;
    const rank = parseInt(square[1], 10) - 1;
    const col = this.orientation === 'white' ? file : 7 - file;
    const row = this.orientation === 'white' ? 7 - rank : rank;

    const leftPct = (col / 8) * 100;
    const topPct = (row / 8) * 100;

    // SVG tanda seru panik (!) ala alert meme lengkap dengan garis kaget di kiri & kanan
    const panicSvg = isMate
      ? `<svg viewBox="0 0 40 40" class="king-alert-svg" aria-hidden="true">
          <circle cx="20" cy="20" r="17" fill="#dc2626" stroke="#0b0f17" stroke-width="3"/>
          <path d="M13 13l14 14M27 13L13 27" stroke="#fef2f2" stroke-width="4.2" stroke-linecap="round"/>
        </svg>`
      : `<svg viewBox="0 0 48 44" class="king-alert-svg" aria-hidden="true">
          <path d="M8 14L3 8M40 14L45 8M6 23H1M42 23H47" stroke="#facc15" stroke-width="3" stroke-linecap="round"/>
          <path d="M24 3L35 28H13L24 3Z" fill="none"/>
          <rect x="19.5" y="4" width="9" height="22" rx="4.5" fill="#ef4444" stroke="#0b0f17" stroke-width="2.6"/>
          <circle cx="24" cy="34.5" r="4.8" fill="#facc15" stroke="#0b0f17" stroke-width="2.6"/>
        </svg>`;

    const nearTopEdge = row === 0;
    this.alertLayer.innerHTML = `
      <div
        class="king-check-box ${isMate ? 'is-mate' : 'is-panic'} ${nearTopEdge ? 'near-top' : ''}"
        style="left:${leftPct}%;top:${topPct}%;"
        title="${isMate ? 'Skakmat!' : 'Skak! Raja dalam bahaya!'}"
      >
        <div class="king-panic-pop">
          ${panicSvg}
        </div>
      </div>
    `;
  }

  /**
   * Tampilkan badge klasifikasi (!!, !, ★, ??, dll.) di pojok kanan atas petak tujuan.
   * @param {string | null} square - Petak tujuan, misal "b8"
   * @param {object | null} classification - Objek dari MOVE_CLASSIFICATIONS
   */
  setMoveBadge(square, classification) {
    if (!square || !classification) {
      this._activeBadge = null;
    } else {
      this._activeBadge = { square, classification };
    }
    this._renderMoveBadge();
  }

  _renderMoveBadge() {
    if (!this.badgeLayer) return;

    if (!this._activeBadge) {
      this.badgeLayer.innerHTML = '';
      return;
    }

    const { square, classification } = this._activeBadge;
    if (!/^[a-h][1-8]$/.test(square)) {
      this.badgeLayer.innerHTML = '';
      return;
    }

    const file = square.charCodeAt(0) - 97; // 0..7
    const rank = parseInt(square[1], 10) - 1; // 0..7

    const col = this.orientation === 'white' ? file : 7 - file;
    const row = this.orientation === 'white' ? 7 - rank : rank;

    // Posisikan di pojok kanan-atas petak tujuan (dijaga agar tidak terpotong di tepi papan)
    const leftPct = ((col + 1) / 8) * 100;
    const topPct = (row / 8) * 100;
    const tx = col === 7 ? '-92%' : '-68%';
    const ty = row === 0 ? '8%' : '-22%';

    this.badgeLayer.innerHTML = `
      <span
        class="square-move-badge sq-badge-${classification.key}"
        style="left:${leftPct}%;top:${topPct}%;transform:translate(${tx},${ty});background:${classification.badgeBg};color:${classification.badgeText}"
        title="${classification.label}"
      >${classification.symbol}</span>
    `;
  }

  setBestMoveArrow(uciMove) {
    if (uciMove && uciMove.length >= 4) {
      this._bestArrowShape = {
        orig: uciMove.slice(0, 2),
        dest: uciMove.slice(2, 4),
        brush: 'best',
      };
    } else {
      this._bestArrowShape = null;
    }
    this._renderArrows();
  }

  setPreviewArrow(uciMove) {
    if (uciMove && uciMove.length >= 4) {
      this._hoverArrowShape = {
        orig: uciMove.slice(0, 2),
        dest: uciMove.slice(2, 4),
        brush: 'alt',
      };
    } else {
      this._hoverArrowShape = null;
    }
    this._renderArrows();
  }

  clearArrows() {
    this._bestArrowShape = null;
    this._hoverArrowShape = null;
    this._renderArrows();
  }

  _renderArrows() {
    const shapes = [];
    if (this._bestArrowShape) shapes.push(this._bestArrowShape);
    if (
      this._hoverArrowShape &&
      (!this._bestArrowShape ||
        this._hoverArrowShape.orig !== this._bestArrowShape.orig ||
        this._hoverArrowShape.dest !== this._bestArrowShape.dest)
    ) {
      shapes.push(this._hoverArrowShape);
    }
    this.cg.setAutoShapes(shapes);
  }

  flip() {
    this.orientation = this.orientation === 'white' ? 'black' : 'white';
    this.cg.set({ orientation: this.orientation });
    this._renderMoveBadge();
    this._renderKingAlert();
    return this.orientation;
  }

  setOrientation(orientation) {
    this.orientation = orientation === 'black' ? 'black' : 'white';
    this.cg.set({ orientation: this.orientation });
    this._renderMoveBadge();
    this._renderKingAlert();
  }

  redraw() {
    this.cg.redrawAll();
  }
}
