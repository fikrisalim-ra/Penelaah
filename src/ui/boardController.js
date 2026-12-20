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
 * Controller wrapper untuk papan interaktif `@lichess-org/chessground`
 * lengkap dengan overlay ikon badge klasifikasi langkah (!!, !, ★, ??, dll)
 * pada pojok kanan atas petak tujuan.
 */
export class BoardController {
  constructor(mountEl, { onUserMove }) {
    this.mountEl = mountEl;
    this.onUserMove = onUserMove;
    this.orientation = 'white';
    this.pendingPromo = null;

    this.promoOverlay = document.getElementById('promo-overlay');
    this.badgeLayer = document.getElementById('board-badge-layer');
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

    this.cg.set({
      fen: chess.fen(),
      turnColor,
      check: chess.isCheck(),
      lastMove: lastMove || undefined,
      movable: {
        color: chess.isGameOver() ? undefined : turnColor,
        dests,
      },
    });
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
    return this.orientation;
  }

  setOrientation(orientation) {
    this.orientation = orientation === 'black' ? 'black' : 'white';
    this.cg.set({ orientation: this.orientation });
    this._renderMoveBadge();
  }

  redraw() {
    this.cg.redrawAll();
  }
}
