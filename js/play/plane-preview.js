/**
 * Live Paper Plane Preview (SVG)
 * อัปเดตสี สติกเกอร์ และชื่อเล่นนักบินบนปีกเครื่องบินแบบเรียลไทม์
 */

import { CONFIG, getPlaneColor, getSticker } from '../config.js';
import { sanitizeName } from '../utils.js';

export class PlanePreview {
  /**
   * @param {HTMLElement} container
   */
  constructor(container) {
    this.container = container;
    this.state = {
      colorId: CONFIG.planeColors[0].id,
      stickerId: CONFIG.stickers[0].id,
      name: CONFIG.player.fallbackName,
    };
    this._mountSvg();
    this.render();
  }

  update({ colorId, stickerId, name } = {}) {
    if (colorId) this.state.colorId = colorId;
    if (stickerId) this.state.stickerId = stickerId;
    if (typeof name === 'string') {
      this.state.name = name.trim() ? sanitizeName(name) : CONFIG.player.fallbackName;
    }
    this.render();
  }

  playLaunchAnimation() {
    if (!this.container) return;
    this.container.classList.add('is-launching');
    setTimeout(() => {
      this.container.classList.remove('is-launching');
    }, 650);
  }

  _mountSvg() {
    if (!this.container) return;
    this.container.innerHTML = `
      <svg viewBox="0 0 260 130" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="พรีวิวเครื่องบินกระดาษ">
        <defs>
          <filter id="planeShadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="6" stdDeviation="4" flood-color="#10498A" flood-opacity="0.22"/>
          </filter>
        </defs>
        <g filter="url(#planeShadow)">
          <!-- ปีกบน -->
          <polygon id="pv-wing-top" points="236,34 26,64 102,76" stroke="#153152" stroke-width="4" stroke-linejoin="round"/>
          <!-- รอยพับกลาง -->
          <polygon id="pv-body-mid" points="236,34 102,76 116,112" stroke="#153152" stroke-width="4" stroke-linejoin="round"/>
          <!-- ปีกล่าง -->
          <polygon id="pv-wing-bot" points="236,34 116,112 184,96" stroke="#153152" stroke-width="4" stroke-linejoin="round"/>
          <!-- ไฮไลต์สันปีก -->
          <line x1="232" y1="36" x2="104" y2="75" stroke="rgba(255,255,255,0.65)" stroke-width="3" stroke-linecap="round"/>
          <!-- สติกเกอร์ -->
          <text id="pv-sticker" x="150" y="64" font-size="24" text-anchor="middle" dominant-baseline="central">⭐</text>
          <!-- ชื่อเล่นติดปีก -->
          <text id="pv-name" x="112" y="57" font-family="Prompt, sans-serif" font-size="13" font-weight="800" text-anchor="middle" transform="rotate(-10 112 57)">นักบินน้อย</text>
        </g>
      </svg>
    `;

    this.svgEl = {
      wingTop: this.container.querySelector('#pv-wing-top'),
      bodyMid: this.container.querySelector('#pv-body-mid'),
      wingBot: this.container.querySelector('#pv-wing-bot'),
      sticker: this.container.querySelector('#pv-sticker'),
      name: this.container.querySelector('#pv-name'),
    };
  }

  render() {
    if (!this.svgEl) return;
    const palette = getPlaneColor(this.state.colorId);
    const sticker = getSticker(this.state.stickerId);

    this.svgEl.wingTop.setAttribute('fill', palette.primary);
    this.svgEl.bodyMid.setAttribute('fill', palette.secondary);
    this.svgEl.wingBot.setAttribute('fill', palette.wingLight);
    this.svgEl.sticker.textContent = sticker.icon;
    this.svgEl.name.textContent = this.state.name;
    this.svgEl.name.setAttribute('fill', palette.text);
  }
}
