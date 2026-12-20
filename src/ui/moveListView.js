import { MOVE_CLASSIFICATIONS, formatScore } from '../engine/reviewAnalyzer.js';
import { formatEcoOpening } from '../importers/gameImporter.js';

/**
 * Render & interaksi daftar notasi langkah (dengan internal container scrollTop — tanpa menggeser window),
 * ringkasan akurasi, grafik eval 76px, tab Ringkasan (breakdown + metadata lengkap), dan feedback langkah.
 */
export class MoveListView {
  constructor({ onSelectPly }) {
    this.onSelectPly = onSelectPly;
    this.listEl = document.getElementById('move-list');
    this.countBadgeEl = document.getElementById('move-count-badge');

    this.reviewCompactEl = document.getElementById('review-compact');
    this.accWhiteEl = document.getElementById('acc-white-val');
    this.accBlackEl = document.getElementById('acc-black-val');
    this.chartSvgEl = document.getElementById('eval-chart-svg');

    this.breakdownEl = document.getElementById('class-breakdown');
    this.metaDetailEl = document.getElementById('meta-detail-list');
    this.openingChipEl = document.getElementById('opening-chip');
    this.feedbackEl = document.getElementById('move-feedback');

    this._reviewData = null;
  }

  /**
   * Render ulang daftar notasi langkah (format 2 kolom: Nomor | Putih | Hitam).
   */
  renderMoves(moves, currentPly, reviewData = null) {
    this._reviewData = reviewData;
    const total = moves.length;
    this.countBadgeEl.textContent = `${total}`;

    if (total === 0) {
      this.listEl.innerHTML =
        '<div class="movelist-empty">Belum ada langkah. Impor game dari Chess.com / Lichess, cari username, tempel PGN, atau gerakkan bidak langsung di papan.</div>';
      this.renderMoveFeedback(null);
      return;
    }

    const fragment = document.createDocumentFragment();
    let i = 0;
    let moveNum = 1;

    while (i < total) {
      const row = document.createElement('div');
      row.className = 'move-row';
      row.setAttribute('role', 'listitem');

      const numSpan = document.createElement('span');
      numSpan.className = 'move-num';
      numSpan.textContent = `${moveNum}.`;
      row.appendChild(numSpan);

      // Kolom Putih
      if (moves[i].color === 'w') {
        row.appendChild(this._createMoveCell(moves[i], i + 1, currentPly, reviewData));
        i++;
      } else {
        const emptyWhite = document.createElement('span');
        emptyWhite.className = 'move-cell move-placeholder';
        emptyWhite.textContent = '…';
        row.appendChild(emptyWhite);
      }

      // Kolom Hitam
      if (i < total && moves[i].color === 'b') {
        row.appendChild(this._createMoveCell(moves[i], i + 1, currentPly, reviewData));
        i++;
      } else {
        const emptyBlack = document.createElement('span');
        emptyBlack.className = 'move-cell move-placeholder';
        emptyBlack.textContent = '…';
        row.appendChild(emptyBlack);
      }

      fragment.appendChild(row);
      moveNum++;
    }

    this.listEl.innerHTML = '';
    this.listEl.appendChild(fragment);
    this._scrollContainerToActive();
    this.renderMoveFeedback(
      reviewData && currentPly > 0 ? reviewData.moveReviews[currentPly - 1] : null
    );
  }

  _createMoveCell(move, ply, currentPly, reviewData) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'move-cell';
    btn.dataset.ply = String(ply);

    if (ply === currentPly) {
      btn.classList.add('active');
    }

    const sanSpan = document.createElement('span');
    sanSpan.className = 'move-san';
    sanSpan.textContent = move.san;
    btn.appendChild(sanSpan);

    const review = reviewData?.moveReviews?.[ply - 1];
    if (review) {
      const cls = review.classification;
      const badge = document.createElement('span');
      badge.className = `move-badge badge-${cls.key}`;
      badge.textContent = cls.symbol;
      badge.title = `${cls.label} (Akurasi ${review.accuracy}%)`;
      btn.appendChild(badge);
    }

