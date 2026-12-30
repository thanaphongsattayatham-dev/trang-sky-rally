import { ITEMS, EVENTS, GOLD_GOAL } from './arcade.js';
/**
 * TV DOM HUD Manager + Offline Local QR Code Renderer + Staff Admin Bar
 * - ใช้ textContent เสมอเมื่อแสดงชื่อผู้เล่นเพื่อป้องกัน XSS
 * - สร้าง QR Code จริงแบบ Local (ISO/IEC 18004 Byte Mode V1–V6) ไม่พึ่ง API ภายนอก
 */

import { rivalCue } from './race-skills.js';
import { cameraPilots, viewport, metersAt } from './tv-physics.js';
import { CONFIG } from '../config.js';
import { formatNumber, getQueryParam } from '../utils.js';

/* ==========================================================================
   Compact Offline QR Code Encoder (Byte Mode, EC Level L, Versions 1–6)
   ========================================================================== */

const QR_VERSIONS_L = [
  null,
  { size: 21, totalData: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { size: 25, totalData: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { size: 29, totalData: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { size: 33, totalData: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { size: 37, totalData: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { size: 41, totalData: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    for (let i = 0; i < ecCount - 1; i++) {
      rem[i] = rem[i + 1] ^ gfMul(gen[i + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return Array.from(rem);
}

function encodeQrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(text));
  let ver = 1;
  while (ver <= 6 && bytes.length + 2 > QR_VERSIONS_L[ver].totalData) {
    ver++;
  }
  if (ver > 6) {
    // ตัดสั้นลงหาก URL ยาวเกิน 134 ไบต์
    ver = 6;
    bytes.length = QR_VERSIONS_L[6].totalData - 2;
  }

  const info = QR_VERSIONS_L[ver];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100), Character count (8 bits for V1–V9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = info.totalData * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataCodewords.push(b);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < info.totalData) {
    dataCodewords.push(padBytes[padIdx++ & 1]);
  }

  // Split blocks & compute Reed-Solomon ECC
  const blockDataSize = info.totalData / info.blocks;
  const dataBlocks = [];
  const eccBlocks = [];
  for (let b = 0; b < info.blocks; b++) {
    const slice = dataCodewords.slice(b * blockDataSize, (b + 1) * blockDataSize);
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, info.ecPerBlock));
  }

  // Interleave codewords
  const allCodewords = [];
  for (let i = 0; i < blockDataSize; i++) {
    for (let b = 0; b < info.blocks; b++) allCodewords.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < info.ecPerBlock; i++) {
    for (let b = 0; b < info.blocks; b++) allCodewords.push(eccBlocks[b][i]);
  }

  const size = info.size;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (tr, tc) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr;
        const c = tc + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (isBorder || isCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const ar of info.align) {
    for (const ac of info.align) {
      if (isFunc[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Dark module & reserve format info areas
  setFunc(size - 8, 8, true);
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
    if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
  }

  // Place data bits in zig-zag order
  const allBits = [];
  for (const cw of allCodewords) {
    for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!isFunc[r][c]) {
          const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          // Apply Mask 0: (r + c) % 2 === 0
          modules[r][c] = bit ^ ((r + c) % 2 === 0 ? 1 : 0);
        }
      }
    }
    upward = !upward;
  }

  // Write Format Info (EC Level L = 01, Mask = 000)
  const formatData = (0b01 << 3) | 0b000;
  let rem = formatData << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const formatBits = ((formatData << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i++) modules[8][i] = (formatBits >> (14 - i)) & 1;
  modules[8][7] = (formatBits >> 8) & 1;
  modules[8][8] = (formatBits >> 7) & 1;
  modules[7][8] = (formatBits >> 6) & 1;
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = (formatBits >> (5 - i)) & 1;

  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = (formatBits >> i) & 1;
  for (let i = 0; i < 7; i++) modules[size - 7 + i][8] = (formatBits >> (14 - i)) & 1;

  return modules;
}

function renderQrToCanvas(text, pxSize = 240) {
  const matrix = encodeQrMatrix(text);
  const count = matrix.length;
  const quiet = 4;
  const total = count + quiet * 2;
  const cell = Math.max(2, Math.floor(pxSize / total));
  const canvasSize = cell * total;

  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  canvas.setAttribute('aria-label', `QR Code สำหรับ ${text}`);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasSize, canvasSize);

  ctx.fillStyle = '#000000';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r][c]) {
        ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
      }
    }
  }
  return canvas;
}

