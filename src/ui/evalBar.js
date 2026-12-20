import { formatEvalBarLabel, scoreToWhiteWinPercent } from '../engine/reviewAnalyzer.js';

/**
 * Mengatur Eval Bar vertikal di samping papan catur dengan transisi animasi smooth.
 */
export class EvalBarController {
  constructor() {
    this.barEl = document.getElementById('eval-bar');
    this.fillEl = document.getElementById('eval-bar-fill');
    this.topLabelEl = document.getElementById('eval-score-top');
    this.bottomLabelEl = document.getElementById('eval-score-bottom');
    this.orientation = 'white';
    this.lastScore = { type: 'cp', value: 0 };
  }

  setOrientation(orientation) {
    this.orientation = orientation === 'black' ? 'black' : 'white';
    this.barEl.classList.toggle('flipped', this.orientation === 'black');
    this.update(this.lastScore);
  }

  /**
   * Perbarui tinggi fill dan angka evaluasi (White POV).
   * @param {{ type: 'cp' | 'mate', value: number } | null} score
   */
  update(score) {
    const normalized = score || { type: 'cp', value: 0 };
    this.lastScore = normalized;

    const whitePct = scoreToWhiteWinPercent(normalized);
    // Clamp tampilan fill antara 4% dan 96% kecuali mate pasti (0% / 100%)
    const isForcedMate = normalized.type === 'mate';
    const visualPct = isForcedMate ? whitePct : Math.max(4, Math.min(96, whitePct));

    this.fillEl.style.height = `${visualPct}%`;

    const label = formatEvalBarLabel(normalized);
    const whiteAhead =
      normalized.type === 'mate' ? normalized.value > 0 : normalized.value >= 0;

    // Saat orientasi putih: Putih ada di bawah, Hitam di atas.
    // Saat orientasi hitam (flipped): Putih ada di atas, Hitam di bawah.
    const labelAtBottom = this.orientation === 'white' ? whiteAhead : !whiteAhead;

    if (labelAtBottom) {
      this.bottomLabelEl.textContent = label;
      this.topLabelEl.textContent = '';
    } else {
      this.topLabelEl.textContent = label;
      this.bottomLabelEl.textContent = '';
    }
  }
}
