/**
 * 3D Origami Paper Airplane Model Factory (All 6 Blueprint Designs)
 * สร้างโมเดลเครื่องบินกระดาษ 3 มิติตรงตามแบบแปลนทั้ง 6 รุ่น พร้อมรอยพับคมชัด,
 * UV Mapping สำหรับลายที่เด็กระบายเอง, และจุดปลายปีก (wingtips) สำหรับเส้นลม Contrail
 *
 * Coordinate System:
 *   Forward (Nose) = -Z
 *   Tail           = +Z
 *   Right Wing     = +X
 *   Up             = +Y
 */

import * as THREE from 'three';
import { getPlaneColor, getSticker } from './config.js';

/**
 * เพิ่มสามเหลี่ยมสองด้าน (หรือหนึ่งด้าน + DoubleSide) พร้อม planar top-down UV
 * ช่วง X [-2.0..2.0] -> u [0..1], ช่วง Z [-1.9..1.7] -> v [1..0]
 */
function addTri(positions, uvs, a, b, c) {
  const pts = [a, b, c];
  for (const p of pts) {
    positions.push(p[0], p[1], p[2]);
    const u = THREE.MathUtils.clamp((p[0] + 2.0) / 4.0, 0.01, 0.99);
    const v = THREE.MathUtils.clamp(1.0 - (p[2] + 1.9) / 3.6, 0.01, 0.99);
    uvs.push(u, v);
  }
}

function addQuad(positions, uvs, a, b, c, d) {
  addTri(positions, uvs, a, b, c);
  addTri(positions, uvs, a, c, d);
}

/**
 * Mirror จุดซ้าย-ขวาอัตโนมัติ (side = +1 ขวา, -1 ซ้าย)
 */
function mPt(p, side) {
  return [p[0] * side, p[1], p[2]];
}

function addMirroredQuad(positions, uvs, a, b, c, d) {
  addQuad(positions, uvs, mPt(a, 1), mPt(b, 1), mPt(c, 1), mPt(d, 1));
  // Reverse winding for mirrored side so outward normals stay consistent
  addQuad(positions, uvs, mPt(a, -1), mPt(d, -1), mPt(c, -1), mPt(b, -1));
}

function addMirroredTri(positions, uvs, a, b, c) {
  addTri(positions, uvs, mPt(a, 1), mPt(b, 1), mPt(c, 1));
  addTri(positions, uvs, mPt(a, -1), mPt(c, -1), mPt(b, -1));
}

/**
 * สร้าง BufferGeometry สำหรับแต่ละรุ่น (6 รุ่นตามภาพแบบแปลน)
 */