/* ==========================================================================
   TVUI Class
   ========================================================================== */

const byId = (id) => document.getElementById(id);
const rules = CONFIG.gameplay;
function coloredRow(slot, className) {
  const row = document.createElement('div');
  row.className = className;
  row.style.setProperty('--pilot', rules.pilots[slot].color);
  return row;
}

export class TVUI {
  constructor() {
    this.el = {
      toast: byId('tv-toast'),
      confetti: byId('tv-confetti'),
      qrBox: document.getElementById('tv-qr-box'),
      qrUrlHint: document.getElementById('tv-qr-url-hint'),
      btnAudioUnlock: document.getElementById('btn-audio-unlock'),
      btnAdminToggle: document.getElementById('btn-admin-toggle'),
      adminBar: document.getElementById('tv-admin-bar'),
      adminPerfReadout: document.getElementById('admin-perf-readout'),
      adminBtnMute: document.getElementById('admin-btn-mute'),
      adminBtnFullscreen: document.getElementById('admin-btn-fullscreen'),
      adminBtnSpawn: document.getElementById('admin-btn-spawn'),
      adminBtnSkip: document.getElementById('admin-btn-skip'),
      adminBtnReset: document.getElementById('admin-btn-reset'),
    };

    this._toastTimer = null;
    this._resetConfirmTimer = null;
    this._resetConfirmArmed = false;
    this.cards = [];
  }