    btn.addEventListener('click', () => this.onSelectPly(ply));
    return btn;
  }

  /**
   * Update highlight langkah aktif tanpa re-render seluruh DOM.
   */
  setActivePly(currentPly) {
    this.listEl.querySelectorAll('.move-cell.active').forEach((el) => el.classList.remove('active'));
    if (currentPly > 0) {
      const target = this.listEl.querySelector(`.move-cell[data-ply="${currentPly}"]`);
      if (target) target.classList.add('active');
    } else {
      this.listEl.scrollTop = 0;
    }

    this._scrollContainerToActive();

    const reviewItem =
      this._reviewData && currentPly > 0 ? this._reviewData.moveReviews[currentPly - 1] : null;
    this.renderMoveFeedback(reviewItem);
    this._updateChartMarker(currentPly);
  }

  /**
   * Scroll INTERNAL hanya pada container `#move-list` (scrollTop) agar halaman utama (`window`)
   * tidak pernah ikut lompat atau bergeser saat navigasi keyboard/klik.
   */
  _scrollContainerToActive() {
    const active = this.listEl.querySelector('.move-cell.active');
    if (!active) return;

    const container = this.listEl;
    if (container.clientHeight === 0) return;

    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();

    const itemTop = activeRect.top - containerRect.top + container.scrollTop;
    const itemBottom = itemTop + activeRect.height;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    const padding = 8;

    if (itemTop - padding < viewTop) {
      container.scrollTop = Math.max(0, itemTop - padding);
    } else if (itemBottom + padding > viewBottom) {
      container.scrollTop = itemBottom + padding - container.clientHeight;
    }
  }

  /**
   * Tampilkan info ECO ringkas di panel Review & detail metadata lengkap di Tab Ringkasan.
   */
  renderGameMetadata(source, meta, moveCount) {
    const ecoOpening = formatEcoOpening(meta?.eco, meta?.opening, moveCount > 0);

    if (ecoOpening) {
      this.openingChipEl.textContent = ecoOpening;
      this.openingChipEl.title = ecoOpening;
      this.openingChipEl.classList.remove('hidden');
    } else {
      this.openingChipEl.textContent = '';
      this.openingChipEl.classList.add('hidden');
    }

    if (!meta || (source === 'Board' && moveCount === 0)) {
      this.metaDetailEl.innerHTML =
        '<div class="summary-empty">Belum ada game yang diimpor.</div>';
      return;
    }

    const rows = [
      ['Sumber', source],
      [
        'Putih',
        `${meta.white?.name || 'Putih'}${meta.white?.rating ? ` (${meta.white.rating})` : ''}`,
      ],
      [
        'Hitam',
        `${meta.black?.name || 'Hitam'}${meta.black?.rating ? ` (${meta.black.rating})` : ''}`,
      ],
      ['Hasil', meta.result || '*'],
      ['Pembukaan', ecoOpening || '—'],
      ['Kontrol Waktu', meta.timeControl || '—'],
      ['Event', meta.event || '—'],
      ['Tanggal', meta.date || '—'],
      ['Keterangan', meta.resultMessage || '—'],
    ].filter(([, val]) => val && val !== '—');

    this.metaDetailEl.innerHTML = rows
      .map(
        ([k, v]) => `
        <div class="meta-detail-row">
          <span class="meta-detail-key">${k}</span>
          <span class="meta-detail-val">${v}</span>
        </div>
      `
      )
      .join('');
  }

  /**
   * Tampilkan Akurasi Putih/Hitam & Eval Graph (di panel utama) + Breakdown kategori (di Tab Ringkasan).
   */
  renderReviewSummary(reviewData, currentPly) {
    this._reviewData = reviewData;
    if (!reviewData) {
      this.reviewCompactEl.classList.add('hidden');
      this.feedbackEl.classList.add('hidden');
      this.breakdownEl.innerHTML =
        '<div class="summary-empty">Jalankan <strong>Analisis Penuh</strong> untuk melihat breakdown Brilliant, Great, Best, Excellent, Good, Inaccuracy, Mistake, dan Blunder.</div>';
      return;
    }

    const { summary, evals } = reviewData;
    this.reviewCompactEl.classList.remove('hidden');
    this.accWhiteEl.textContent = `${summary.whiteAccuracy.toFixed(1)}%`;
    this.accBlackEl.textContent = `${summary.blackAccuracy.toFixed(1)}%`;

    // Breakdown lengkap ditempatkan di Tab Ringkasan agar layar utama tetap 100vh bersih
    const order = [
      'brilliant',
      'great',
      'best',
      'excellent',
      'good',
      'inaccuracy',
      'mistake',
      'blunder',
    ];
    this.breakdownEl.innerHTML = `
      <div class="breakdown-header">
        <span>Putih</span>
        <span>Kategori</span>
        <span>Hitam</span>
      </div>
      ${order
        .map((key) => {
          const meta = MOVE_CLASSIFICATIONS[key];
          const wCount = summary.counts.w[key] || 0;
          const bCount = summary.counts.b[key] || 0;
          return `
            <div class="breakdown-row">
              <span class="bd-val mono">${wCount}</span>
              <span class="bd-label">
                <span class="bd-dot" style="background:${meta.color}"></span>
                ${meta.label} <span class="bd-sym" style="color:${meta.color}">${meta.symbol}</span>
              </span>
              <span class="bd-val mono">${bCount}</span>
            </div>
          `;
        })
        .join('')}
    `;

    this._renderEvalChart(evals, currentPly);
  }

  /**
   * Grafik advantage SVG sparkline ringkas (tinggi 76px) yang bisa diklik.
   */
  _renderEvalChart(evals, currentPly) {
    if (!evals || evals.length < 2) {
      this.chartSvgEl.innerHTML = '';
      return;
    }

    const W = 320;
    const H = 76;
    const maxIdx = evals.length - 1;

    const points = evals.map((ev, idx) => {
      const x = (idx / maxIdx) * W;
      const y = H - (ev.whiteWinPct / 100) * H;
      return [x, y];
    });

    const linePath = points
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L${W},${H} L0,${H} Z`;

    this.chartSvgEl.innerHTML = `
      <rect x="0" y="0" width="${W}" height="${H}" fill="#121824" rx="4"/>
      <path d="${areaPath}" fill="rgba(241, 245, 249, 0.22)"/>
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="rgba(148, 163, 184, 0.28)" stroke-dasharray="3 3" stroke-width="1"/>
      <path d="${linePath}" fill="none" stroke="#10b981" stroke-width="1.8"/>
      <line id="chart-cursor" x1="0" y1="0" x2="0" y2="${H}" stroke="#f8fafc" stroke-width="1.5" opacity="0.85"/>
    `;

    this._updateChartMarker(currentPly);

    this.chartSvgEl.onclick = (e) => {
      const rect = this.chartSvgEl.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const targetPly = Math.round(ratio * maxIdx);
      this.onSelectPly(targetPly);
    };
  }

  _updateChartMarker(currentPly) {
    const cursor = document.getElementById('chart-cursor');
    if (!cursor || !this._reviewData?.evals) return;
    const maxIdx = Math.max(1, this._reviewData.evals.length - 1);
    const x = (Math.min(currentPly, maxIdx) / maxIdx) * 320;
    cursor.setAttribute('x1', x.toFixed(1));
    cursor.setAttribute('x2', x.toFixed(1));
  }

  /**
   * Tampilkan detail evaluasi langkah yang sedang dipilih di atas daftar notasi.
   */
  renderMoveFeedback(reviewItem) {
    if (!reviewItem) {
      this.feedbackEl.classList.add('hidden');
      return;
    }

    const cls = reviewItem.classification;
    const evalText = formatScore(reviewItem.evalAfter);
    const bestHint =
      !reviewItem.isEngineBest && reviewItem.bestSan
        ? ` · Terbaik: <strong>${reviewItem.bestSan}</strong>`
        : '';
    const lossHint = reviewItem.winLoss > 0.5 ? ` (−${reviewItem.winLoss}%)` : '';

    this.feedbackEl.className = `move-feedback feedback-${cls.key}`;
    this.feedbackEl.innerHTML = `
      <div class="feedback-main">
        <span class="feedback-pill" style="background:${cls.bg};color:${cls.color}">
          ${cls.symbol} ${cls.label}
        </span>
        <span class="feedback-move"><strong>${reviewItem.san}</strong>${lossHint}${bestHint}</span>
      </div>
      <span class="feedback-eval mono">${evalText}</span>
    `;
  }
}
