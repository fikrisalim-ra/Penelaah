import { Chessground } from '@lichess-org/chessground';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';

/**
 * Hitung peta langkah legal (`Map<orig, dest[]>`) dari instance `chess.js`
 * untuk kebutuhan drag-and-drop & click-to-move pada Chessground.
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
 * Controller wrapper untuk papan interaktif `@lichess-org/chessground`.
 */
export class BoardController {
  /**
   * @param {HTMLElement} mountEl
   * @param {{ onUserMove: (from: string, to: string, promotion?: string) => void }} callbacks
   */
  constructor(mountEl, { onUserMove }) {
    this.mountEl = mountEl;
    this.onUserMove = onUserMove;
    this.orientation = 'white';
    this.pendingPromo = null;

    this.promoOverlay = document.getElementById('promo-overlay');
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

    // Cek apakah langkah ini adalah promosi pion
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

  /**
   * Sinkronkan papan Chessground dengan posisi instance `chess.js`.
   *
   * @param {import('chess.js').Chess} chess
   * @param {[string, string] | undefined} lastMove
   */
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
   * Gambar panah otomatis untuk rekomendasi langkah terbaik (#1) dari Stockfish.
   * @param {string | null} uciMove - Misal "e2e4"
   */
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

  /**
   * Preview panah tambahan saat user hover baris PV #2 / #3.
   * @param {string | null} uciMove
   */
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
    return this.orientation;
  }

  setOrientation(orientation) {
    this.orientation = orientation === 'black' ? 'black' : 'white';
    this.cg.set({ orientation: this.orientation });
  }

  redraw() {
    this.cg.redrawAll();
  }
}