function buildModelGeometry(modelId) {
  const pos = [];
  const uv = [];
  let wingtips = [
    new THREE.Vector3(-1.8, 0.45, 1.15),
    new THREE.Vector3(1.8, 0.45, 1.15),
  ];

  if (modelId === 'glider-hawk') {
    // 1. เหยี่ยวร่อนไกล (Blunt-nose wide swept winglet glider)
    // จมูกตัด + สันกลาง + ไหล่ปีกยก + ปีกกว้าง + ปลายปีกกระดกสูง + กระดูกงูลึก
    const noseL = [0.02, -0.08, -1.52];
    const noseOuter = [0.16, -0.05, -1.48];
    const midSpine = [0.03, 0.14, -0.25];
    const tailSpine = [0.03, 0.10, 1.38];
    const shoulder = [0.54, 0.18, 0.18];
    const shoulderRear = [0.46, 0.06, 1.25];
    const wingRootF = [0.22, 0.04, -0.95];
    const wingTipF = [1.72, 0.16, 0.88];
    const wingTipR = [1.56, 0.12, 1.32];
    const wingletTopF = [1.96, 0.72, 1.06];
    const wingletTopR = [1.80, 0.68, 1.46];
    const keelNose = [0.01, -0.24, -1.36];
    const keelDeep = [0.01, -0.58, 0.30];
    const keelTail = [0.01, -0.44, 1.32];

    // หัวตัดและลำตัวบน
    addMirroredQuad(pos, uv, noseL, noseOuter, wingRootF, midSpine);
    addMirroredQuad(pos, uv, midSpine, wingRootF, shoulder, tailSpine);
    addMirroredTri(pos, uv, tailSpine, shoulder, shoulderRear);
    // หน้าตัดหัวป้าน
    addQuad(pos, uv, [-0.16, -0.05, -1.48], [0.16, -0.05, -1.48], [0.12, -0.22, -1.36], [-0.12, -0.22, -1.36]);
    // ปีกหลักกว้าง
    addMirroredQuad(pos, uv, wingRootF, wingTipF, wingTipR, shoulderRear);
    addMirroredTri(pos, uv, wingRootF, shoulder, shoulderRear);
    // ปลายปีกกระดก (Winglets)
    addMirroredQuad(pos, uv, wingTipF, wingletTopF, wingletTopR, wingTipR);
    // กระดูกงูใต้ท้อง (Ventral Keel)
    addMirroredQuad(pos, uv, noseL, midSpine, keelDeep, keelNose);
    addMirroredQuad(pos, uv, midSpine, tailSpine, keelTail, keelDeep);

    wingtips = [
      new THREE.Vector3(-1.86, 0.68, 1.38),
      new THREE.Vector3(1.86, 0.68, 1.38),
    ];
  } else if (modelId === 'canard-viper' || modelId === 'twin-tail-falcon') {
    // 2. ไวเปอร์ปีกหน้า & 3. ฟอลคอนหางคู่ (Sharp nose + Front Canards + Swept Wings + Winglets)
    const nose = [0.0, -0.08, -1.72];
    const noseSide = [0.16, 0.02, -0.82];
    const midSpine = [0.03, 0.16, -0.18];
    const tailSpine = [0.03, 0.10, 1.40];
    const shoulder = [0.48, 0.18, 0.25];
    const shoulderRear = [0.44, 0.06, 1.34];
    const wingTipF = [1.78, 0.14, 0.96];
    const wingTipR = [1.62, 0.10, 1.38];
    const wingletTopF = [2.00, 0.74, 1.12];
    const wingletTopR = [1.84, 0.70, 1.50];
    const keelNose = [0.01, -0.18, -1.25];
    const keelDeep = [0.01, -0.58, 0.22];
    const keelTail = [0.01, -0.44, 1.34];

    // ลำตัวหัวแหลมเพรียว
    addMirroredTri(pos, uv, nose, noseSide, midSpine);
    addMirroredQuad(pos, uv, midSpine, noseSide, shoulder, tailSpine);
    addMirroredTri(pos, uv, tailSpine, shoulder, shoulderRear);

    // ปีกหน้า Canards (เอกลักษณ์ชัดตามภาพ 2 & 3!)
    const canRootF = [0.09, -0.02, -1.22];
    const canRootR = [0.19, 0.00, -0.78];
    const canTipF = [0.64, -0.04, -0.94];
    const canTipR = [0.58, -0.04, -0.72];
    addMirroredQuad(pos, uv, canRootF, canTipF, canTipR, canRootR);

    // ปีกหลักกว้าง
    addMirroredQuad(pos, uv, noseSide, wingTipF, wingTipR, shoulderRear);
    // ปลายปีกกระดกสูง (Winglets)
    addMirroredQuad(pos, uv, wingTipF, wingletTopF, wingletTopR, wingTipR);
    // กระดูกงูใต้ท้อง
    addMirroredTri(pos, uv, nose, midSpine, keelNose);
    addMirroredQuad(pos, uv, keelNose, midSpine, tailSpine, keelDeep);
    addMirroredTri(pos, uv, tailSpine, keelTail, keelDeep);

    if (modelId === 'twin-tail-falcon') {
      // 3. หางเสือคู่ (Twin Vertical Stabilizers — เอกลักษณ์ภาพ 3!)
      const finBaseF = [0.24, 0.11, 0.45];
      const finBaseR = [0.30, 0.07, 1.36];
      const finTopF = [0.46, 0.76, 0.92];
      const finTopR = [0.50, 0.72, 1.48];
      addMirroredQuad(pos, uv, finBaseF, finTopF, finTopR, finBaseR);
    }

    wingtips = [
      new THREE.Vector3(-1.90, 0.70, 1.42),
      new THREE.Vector3(1.90, 0.70, 1.42),
    ];
  } else if (modelId === 'supersonic-dart') {
    // 4. ลูกศรซูเปอร์โซนิก (Sleek classic sharp dart with small crisp winglets — ภาพ 4)
    const nose = [0.0, 0.02, -1.82];
    const spineMid = [0.03, 0.10, -0.45];
    const spineRear = [0.03, 0.08, 1.18];
    const wingMid = [0.55, 0.07, -0.22];
    const wingTipF = [1.46, 0.14, 0.94];
    const wingTipR = [1.34, 0.12, 1.36];
    const wingletTopF = [1.62, 0.36, 1.04];
    const wingletTopR = [1.50, 0.34, 1.42];
    const keelFront = [0.01, -0.48, 0.10];
    const keelRear = [0.01, -0.42, 1.14];

    // ปีกสามเหลี่ยมเพรียวลม
    addMirroredTri(pos, uv, nose, wingMid, spineMid);
    addMirroredQuad(pos, uv, spineMid, wingMid, wingTipF, spineRear);
    addMirroredTri(pos, uv, spineRear, wingTipF, wingTipR);
    // ปลายปีกกระดกเล็กคมกริบ
    addMirroredQuad(pos, uv, wingTipF, wingletTopF, wingletTopR, wingTipR);
    // กระดูกงูแหลม
    addMirroredTri(pos, uv, nose, spineMid, keelFront);
    addMirroredQuad(pos, uv, keelFront, spineMid, spineRear, keelRear);

    wingtips = [
      new THREE.Vector3(-1.54, 0.34, 1.38),
      new THREE.Vector3(1.54, 0.34, 1.38),
    ];
  } else if (modelId === 'stealth-bomber') {
    // 5. สเตลท์ปีกเพชร (Blunt-nose broad faceted glider with downward beveled tips — ภาพ 5)
    const noseL = [0.02, -0.02, -1.52];
    const noseOuter = [0.22, -0.02, -1.50];
    const spineMid = [0.04, 0.12, -0.18];
    const spineRear = [0.04, 0.10, 1.24];
    const creaseOut = [1.22, 0.18, 0.72];
    const creaseRear = [1.14, 0.16, 1.32];
    const tipBevelF = [1.56, 0.04, 0.88];
    const tipBevelR = [1.44, 0.02, 1.36];
    const keelNose = [0.01, -0.22, -1.36];
    const keelMid = [0.01, -0.52, -0.12];
    const keelRear = [0.01, -0.46, 1.20];

    // หน้าตัดหัวป้านแข็งแรง
    addQuad(pos, uv, [-0.22, -0.02, -1.50], [0.22, -0.02, -1.50], [0.16, -0.20, -1.36], [-0.16, -0.20, -1.36]);
    // ปีกด้านในยกมุม
    addMirroredQuad(pos, uv, noseL, noseOuter, creaseOut, spineMid);
    addMirroredQuad(pos, uv, spineMid, creaseOut, creaseRear, spineRear);
    // ขอบปีกด้านนอกพับเฉียงลง (faceted bevel ตามภาพ 5)
    addMirroredQuad(pos, uv, creaseOut, tipBevelF, tipBevelR, creaseRear);
    // กระดูกงูใต้ท้อง
    addMirroredQuad(pos, uv, noseL, spineMid, keelMid, keelNose);
    addMirroredQuad(pos, uv, spineMid, spineRear, keelRear, keelMid);

    wingtips = [
      new THREE.Vector3(-1.48, 0.04, 1.32),
      new THREE.Vector3(1.48, 0.04, 1.32),
    ];
  } else {
    // 6. ไบเพลนปีกสองชั้น (sky-biplane — Sharp nose + Canards + Dual Stacked Wings + Struts + Winglets — ภาพ 6!)
    const nose = [0.0, -0.06, -1.72];
    const noseSide = [0.18, 0.06, -0.82];
    const midSpine = [0.03, 0.22, -0.16];
    const tailSpine = [0.03, 0.16, 1.40];
    const shoulderRear = [0.46, 0.14, 1.32];
    // ปีกบน
    const upTipF = [1.80, 0.24, 0.94];
    const upTipR = [1.62, 0.20, 1.38];
    const wingletTopF = [2.02, 0.82, 1.10];
    const wingletTopR = [1.84, 0.78, 1.48];
    // ปีกล่าง (Biplane Lower Wing)
    const lowRootF = [0.14, -0.34, -0.58];
    const lowRootR = [0.20, -0.32, 0.72];
    const lowTipF = [1.46, -0.24, 0.42];
    const lowTipR = [1.34, -0.24, 0.96];
    // เสาค้ำปีกสองชั้น (Interplane Struts)
    const strutBotF = [1.02, -0.27, 0.26];
    const strutBotR = [1.02, -0.26, 0.56];
    const strutTopF = [1.10, 0.18, 0.34];
    const strutTopR = [1.10, 0.17, 0.64];
    // กระดูกงู
    const keelNose = [0.01, -0.24, -1.24];
    const keelDeep = [0.01, -0.60, 0.20];
    const keelTail = [0.01, -0.46, 1.34];

    // ลำตัวและปีกบน
    addMirroredTri(pos, uv, nose, noseSide, midSpine);
    addMirroredQuad(pos, uv, midSpine, noseSide, upTipF, tailSpine);
    addMirroredTri(pos, uv, tailSpine, upTipF, upTipR);
    addMirroredQuad(pos, uv, upTipF, wingletTopF, wingletTopR, upTipR);

    // ปีกหน้า Canards
    addMirroredQuad(pos, uv, [0.09, -0.02, -1.22], [0.62, -0.04, -0.94], [0.56, -0.04, -0.72], [0.18, 0.00, -0.78]);

    // ปีกล่าง (Lower Wing)
    addMirroredQuad(pos, uv, lowRootF, lowTipF, lowTipR, lowRootR);
    // เสาค้ำระหว่างปีกบนและล่าง (Struts)
    addMirroredQuad(pos, uv, strutBotF, strutTopF, strutTopR, strutBotR);
    // หางย่อยด้านหลังล่าง
    addMirroredQuad(pos, uv, [0.14, -0.14, 0.85], [0.66, -0.12, 1.12], [0.60, -0.12, 1.36], [0.14, -0.14, 1.32]);

    // กระดูกงูกลาง
    addMirroredTri(pos, uv, nose, midSpine, keelNose);
    addMirroredQuad(pos, uv, keelNose, midSpine, tailSpine, keelDeep);
    addMirroredTri(pos, uv, tailSpine, keelTail, keelDeep);

    wingtips = [
      new THREE.Vector3(-1.90, 0.78, 1.40),
      new THREE.Vector3(1.90, 0.78, 1.40),
    ];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return { geometry: geo, wingtips };
}

// Cache geometries by modelId so we never rebuild per frame
const _geometryCache = new Map();

export function getPlaneModelGeometry(modelId) {
  const key = modelId || 'glider-hawk';
  if (!_geometryCache.has(key)) {
    _geometryCache.set(key, buildModelGeometry(key));
  }
  return _geometryCache.get(key);
}

/**
 * วาดลวดลาย + สีพื้น + ชื่อนักบิน ลงบน Canvas 512x512 สำหรับเป็น Texture กระดาษโอริกามิ
 */
export function drawPaperPatternToCanvas(canvas, {
  colorId = 'white',
  patternId = 'solid',
  stickerId = null,
  pilotName = '',
} = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const palette = getPlaneColor(colorId);

  // 1. พื้นกระดาษพร้อมไล่เฉดนุ่มและลายเส้นใยกระดาษบางๆ
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, palette.wingLight);
  bg.addColorStop(0.5, palette.primary);
  bg.addColorStop(1, palette.secondary);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle paper grain lines
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1;
  for (let y = 0; y < H; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  // 2. ลวดลายตาม patternId
  ctx.save();
  if (patternId === 'stripes') {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(W * 0.45, 0, W * 0.035, H);
    ctx.fillRect(W * 0.515, 0, W * 0.035, H);
    ctx.fillStyle = 'rgba(255,205,40,0.85)';
    ctx.fillRect(W * 0.16, H * 0.55, W * 0.14, H * 0.06);
    ctx.fillRect(W * 0.70, H * 0.55, W * 0.14, H * 0.06);
  } else if (patternId === 'lightning') {
    ctx.fillStyle = '#FFE047';
    const drawBolt = (cx, cy, s) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 50 * s);
      ctx.lineTo(cx - 26 * s, cy + 5 * s);
      ctx.lineTo(cx - 2 * s, cy + 5 * s);
      ctx.lineTo(cx - 18 * s, cy + 54 * s);
      ctx.lineTo(cx + 28 * s, cy - 6 * s);
      ctx.lineTo(cx + 4 * s, cy - 6 * s);
      ctx.closePath();
      ctx.fill();
    };
    drawBolt(W * 0.25, H * 0.65, 1.1);
    drawBolt(W * 0.75, H * 0.65, 1.1);
    drawBolt(W * 0.5, H * 0.3, 0.75);
  } else if (patternId === 'stars') {
    ctx.fillStyle = 'rgba(255,244,180,0.92)';
    const pts = [
      [0.22, 0.58, 22], [0.78, 0.58, 22],
      [0.32, 0.76, 16], [0.68, 0.76, 16],
      [0.14, 0.78, 14], [0.86, 0.78, 14],
      [0.50, 0.34, 18], [0.38, 0.48, 12], [0.62, 0.48, 12],
    ];
    for (const [rx, ry, r] of pts) {
      drawStar(ctx, W * rx, H * ry, 5, r, r * 0.45);
    }
  } else if (patternId === 'rainbow') {
    const bands = ['#FF4D5A', '#FF9F1C', '#FFE047', '#2ED173', '#2B8CFF', '#9B51E0'];
    const bandH = H * 0.048;
    bands.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.88;
      ctx.fillRect(0, H * 0.54 + i * bandH, W, bandH);
    });
  } else if (patternId === 'dots') {
    const dotColors = ['#FFFFFF', '#FFE047', '#38BDF8', '#FF80B5'];
    for (let i = 0; i < 28; i++) {
      const gx = ((i * 73) % 90 + 5) / 100;
      const gy = ((i * 41) % 80 + 12) / 100;
      ctx.fillStyle = dotColors[i % dotColors.length];
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.arc(W * gx, H * gy, 11 + (i % 4) * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 3. รอยพับตรงกลาง subtle crease line
  ctx.save();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W * 0.5, 0);
  ctx.lineTo(W * 0.5, H);
  ctx.stroke();
  ctx.restore();

  // 4. สติกเกอร์บนปีกซ้าย-ขวา (ถ้ากำหนดแบบอัตโนมัติ)
  if (stickerId) {
    const st = getSticker(stickerId);
    ctx.save();
    ctx.font = '56px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.icon, W * 0.25, H * 0.72);
    ctx.fillText(st.icon, W * 0.75, H * 0.72);
    ctx.restore();
  }

  // 5. ชื่อนักบินบนปีก
  if (pilotName && pilotName.trim()) {
    ctx.save();
    ctx.fillStyle = palette.text;
    ctx.globalAlpha = 0.85;
    ctx.font = '800 28px Prompt, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(W * 0.74, H * 0.58);
    ctx.rotate(0.28);
    ctx.fillText(pilotName.slice(0, 12), 0, 0);
    ctx.restore();
  }
}

function drawStar(ctx, cx, cy, spikes, outerR, innerR) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * สร้าง Group โมเดลเครื่องบินกระดาษ 3D พร้อมใช้งาน (รองรับทั้ง TV และ Mobile Studio)
 */
export function createPaperPlaneMesh({
  modelId = 'glider-hawk',
  colorId = 'white',
  patternId = 'solid',
  stickerId = null,
  pilotName = '',
  texture = null,
  textureUrl = null,
  castShadow = true,
} = {}) {
  const { geometry, wingtips } = getPlaneModelGeometry(modelId);
  const group = new THREE.Group();

  let mapTex = texture;
  if (!mapTex) {
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 512;
    texCanvas.height = 512;
    drawPaperPatternToCanvas(texCanvas, { colorId, patternId, stickerId, pilotName });
    mapTex = new THREE.CanvasTexture(texCanvas);
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.anisotropy = 4;
  }

  const material = new THREE.MeshStandardMaterial({
    map: mapTex,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
    flatShading: true,
  });

  // ถ้ามี dataURL ลายที่เด็กระบายเองจากมือถือ ให้โหลดมาทับแบบ async ทันที
  if (textureUrl && typeof textureUrl === 'string' && textureUrl.startsWith('data:image/')) {
    const img = new Image();
    img.onload = () => {
      if (group.userData.disposed) return;
      const customTex = new THREE.Texture(img);
      customTex.colorSpace = THREE.SRGBColorSpace;
      customTex.anisotropy = 4;
      customTex.needsUpdate = true;
      if (!texture) material.map.dispose();
      material.map = customTex;
      material.needsUpdate = true;
    };
    img.src = textureUrl;
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.name = 'paper-plane-body';
  group.add(mesh);

  // ขอบเส้นพับบางๆ สไตล์ Origami Blueprint (ดูแพงและคมมากเวลาบิน!)
  const edgesGeo = new THREE.EdgesGeometry(geometry, 18);
  const edgesMat = new THREE.LineBasicMaterial({
    color: 0x1e293b,
    transparent: true,
    opacity: 0.28,
  });
  const edges = new THREE.LineSegments(edgesGeo, edgesMat);
  edges.name = 'paper-plane-creases';
  group.add(edges);

  group.userData = {
    modelId,
    wingtips,
    bodyMesh: mesh,
    material,
    edgesGeo,
    edgesMat,
  };

  return group;
}

