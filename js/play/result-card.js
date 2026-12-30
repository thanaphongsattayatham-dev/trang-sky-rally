/**
 * Result Certificate Card Generator (Canvas -> Downloadable PNG)
 * สร้างการ์ดใบประกาศที่ระลึกงานวันเด็ก ท่าอากาศยานตรัง ขนาด 1080x1350px
 */

import { CONFIG, getPlaneColor, getPlaneModel, getSticker } from '../config.js';
import { formatDistance, formatNumber } from '../utils.js';

/**
 * สร้างภาพ Canvas ใบประกาศและคืนค่าเป็น Data URL (PNG)
 */
export function renderResultCardCanvas(result) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const palette = getPlaneColor(result?.color);
  const model = getPlaneModel(result?.modelId);
  const sticker = getSticker(result?.sticker);
  const pilotName = result?.name || CONFIG.player.fallbackName;
  const scoreText = `${formatNumber(Math.round(result?.score ?? 0))} คะแนน`;
  const distanceText = formatDistance(result?.distance || 0);
  const rings = result?.rings ?? result?.stars ?? 0;
  const rankText = result?.rank ? `อันดับ #${result.rank}${result.tied ? ' ร่วม' : ''} ของรอบนี้` : 'นักบินยอดเยี่ยม!';

  // 1. พื้นหลังท้องฟ้าไล่สี
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#4DB8FF');
  sky.addColorStop(0.6, '#9BE0FF');
  sky.addColorStop(1, '#E2F7FF');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // 2. ธงราวหลากสีด้านบน
  const buntingColors = CONFIG.theme.buntingColors;
  const flagCount = 12;
  const flagW = W / flagCount;
  for (let i = 0; i < flagCount; i++) {
    ctx.fillStyle = buntingColors[i % buntingColors.length];
    ctx.beginPath();
    ctx.moveTo(i * flagW, 0);
    ctx.lineTo((i + 1) * flagW, 0);
    ctx.lineTo((i + 0.5) * flagW, 66);
    ctx.closePath();
    ctx.fill();
  }

  // 3. การ์ดใบประกาศกลางภาพ
  ctx.save();
  ctx.shadowColor = 'rgba(16, 73, 138, 0.22)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(72, 110, W - 144, H - 220, 48);
  ctx.fill();
  ctx.restore();

  // กรอบเส้นประน่ารักด้านใน
  ctx.strokeStyle = '#B8E2FF';
  ctx.lineWidth = 6;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.roundRect(102, 140, W - 204, H - 280, 36);
  ctx.stroke();
  ctx.setLineDash([]);

  // 4. หัวใบประกาศ
  ctx.fillStyle = '#10498A';
  ctx.font = '800 44px Prompt, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(CONFIG.event.title, W / 2, 232);

  ctx.fillStyle = '#FF6B2B';
  ctx.font = '800 26px Prompt, sans-serif';
  ctx.fillText('PAPER PLANE WORLD CHAMPIONSHIP', W / 2, 278);

  // ป้ายริบบิ้น Certificate
  ctx.fillStyle = result?.isNewRecord ? '#FFC928' : '#E2F4FF';
  ctx.beginPath();
  ctx.roundRect(W / 2 - 240, 310, 480, 58, 29);
  ctx.fill();
  ctx.fillStyle = result?.isNewRecord ? '#4A2E00' : '#10498A';
  ctx.font = '800 28px Prompt, sans-serif';
  ctx.fillText(
    result?.isNewRecord ? '🏆 ประกาศนียบัตรสถิติใหม่!' : '✈️ ใบประกาศนักบินน้อย',
    W / 2,
    349
  );

  // 5. วาดเครื่องบินกระดาษสีเดียวกับที่น้องแต่ง
  ctx.save();
  ctx.translate(W / 2, 505);
  ctx.scale(1.85, 1.85);

  ctx.fillStyle = palette.primary;
  ctx.strokeStyle = '#153152';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(95, -24);
  ctx.lineTo(-90, 4);
  ctx.lineTo(-22, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.secondary;
  ctx.beginPath();
  ctx.moveTo(95, -24);
  ctx.lineTo(-22, 16);
  ctx.lineTo(-8, 48);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.wingLight;
  ctx.beginPath();
  ctx.moveTo(95, -24);
  ctx.lineTo(-8, 48);
  ctx.lineTo(52, 32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.font = '700 26px Prompt, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sticker.icon, 24, 6);
  ctx.restore();

  // 6. ชื่อนักบิน
  ctx.fillStyle = '#6C89AA';
  ctx.font = '700 28px Prompt, sans-serif';
  ctx.fillText('ขอมอบให้แด่ยอดนักบิน', W / 2, 660);

  ctx.fillStyle = '#10498A';
  ctx.font = '800 68px Prompt, sans-serif';
  ctx.fillText(pilotName, W / 2, 742);

  // 7. กล่องสถิติระยะทาง + ดาว
  ctx.fillStyle = '#F0F8FF';
  ctx.strokeStyle = '#CBE7FF';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(160, 795, W - 320, 210, 32);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FF6B2B';
  ctx.font = '800 72px Prompt, sans-serif';
  ctx.fillText(scoreText, W / 2, 882);

  ctx.fillStyle = '#10498A';
  ctx.font = '700 28px Prompt, sans-serif';
  ctx.fillText(`📏 ${distanceText}  •  ⭕ ${rings} ห่วง  •  ${model.name}`, W / 2, 945);
  ctx.font = '700 26px Prompt, sans-serif';
  ctx.fillStyle = '#E08E00';
  ctx.fillText(`🏅 ${rankText}`, W / 2, 985);
  if (result?.award) ctx.fillText(result.award, W / 2, 1030);

  // 8. เครดิตงานและปี
  ctx.fillStyle = '#6C89AA';
  ctx.font = '600 26px Prompt, sans-serif';
  ctx.fillText(CONFIG.event.footerCredit, W / 2, 1110);

  ctx.fillStyle = '#94AECB';
  ctx.font = '600 22px Prompt, sans-serif';
  ctx.fillText(`${CONFIG.event.airportName} • ${CONFIG.event.year}`, W / 2, 1152);

  return canvas;
}

/**
 * ดาวน์โหลดการ์ดใบประกาศเป็นไฟล์ PNG
 */
export function downloadResultCard(result) {
  const canvas = renderResultCardCanvas(result);
  const dataUrl = canvas.toDataURL('image/png');
  const safeName = (result?.name || 'pilot').replace(/[^a-zA-Z0-9ก-๙_-]/g, '');
  const points = Math.round(result?.score ?? 0);

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `paper-plane-${safeName || 'pilot'}-${points}pts.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();

  return dataUrl;
}