  init() {
    // ดึง Public 4G/5G Tunnel URL หรือ LAN Wi-Fi IP จริงจาก /api/info มาสร้าง QR Code อัตโนมัติ
    const hasOverride =
      Boolean(getQueryParam('playUrl')?.trim()) || Boolean(CONFIG.event.playUrlOverride?.trim());
    const isLocalHostOrLan =
      ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname) ||
      /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(window.location.hostname);
    if (!hasOverride && isLocalHostOrLan && typeof fetch === 'function') {
      const start = byId('mobile-start');
      const stop = byId('mobile-stop');
      let timer;
      let generation = 0;
      const refreshQr = async () => {
        clearTimeout(timer);
        const request = ++generation;
        try {
          const res = await fetch('/api/info', { cache: 'no-store', signal: AbortSignal.timeout?.(4500) });
          if (res.ok) {
            const info = await res.json();
            if (request !== generation) return;
            const waiting = info.mobileMode && !info.playUrl;
            const busy = ['starting', 'retrying'].includes(info.mobileStatus);
            start.classList.toggle('hidden', !waiting);
            stop.classList.toggle('hidden', !info.mobileMode || (!info.playUrl && !busy));
            byId('qr-title').textContent = info.mobileMode
              ? waiting
                ? 'เล่นผ่านเน็ต'
                : 'สแกน 4G/5G'
              : 'สแกนเพื่อเล่น';
            if (waiting) {
              this.el.qrBox.replaceChildren();
              start.disabled = busy;
              start.textContent = busy ? 'กำลังเชื่อมต่อ…' : 'เปิด QR 4G/5G';
              this.el.qrUrlHint.textContent =
                {
                  starting: 'กำลังขอลิงก์จาก Cloudflare',
                  retrying: 'ยังเชื่อมต่อไม่ได้ กำลังลองอีกครั้ง',
                  error: 'เปิด cloudflared ไม่สำเร็จ ลองอีกครั้ง',
                }[info.mobileStatus] || 'เปิดลิงก์สาธารณะสำหรับหน้าผู้เล่นเท่านั้น';
            }
            if (info.playUrl && info.playUrl !== this.el.qrUrlHint.textContent) {
              this._applyQrUrl(info.playUrl);
            }
          } else if (res.status === 404) this._applyQrUrl(this.resolvePlayUrl());
        } catch {
          /* Keep the last QR while the relay reconnects. */
        }
        if (request === generation) timer = setTimeout(refreshQr, start.disabled ? 1200 : 4000);
      };
      const changeMobile = async (action) => {
        try {
          const res = await fetch('/api/mobile?action=' + action, {
            method: 'POST',
            headers: { 'X-Trang-TV': '1' },
          });
          if (!res.ok) throw new Error();
          this.toggleAdminBar(false);
          await refreshQr();
        } catch {
          this.showToast('ติดต่อเซิร์ฟเวอร์ไม่ได้ ลองอีกครั้ง');
        }
      };
      start.addEventListener('click', () => changeMobile('start'));
      stop.addEventListener('click', () => changeMobile('stop'));
      refreshQr();
    } else this._applyQrUrl(this.resolvePlayUrl());
  }

  _applyQrUrl(url) {
    if (this.el.qrUrlHint) {
      this.el.qrUrlHint.textContent = url;
    }
    this.renderQRCode(url);
  }

  renderQRCode(url) {
    if (!this.el.qrBox) return;
    this.el.qrBox.textContent = '';
    try {
      const qrCanvas = renderQrToCanvas(url, 480);
      this.el.qrBox.appendChild(qrCanvas);
    } catch (err) {
      console.error('[TVUI] QR render error:', err);
      this.el.qrBox.textContent = 'QR ERROR';
    }
  }

  bindAdminHandlers({
    onUnlockAudio,
    onToggleMute,
    onToggleFullscreen,
    onSpawnTest,
    onSkipClear,
    onResetLeaderboard,
  }) {
    this.el.btnAudioUnlock?.addEventListener('click', () => onUnlockAudio?.());
    this.el.btnAdminToggle?.addEventListener('click', () => this.toggleAdminBar());
    this.el.adminBtnMute?.addEventListener('click', () => onToggleMute?.());
    this.el.adminBtnFullscreen?.addEventListener('click', () => onToggleFullscreen?.());
    this.el.adminBtnSpawn?.addEventListener('click', () => onSpawnTest?.());
    this.el.adminBtnSkip?.addEventListener('click', () => onSkipClear?.());

    this.el.adminBtnReset?.addEventListener('click', () => {
      if (!this._resetConfirmArmed) {
        this._resetConfirmArmed = true;
        this.el.adminBtnReset.textContent = '⚠️ กดอีกครั้งเพื่อยืนยันล้างอันดับ!';
        clearTimeout(this._resetConfirmTimer);
        this._resetConfirmTimer = setTimeout(() => this._disarmResetButton(), 4000);
      } else {
        this._disarmResetButton();
        onResetLeaderboard?.();
      }
    });
  }

  _disarmResetButton() {
    this._resetConfirmArmed = false;
    clearTimeout(this._resetConfirmTimer);
    if (this.el.adminBtnReset) {
      this.el.adminBtnReset.textContent = '🧹 ล้างอันดับ Top 5';
    }
  }

  toggleAdminBar(forceState) {
    if (!this.el.adminBar) return;
    if (typeof forceState === 'boolean') {
      this.el.adminBar.classList.toggle('hidden', !forceState);
    } else {
      this.el.adminBar.classList.toggle('hidden');
    }
  }

  updateAudioUI({ unlocked, muted }) {
    if (this.el.btnAudioUnlock) {
      if (!unlocked) {
        this.el.btnAudioUnlock.textContent = '🔊 เปิดเสียง';
      } else if (muted) {
        this.el.btnAudioUnlock.textContent = '🔇 ปิดเสียงอยู่';
      } else {
        this.el.btnAudioUnlock.textContent = '🔊 เสียงเปิด';
      }
    }
    if (this.el.adminBtnMute) {
      this.el.adminBtnMute.textContent = muted ? '🔇 เสียง: ปิด (M)' : '🔊 เสียง: เปิด (M)';
    }
  }

  resolvePlayUrl() {
    const queryOverride = getQueryParam('playUrl');
    if (queryOverride && queryOverride.trim()) return queryOverride.trim();
    if (CONFIG.event.playUrlOverride && CONFIG.event.playUrlOverride.trim()) {
      return CONFIG.event.playUrlOverride.trim();
    }
    try {
      return new URL('./play.html', window.location.href).href;
    } catch {
      return './play.html';
    }
  }

  updateLeaderboard(entries) {
    const list = byId('leaders');
    list.replaceChildren();
    if (!entries.length) list.textContent = 'มาทำสถิติคนแรกกัน!';
    entries.forEach((p, i) => {
      const row = coloredRow(p.slot, 'line');
      row.innerHTML = '<b></b><span></span><strong></strong>';
      row.children[0].textContent = i + 1;
      row.children[1].textContent = p.name;
      row.children[2].textContent = formatNumber(p.score);
      list.append(row);
    });
  }

  makeScreens(seats) {
    this.cards = seats.map((p, index) => {
      const panel = coloredRow(p.slot, 'screen');
      const { x, y, w, h } = viewport(seats.length, index);
      Object.assign(panel.style, {
        left: x * 100 + '%',
        top: y * 100 + '%',
        width: w * 100 + '%',
        height: h * 100 + '%',
      });
      panel.innerHTML =
        '<b></b><span></span><strong></strong><em></em><small></small><i></i><output></output><u></u><div class="kit"><div class="armor">โล่</div><div class="chain"></div></div><div class="energy"></div><div class="gap"></div><div class="gold-meter"></div><div class="tool-slot"></div>';
      panel.slotIndex = p.slot;
      panel.children[0].textContent = p.slot + 1;
      panel.children[1].textContent = p.name;
      return panel;
    });
    byId('pilots').replaceChildren(...this.cards);
  }

  preview(demo) {
    this.makeScreens(demo.players);
    byId('location').textContent = 'รอบสาธิต • บอต 4 ลำ';
  }

  broadcast(r) {
    const shot = r.broadcast,
      board = byId('broadcast');
    board.hidden = !shot;
    byId('stage').classList.toggle('on-air', !!shot);
    if (!shot) return;
    if (this.broadRound !== r.round || this.rows?.length !== r.players.length) {
      this.broadRound = r.round;
      this.rows = r.players.map((p) => {
        const row = coloredRow(p.slot, 'standing');
        row.innerHTML = '<b></b><strong></strong><span></span>';
        row.children[1].textContent = '#' + (p.slot + 1) + '  ' + p.name;
        return row;
      });
      this.dots = r.players.map((p) => {
        const dot = coloredRow(p.slot, 'map-dot');
        dot.textContent = p.slot + 1;
        return dot;
      });
      byId('standings').replaceChildren(...this.rows);
      byId('race-map').replaceChildren(...this.dots);
    }
    const leader = Math.max(...r.players.map((p) => p.distance));
    const focus = r.players[shot.slot];
    const label = (el, value) => {
      if (el.textContent !== value) el.textContent = value;
    };
    label(board.querySelector('header span'), shot.label);
    label(board.querySelector('footer b'), '#' + (focus.slot + 1) + '  ' + focus.name);
    label(
      board.querySelector('footer span'),
      (shot.kind === 'grid' ? 0 : Math.round(focus.speed * 3.6)) + ' km/h',
    );
    board.style.setProperty('--camera', rules.pilots[focus.slot].color);
    byId('standings').classList.toggle('many', r.players.length > 4);
    const sorted = [...r.players].sort((a, b) => a.rank - b.rank || a.slot - b.slot);
    const dotSpread = Math.min(2.35, 9 / Math.max(1, r.players.length));
    for (const [i, p] of sorted.entries()) {
      const row = this.rows[p.slot],
        dot = this.dots[p.slot];
      row.style.transform = 'translateY(' + i * 110 + '%)';
      row.classList.toggle('watching', p === focus);
      label(row.children[0], String(p.rank));
      label(
        row.children[2],
        p.finish != null
          ? p.finish.toFixed(2) + ' วิ'
          : p.rank === 1
            ? sorted[1]?.rank === 1
              ? 'นำร่วม'
              : 'นำอยู่'
            : '−' + Math.round(leader - p.distance) + ' ม.',
      );
      dot.style.left = (100 * p.distance) / metersAt(rules.raceDurationSec) + '%';
      dot.style.top = (p.slot - (r.players.length - 1) / 2) * dotSpread + 'cqw';
      dot.style.zIndex = p === focus ? '3' : '1';
    }
  }

  progress(r) {
    this.broadcast(r);
    if (r.broadcast) {
      byId('progress').style.transform = 'scaleX(' + r.time / rules.raceDurationSec + ')';
      return;
    }
    const goal = metersAt(rules.raceDurationSec);
    const time = r.time;
    byId('progress').style.transform = 'scaleX(' + time / rules.raceDurationSec + ')';
    for (const card of this.cards) {
      const p = r.players[card.slotIndex];
      const [, , rank, speed, distance, bar, flag, points, kit, energy, gap, meter, tool] = card.children;
      const dash = p.dashUntil > time;
      const boost = dash || p.turboUntil > time;
      const hit = p.slowUntil > time;
      const done = p.finish !== null;
      const label = (el, value) => {
        if (el.textContent !== value) el.textContent = value;
      };
      label(rank, '#' + p.rank);
      const golden = p.goldUntil > time && !done;
      const eventRow = r.course[p.nextRow];
      const warning = eventRow?.event && -eventRow.z - p.distance < 105;
      const final = p.progress >= 43 && !done;
      const lead = Math.max(...r.players.map((q) => q.distance));
      card.classList.toggle('golden', golden);
      card.classList.toggle('showdown', final);
      const key = p.bot ? '' : !r.practice ? 'ใช้' : r.players.length === 2 && p.slot ? '↓ ' : 'E ';
      label(
        tool,
        done
          ? ''
          : p.item
            ? key + ITEMS[p.item]
            : p.magnetUntil > time
              ? 'แม่เหล็ก'
              : p.barrierUntil > time
                ? 'เกราะ'
                : p.rocketUntil > time
                  ? 'จรวด'
                  : '',
      );
      label(
        meter,
        done ? '' : golden ? '×2 ' + (p.goldUntil - time).toFixed(1) : '◎ ' + p.chain + '/' + GOLD_GOAL,
      );
      meter.style.setProperty('--chain', (golden ? (p.goldUntil - time) / 3 : p.chain / GOLD_GOAL) * 100 + '%');
      const ready = p.energy === 100 && !done && !dash;
      const drafting = p.draftSlot >= 0 && !done;
      const tip = p.bot
        ? 'พร้อมพุ่ง'
        : !r.practice
          ? 'กดพุ่ง!'
          : r.players.length === 2
            ? p.slot
              ? '↑ พุ่ง!'
              : 'W พุ่ง!'
            : 'SPACE พุ่ง!';
      label(
        energy,
        done
          ? ''
          : dash
            ? 'ทะลุได้!'
            : ready
              ? tip
              : (drafting ? 'จี้ท้าย ' : p.finalSprint ? '×2 ' : 'ϟ ') + p.energy + '%',
      );
      energy.style.setProperty('--energy', p.energy + '%');
      card.classList.toggle('full', ready);
      card.classList.toggle('dash', dash && !done);
      card.classList.toggle('draft', drafting);
      const cue = rivalCue(r.players, p, time);
      gap.classList.toggle('incoming', !!cue?.warning);
      label(
        gap,
        !cue
          ? ''
          : cue.warning
            ? '⚡ ' + (cue.slot + 1) + ' ไล่จี้!'
            : (cue.leading ? 'นำ ' : 'ตาม ') + (cue.slot + 1) + ' • ' + cue.gap + ' ม.',
      );
      if (cue) gap.style.color = rules.pilots[cue.slot].color;
      if (final && !cue?.warning && p.rank !== 1) {
        label(gap, 'ตามที่ 1 • ' + Math.ceil(lead - p.distance) + ' ม.');
        gap.style.color = '#ffdf6c';
      }
      kit.firstElementChild.hidden = !p.shield;
      label(kit.lastElementChild, p.sky ? '★ ' + p.stars + '/3' : 'ห่วงใหญ่ ' + p.combo + '/3');
      label(speed, (r.phase === 'countdown' ? 0 : Math.round(p.speed * 3.6)) + ' km/h');
      label(distance, Math.floor(p.distance) + ' / ' + goal + ' m');
      label(points, formatNumber(p.score) + ' PT');
      bar.style.transform = 'scaleX(' + p.distance / goal + ')';
      if (card.rank && card.rank > p.rank) card.passed = time + 0.85;
      card.rank = p.rank;
      card.classList.toggle('burst', p.burstUntil > time && !done);
      card.classList.toggle('pickup', p.kickUntil > time && !done);
      card.classList.toggle('turbo', boost && !done);
      card.classList.toggle('crash', hit && !done);
      card.classList.toggle('won', done);
      const fx = p.feedback;
      const fresh = fx && time - fx.at < 0.74;
      let text = '';
      if (done) text = 'FINISH  ' + p.finish.toFixed(3) + ' s';
      else if (time <= (p.perfect ? 1.1 : 0.65) && r.phase === 'flying')
        text = p.perfect ? 'PERFECT START!' : 'GO!';
      else if (p.shockAt)
        text = golden || p.shield || dash || p.barrierUntil > time ? 'กันช็อตได้!' : '⚡ ระวังช็อต!';
      else if (p.effect && time - p.effect.at < 0.7) text = p.effect.text;
      else if (warning) text = EVENTS[eventRow.event] + '!';
      else if (eventRow?.shortcut != null) text = '➤ ทางด่วน!';
      else if (golden) text = 'OVERDRIVE ×2';
      else if (final && p.progress < 45.5) text = 'FINAL SHOWDOWN';
      else if (fresh && fx.type === 'jackpot') text = '★ ครบ 3! พลังเต็ม';
      else if (p.skill && time - p.skill.at < 0.72 && p.skill.type !== 'dash') {
        text = { dodge: 'ฉิวเฉียด +100', pass: 'แซง! +150', break: 'ทะลุ! +150' }[p.skill.type];
      } else if (hit) text = 'ชน! ช้าลง';
      else if (p.sky && p.stars < 3 && p.distance < p.sky.down) text = 'เก็บดาว ' + p.stars + '/3';
      else if (r.course[p.nextRow]?.launch && -r.course[p.nextRow].z - p.distance < 66)
        text = '⇈ ขึ้นฟ้าล่าดาว';
      else if (dash) text = '⚡ DASH';
      else if (fresh && fx.type === 'smash') text = 'โล่พุ่ง! +200';
      else if (fresh && fx.type === 'shield') text = 'มีโล่! ชนได้ 1 ครั้ง';
      else if (fresh && fx.type === 'super') text = 'SUPER ×3  +' + fx.points;
      else if (fresh && fx.type === 'boost') text = 'ϟ BOOST!';
      else if (card.passed > time) text = 'แซงแล้ว!';
      else if (fresh && fx.type === 'ring') text = p.combo === 2 ? 'อีก 1 ห่วง!' : '+' + fx.points;
      else if (p.finalSprint) text = ready ? 'โค้งสุดท้าย!' : 'ชาร์จ ×2';
      if (final && !text) {
        text = p.rank === 1 ? 'นำอยู่!' : 'ไล่ให้ทัน!';
      }
      label(flag, text);
    }
  }

  render(r, state) {
    const { phase, remaining, seats, round, results, queue } = state;
    const vsAce = r.players.some((p) => p.ace);
    const controls = vsAce
      ? 'เอซ #2 • Space พุ่ง • E ไอเทม'
      : r.players.length === 2
        ? 'A D • W พุ่ง E ใช้ / ← → • ↑ พุ่ง ↓ ใช้'
        : '← → เลี้ยว • Space พุ่ง • E ไอเทม';
    const changed = byId('stage').dataset.phase !== phase || this.round !== round;
    this.round = round;
    byId('stage').dataset.phase = phase;
    if (phase !== 'flying' && phase !== 'countdown') {
      r.broadcast = null;
      this.broadcast(r);
    }
    byId('waiting').textContent = queue.length ? 'รอรอบถัดไป ' + queue.length + ' คน' : '';
    const biome =
      CONFIG.biomes[
        Math.min(CONFIG.biomes.length - 1, Math.floor((r.time / rules.raceDurationSec) * CONFIG.biomes.length))
      ];
    byId('location').textContent =
      phase === 'clear'
        ? 'วันเด็ก • ท่าอากาศยานตรัง'
        : (r.practice ? controls : 'รอบ ' + round) + '  /  ' + biome.name;
    const split = phase === 'countdown' || phase === 'flying';
    byId('stage').classList.toggle('split', split);
    if (phase === 'clear') {
      byId('location').textContent = 'รอบสาธิต • บอต 4 ลำ';
      return;
    }
    if (phase === 'summary') {
      if (changed) {
        const margin =
          results[1]?.finish != null ? Math.round((results[1].finish - results[0].finish) * 1000) : Infinity;
        byId('round-label').textContent =
          margin === 0
            ? 'เข้าเส้นชัยพร้อมกัน!'
            : margin <= 500
              ? 'เฉือนกันแค่ ' + (margin / 1000).toFixed(3) + ' วิ!'
              : r.practice
                ? 'รอบซ้อม'
                : 'TRANG SKY RALLY   /   รอบ ' + round;
        byId('results').classList.toggle('many', results.length > 5);
        byId('results').replaceChildren(
          ...results.map((p) => {
            const row = coloredRow(p.slot, 'line');
            row.innerHTML = '<b></b><i></i><span></span><small></small><strong></strong>';
            row.children[0].textContent = '#' + p.rank + (p.tied ? ' ร่วม' : '');
            row.children[1].textContent = p.slot + 1;
            row.children[2].textContent = p.name;
            row.children[3].textContent =
              (p.finish != null ? p.finish.toFixed(3) + ' วิ' : p.distance + ' ม.') + '  ·  ' + p.award;
            row.children[4].textContent = formatNumber(p.score);
            return row;
          }),
        );
      }
      byId('next').textContent = (queue.length ? 'เปิดรอบถัดไปใน ' : 'กลับหน้าสนามใน ') + remaining + ' วินาที';
      return;
    }
    if (split) {
      const views = cameraPilots(r.players);
      byId('location').textContent = r.practice
        ? controls
        : 'รอบ ' +
          round +
          '  /  ' +
          (views.length === 1 ? (vsAce ? 'ท้ากัปตันเอซ #2' : 'คุณ + บอต 3 ลำ') : views.length + ' นักบิน');
      byId('timer').textContent = remaining;
      if (phase === 'countdown') byId('progress').style.transform = 'scaleX(0)';
      byId('timer-label').textContent =
        phase === 'countdown' ? 'กดพุ่งตอน GO!' : remaining <= 5 ? 'FINAL DASH' : 'วินาที';
      if (changed || this.cards.length !== views.length) {
        this.makeScreens(views);
      }
      this.progress(r);
      if (phase === 'countdown')
        for (const panel of this.cards) panel.querySelector('output').textContent = remaining;
      return;
    }
    byId('count').textContent = 'พร้อมบิน ' + seats.length + ' / ' + rules.maxActivePlanes + ' คน';
    byId('timer').textContent = remaining;
    byId('timer-label').textContent = 'วินาทีก่อนปิดรับ';
    byId('lobby-tip').textContent =
      seats.length === 1 && seats[0].challenge
        ? 'ถ้ายังเล่นคนเดียว จะได้ท้ากัปตันเอซ!'
        : 'ครบ ' + rules.maxActivePlanes + ' คน เริ่มทันที • มาคนเดียวมีบอตแข่งด้วย';
    if (changed || this.readyCount !== seats.length) {
      this.readyCount = seats.length;
      const slots = rules.pilots.map((_, i) => {
        const p = seats[i],
          row = coloredRow(i, 'pilot');
        row.innerHTML = '<b></b><span></span><strong></strong>';
        row.children[0].textContent = i + 1;
        row.children[1].textContent = p ? p.name : 'รอเพื่อน';
        row.children[2].textContent = p ? 'READY' : '+';
        row.classList.toggle('empty', !p);
        return row;
      });
      byId('pilots').replaceChildren(...slots);
    }
  }

  showToast(text, durationMs = 3000) {
    const toast = this.el.toast;
    if (!toast) return;
    toast.textContent = text;
    toast.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    if (durationMs > 0) {
      this._toastTimer = setTimeout(() => toast.classList.add('hidden'), durationMs);
    }
  }

  launchConfetti(count = 48) {
    const container = this.el.confetti;
    if (!container) return;
    const colors = CONFIG.theme.buntingColors;
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece';
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[i % colors.length];
      piece.style.animationDuration = `${1.9 + Math.random() * 1.5}s`;
      piece.style.animationDelay = `${Math.random() * 0.4}s`;
      container.appendChild(piece);
      setTimeout(() => piece.remove(), 3800);
    }
  }
}
