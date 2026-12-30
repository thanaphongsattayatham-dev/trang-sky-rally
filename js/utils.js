/**
 * ยูทิลิตี้พื้นฐาน: Sanitize ชื่อ, กรองคำหยาบไทย-อังกฤษ, Format ตัวเลข, Math helpers
 */

import { CONFIG } from './config.js';

/**
 * ตัด HTML/Script และอักขระควบคุมอันตรายออก (ป้องกัน XSS)
 */
export function stripHtml(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/[<>"'`&;\\]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}

/**
 * ตรวจหาคำหยาบไทย-อังกฤษ (รองรับการแทรกช่องว่างหรือจุดคั่นเพื่อเลี่ยงฟิลเตอร์)
 */
export function containsProfanity(text) {
  if (!text || typeof text !== 'string') return false;
  const normalized = text.toLowerCase().replace(/[\s._\-*0-9]+/g, '');
  const spaced = text.toLowerCase();

  for (const word of CONFIG.player.profanityList) {
    const cleanWord = word.toLowerCase();
    if (!cleanWord) continue;
    if (spaced.includes(cleanWord) || normalized.includes(cleanWord)) {
      return true;
    }
  }
  return false;
}

/**
 * ทำความสะอาดชื่อนักบิน: ตัด HTML, จำกัดความยาว, กรองคำหยาบ
 * หากว่างหรือติดฟิลเตอร์จะคืนค่า fallbackName ("นักบินน้อย")
 */
export function sanitizeName(raw) {
  const cleaned = stripHtml(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return CONFIG.player.fallbackName;

  // ตัดความยาวตาม Array.from เพื่อไม่ให้ตัดกลางสระ/อีโมจิพัง
  const chars = Array.from(cleaned);
  const sliced = chars.slice(0, CONFIG.player.maxNameLength).join('').trim();

  if (!sliced || containsProfanity(sliced)) {
    return CONFIG.player.fallbackName;
  }
  return sliced;
}

/**
 * จัดรูปแบบตัวเลขคั่นหลักพัน เช่น 1420 -> "1,420"
 */
export function formatNumber(value) {
  const num = Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0;
  return num.toLocaleString('en-US');
}

/**
 * จัดรูปแบบระยะทาง เช่น 1420 -> "1,420 m"
 */
export function formatDistance(meters, unit = 'm') {
  return `${formatNumber(Math.max(0, meters))} ${unit}`;
}

/**
 * จำกัดค่าให้อยู่ในช่วง [min, max]
 */
export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Linear interpolation ระหว่าง a และ b
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * สุ่มเลขทศนิยมในช่วง [min, max)
 */
export function randRange(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * สุ่มเลขจำนวนเต็มในช่วง [min, max] (inclusive)
 */
export function randInt(min, max) {
  return Math.floor(randRange(min, max + 1));
}

/**
 * เลือกสมาชิกสุ่ม 1 ตัวจากอาเรย์
 */
export function pickRandom(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * สร้าง ID เฉพาะตัวแบบสั้น
 */
export function generateId(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * อ่านค่า Query String จาก URL ปัจจุบัน
 */
export function getQueryParam(key) {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get(key);
  } catch {
    return null;
  }
}

/**
 * สั่งสั่นมือถือแบบปลอดภัย (ไม่ Error บน iOS Safari หรือ Desktop)
 */
export function safeVibrate(pattern = 40) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (navigator.userActivation?.hasBeenActive === false) return;
      navigator.vibrate(pattern);
    }
  } catch {
    // ข้ามอย่างเงียบๆ หากเบราว์เซอร์ไม่รองรับ
  }
}

