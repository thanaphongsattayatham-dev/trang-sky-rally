/**
 * Mobile 3D Origami Studio (4-Step Flow)
 * 1. 'select'   — โชว์หมุนโมเดล 3D ทั้ง 6 แบบตามแปลน (เลือกแบบก่อนพับ!)
 * 2. 'fold'     — แผ่นกระดาษ 3D พับง่ายได้ฟีล 3 ขั้น (พับครึ่ง -> พับหัว -> ขึ้นรูปเป็นโมเดลที่เลือกพร้อมประกายดาว!)
 * 3. 'decorate' — ตกแต่งจรวด 3D รุ่นที่เลือก: เปลี่ยนสีกระดาษ, ลวดลาย, ระบายสีด้วยนิ้วตรงบนปีก 3D, แปะสติกเกอร์, หมุนดูรอบตัว
 * 4. 'launch'   — โชว์จรวดพร้อมบิน + เอียงตามแรงปัด + แอนิเมชันพุ่งขึ้นจอ TV!
 */

import * as THREE from 'three';
import { CONFIG, getSticker } from '../config.js';
import { clamp, lerp } from '../utils.js';
import {
  createPaperPlaneMesh,
  drawPaperPatternToCanvas,
} from '../plane-models.js';

export const FOLD_STEPS = [
  {
    step: 0,
    title: 'ขั้นที่ 1/3: พับครึ่งรีดรอยกลาง',
    hint: 'ปัดนิ้วไปทางซ้าย หรือแตะปุ่มพับด้านล่าง',
    arrow: '👈',
  },
  {
    step: 1,
    title: 'ขั้นที่ 2/3: พับมุมบนเป็นหัวจรวด',
    hint: 'ปัดนิ้วลงเข้าตรงกลาง เพื่อให้หัวจรวดแหลมคม',
    arrow: '👇',
  },
  {
    step: 2,
    title: 'ขั้นที่ 3/3: พับปีก & ขึ้นรูปตามแบบที่เลือก!',
    hint: 'ปัดขึ้น (หรือแตะปุ่ม) เพื่อกางปีกเป็นจรวด 3D!',
    arrow: '✨',
  },
];

const TEX_SIZE = 512;

export class PaperFold3D {
  constructor({ canvas, onFoldSnap, onFoldStepChange, onDecorate } = {}) {
    this.canvas = canvas;
    this.onFoldSnap = onFoldSnap;
    this.onFoldStepChange = onFoldStepChange;
    this.onDecorate = onDecorate;

    this.mode = 'select'; // 'select' | 'fold' | 'decorate' | 'launch'
    this.modelId = CONFIG.planeModels[0].id;
    this.colorId = 'white';
    this.patternId = 'solid';
    this.pilotName = '';
    this.paintColor = CONFIG.paintColors[0];
    this.stickerId = CONFIG.stickers[0].id;
    this.tool = 'rotate'; // 'rotate' | 'paint' | 'sticker'

    // Folding state (0 -> 3)
    this.foldStep = 0;
    this._foldAngles = [0, 0, 0];
    this._targetAngles = [0, 0, 0];
    this._isAutoFolding = false;
    this._popAnim = 0;

    // Orbit / Launch animation state
    this._orbitYaw = 0.55;
    this._orbitPitch = 0.28;
    this._previewTilt = 0;
    this._launchAnim = 0;
    this._isLaunching = false;
    this._pointerDown = false;
    this._lastPointer = { x: 0, y: 0 };
    this._dragAccum = 0;

    // Paint layer (separate transparent canvas composited on top of base pattern)
    this._paintLayer = document.createElement('canvas');
    this._paintLayer.width = TEX_SIZE;
    this._paintLayer.height = TEX_SIZE;
    this._paintCtx = this._paintLayer.getContext('2d');

    this._composedCanvas = document.createElement('canvas');
    this._composedCanvas.width = TEX_SIZE;
    this._composedCanvas.height = TEX_SIZE;
    this._composedCtx = this._composedCanvas.getContext('2d');

    this._planeTexture = new THREE.CanvasTexture(this._composedCanvas);
    this._planeTexture.colorSpace = THREE.SRGBColorSpace;
    this._planeTexture.anisotropy = 4;

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._lastPaintUv = null;
    this._time = 0;
    this._paused = false;
    this._sparkles = [];

    this._initThree();
    this._initPaperRig();
    this._initSparkles();
    this._rebuildPlaneModel();
    this._composeTexture();
    this._bindPointerEvents();

    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.canvas.parentElement || this.canvas);
    this.resize();
    this._startLoop();
  }

  _initThree() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(40, 1.4, 0.1, 60);
    this.camera.position.set(0, 2.3, 5.4);
    this.camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xdff4ff, 0x6b88b0, 1.35);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff7e6, 1.9);
    key.position.set(4, 7, 5);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x7cc4ff, 0.85);
    rim.position.set(-5, 3, -4);
    this.scene.add(rim);

    // Subtle glowing pedestal ring
    const ringGeo = new THREE.RingGeometry(1.55, 1.72, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    this._pedestalRing = new THREE.Mesh(ringGeo, ringMat);
    this._pedestalRing.rotation.x = -Math.PI / 2;
    this._pedestalRing.position.y = -0.95;
    this.scene.add(this._pedestalRing);

    this._planeRoot = new THREE.Group();
    this.scene.add(this._planeRoot);
  }

  /**
   * สร้างแผ่นกระดาษ 3D แบบพับง่าย 3 ขั้นตอน (ได้ฟีลพับสนุกๆ ไม่ซับซ้อน)
   */
  _initPaperRig() {
    this._paperGroup = new THREE.Group();
    this._paperGroup.visible = false;
    this.scene.add(this._paperGroup);

    const paperMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.65,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const backTintMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });

    // Left Half pivot (x = 0)
    this._leftPivot = new THREE.Group();
    const leftMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.6), paperMat);
    leftMesh.position.set(-0.575, 0, 0);
    this._leftPivot.add(leftMesh);

    // Right Half pivot (x = 0)
    this._rightPivot = new THREE.Group();
    const rightMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.6), paperMat);
    rightMesh.position.set(0.575, 0, 0);
    this._rightPivot.add(rightMesh);

    // Corner flaps (Step 2 visual fold-in triangles)
    const triLGeo = new THREE.BufferGeometry();
    triLGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0,
      -1.15, 0, 0,
      0, -1.15, 0,
    ], 3));
    triLGeo.computeVertexNormals();
    this._cornerLeft = new THREE.Group();
    this._cornerLeft.position.set(0, 1.3, 0.015);
    const triLMesh = new THREE.Mesh(triLGeo, backTintMat);
    this._cornerLeft.add(triLMesh);

    const triRGeo = new THREE.BufferGeometry();
    triRGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0,
      0, -1.15, 0,
      1.15, 0, 0,
    ], 3));
    triRGeo.computeVertexNormals();
    this._cornerRight = new THREE.Group();
    this._cornerRight.position.set(0, 1.3, 0.015);
    const triRMesh = new THREE.Mesh(triRGeo, backTintMat);
    this._cornerRight.add(triRMesh);

    // Glowing Orange Dashed Crease Guides
    const creaseMat = new THREE.LineDashedMaterial({
      color: 0xff6b2b,
      dashSize: 0.14,
      gapSize: 0.08,
    });
    const makeLine = (p1, p2) => {
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(p1[0], p1[1], 0.04),
        new THREE.Vector3(p2[0], p2[1], 0.04),
      ]);
      const l = new THREE.Line(g, creaseMat);
      l.computeLineDistances();
      return l;
    };

    this._creaseStep0 = makeLine([0, -1.3], [0, 1.3]);
    this._creaseStep1 = new THREE.Group();
    this._creaseStep1.add(makeLine([0, 1.3], [-1.15, 0.15]), makeLine([0, 1.3], [1.15, 0.15]));
    this._creaseStep2 = new THREE.Group();
    this._creaseStep2.add(makeLine([-0.32, 1.3], [-0.42, -1.3]), makeLine([0.32, 1.3], [0.42, -1.3]));

    this._paperGroup.add(
      this._leftPivot,
      this._rightPivot,
      this._cornerLeft,
      this._cornerRight,
      this._creaseStep0,
      this._creaseStep1,
      this._creaseStep2
    );
    this._paperGroup.rotation.x = -0.35;
  }

  _initSparkles() {
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    const colors = [0xffdf54, 0x38bdf8, 0x34d399, 0xff6b8b];
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true, opacity: 0 })
      );
      mesh.visible = false;
      this.scene.add(mesh);
      this._sparkles.push({ mesh, active: false, vx: 0, vy: 0, vz: 0, life: 0 });
    }
  }

  _burstSparkles() {
    for (const sp of this._sparkles) {
      sp.active = true;
      sp.life = 0;
      const a = Math.random() * Math.PI * 2;
      const r = 1.6 + Math.random() * 2.2;
      sp.vx = Math.cos(a) * r;
      sp.vy = (Math.random() - 0.15) * 3.0;
      sp.vz = Math.sin(a) * r;
      sp.mesh.position.set(0, 0, 0);
      sp.mesh.scale.setScalar(0.8 + Math.random() * 0.8);
      sp.mesh.material.opacity = 1;
      sp.mesh.visible = true;
    }
  }

  _rebuildPlaneModel() {
    if (this._planeMeshGroup) {
      const { edgesGeo, edgesMat, material } = this._planeMeshGroup.userData;
      this._planeRoot.remove(this._planeMeshGroup);
      edgesGeo.dispose();
      edgesMat.dispose();
      material.dispose();
    }
    this._planeMeshGroup = createPaperPlaneMesh({
      modelId: this.modelId,
      texture: this._planeTexture,
      castShadow: false,
    });
    this._planeRoot.add(this._planeMeshGroup);
  }

  _composeTexture() {
    drawPaperPatternToCanvas(this._composedCanvas, {
      colorId: this.colorId,
      patternId: this.patternId,
      stickerId: null,
      pilotName: this.pilotName,
    });
    this._composedCtx.drawImage(this._paintLayer, 0, 0);
    this._planeTexture.needsUpdate = true;
  }

  /* ========================================================================
     Public Studio Controls
     ======================================================================== */

  setMode(mode) {
    this.mode = mode;
    this._isLaunching = false;
    this._launchAnim = 0;

    const showPaper = mode === 'fold' && this.foldStep < 3;
    this._paperGroup.visible = showPaper;
    this._planeRoot.visible = !showPaper;
    this._pedestalRing.visible = !showPaper;

    if (mode === 'select') {
      this._orbitPitch = 0.34;
    } else if (mode === 'decorate') {
      this._orbitPitch = 0.65;
      this._orbitYaw = 0.0;
    } else if (mode === 'launch') {
      this._orbitPitch = 0.22;
      this._orbitYaw = 0.25;
    }
    this._updateCreaseVisibility();
  }

  setModel(modelId) {
    if (this.modelId === modelId) return;
    this.modelId = modelId;
    this._rebuildPlaneModel();
    this._popAnim = 1.0;
  }

  setBaseColor(colorId) {
    this.colorId = colorId;
    this._composeTexture();
  }

  setPattern(patternId) {
    this.patternId = patternId;
    this._composeTexture();
  }

  setPilotName(name) {
    this.pilotName = name || '';
    this._composeTexture();
  }

  setTool(tool) {
    this.tool = tool; // 'rotate' | 'paint' | 'sticker'
  }

  setPaintColor(hex) {
    this.paintColor = hex;
  }

  setSticker(stickerId) {
    this.stickerId = stickerId;
  }

  clearDecorations() {
    this._paintCtx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
    this._composeTexture();
  }

  resetFold() {
    this.foldStep = 0;
    this._isAutoFolding = false;
    this._foldAngles = [0, 0, 0];
    this._targetAngles = [0, 0, 0];
    if (this.mode === 'fold') {
      this._paperGroup.visible = true;
      this._planeRoot.visible = false;
      this._pedestalRing.visible = false;
    }
    this._updateCreaseVisibility();
    this.onFoldStepChange?.(0, false);
  }

  foldCurrentStep() {
    if (this.foldStep >= 3) return;
    this._targetAngles[this.foldStep] = 1;
    this.foldStep += 1;
    this.onFoldSnap?.();
    this._burstSparkles();
    this._updateCreaseVisibility();

    if (this.foldStep >= 3) {
      // โชว์โมเดล 3D รุ่นที่เลือกเด้งขึ้นมาพร้อมประกายดาว!
      setTimeout(() => {
        this._paperGroup.visible = false;
        this._planeRoot.visible = true;
        this._pedestalRing.visible = true;
        this._popAnim = 1.0;
        this._orbitYaw = 0.45;
        this._orbitPitch = 0.35;
        this._burstSparkles();
        this.onFoldStepChange?.(3, true);
      }, 280);
    } else {
      this.onFoldStepChange?.(this.foldStep, false);
    }
  }

  autoFoldAll() {
    if (this._isAutoFolding || this.foldStep >= 3) return;
    this._isAutoFolding = true;
    const stepNext = () => {
      if (this.foldStep >= 3 || this.mode !== 'fold') {
        this._isAutoFolding = false;
        return;
      }
      this.foldCurrentStep();
      if (this.foldStep < 3) {
        setTimeout(stepNext, 420);
      } else {
        this._isAutoFolding = false;
      }
    };
    stepNext();
  }

  setPreviewTilt(power01) {
    this._previewTilt = clamp(power01 || 0, 0, 1);
  }

  playLaunchAnimation() {
    this._isLaunching = true;
    this._launchAnim = 0;
    this._burstSparkles();
  }

  /**
   * Export ลายกระดาษขนาดกะทัดรัด (160x160 JPEG) ส่งไปแปะบนจรวด 3D จอ TV!
   */
  exportCompactTexture() {
    const out = document.createElement('canvas');
    out.width = 160;
    out.height = 160;
    const octx = out.getContext('2d');
    octx.drawImage(this._composedCanvas, 0, 0, 160, 160);
    try {
      return out.toDataURL('image/jpeg', 0.78);
    } catch {
      return null;
    }
  }

  _updateCreaseVisibility() {
    const show = this.mode === 'fold' && this.foldStep < 3;
    this._creaseStep0.visible = show && this.foldStep === 0;
    this._creaseStep1.visible = show && this.foldStep === 1;
    this._creaseStep2.visible = show && this.foldStep === 2;
  }

  /* ========================================================================
     Pointer Interactions (Orbit / Swipe-Fold / 3D Raycast Paint & Sticker)
     ======================================================================== */

  _bindPointerEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this._pointerDown = true;
      this._lastPointer = { x: e.clientX, y: e.clientY };
      this._dragAccum = 0;
      this._lastPaintUv = null;
      this.canvas.setPointerCapture?.(e.pointerId);

      if (this.mode === 'decorate' && (this.tool === 'paint' || this.tool === 'sticker')) {
        this._applyDecorateAt(e.clientX, e.clientY, true);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this._pointerDown) return;
      const dx = e.clientX - this._lastPointer.x;
      const dy = e.clientY - this._lastPointer.y;
      this._lastPointer = { x: e.clientX, y: e.clientY };

      if (this.mode === 'fold' && this.foldStep < 3) {
        this._dragAccum += Math.hypot(dx, dy);
        if (this._dragAccum > 42) {
          this._dragAccum = 0;
          this.foldCurrentStep();
        }
        return;
      }

      if (this.mode === 'decorate' && this.tool === 'paint') {
        this._applyDecorateAt(e.clientX, e.clientY, false);
        return;
      }

      // หมุนดูโมเดล 3 มิติ (Select / Decorate-Rotate / Launch)
      if (this.mode === 'select' || (this.mode === 'decorate' && this.tool === 'rotate') || this.mode === 'launch') {
        this._orbitYaw += dx * 0.012;
        this._orbitPitch = clamp(this._orbitPitch + dy * 0.009, -0.35, 1.15);
      }
    });

    const end = () => {
      this._pointerDown = false;
      this._lastPaintUv = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  _applyDecorateAt(clientX, clientY, isTap) {
    const bodyMesh = this._planeMeshGroup?.userData?.bodyMesh;
    if (!bodyMesh) return;

    const rect = this.canvas.getBoundingClientRect();
    this._ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._ndc, this.camera);

    const hits = this._raycaster.intersectObject(bodyMesh, false);
    if (!hits.length || !hits[0].uv) return;

    const uv = hits[0].uv;
    const x = uv.x * TEX_SIZE;
    const y = (1 - uv.y) * TEX_SIZE;

    if (this.tool === 'sticker' && isTap) {
      const st = getSticker(this.stickerId);
      this._paintCtx.save();
      this._paintCtx.font = '56px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      this._paintCtx.textAlign = 'center';
      this._paintCtx.textBaseline = 'middle';
      this._paintCtx.fillText(st.icon, x, y);
      this._paintCtx.restore();
      this._composeTexture();
      this.onDecorate?.();
      return;
    }

    if (this.tool === 'paint') {
      this._paintCtx.save();
      this._paintCtx.strokeStyle = this.paintColor;
      this._paintCtx.fillStyle = this.paintColor;
      this._paintCtx.lineWidth = 22;
      this._paintCtx.lineCap = 'round';
      this._paintCtx.lineJoin = 'round';

      if (this._lastPaintUv) {
        this._paintCtx.beginPath();
        this._paintCtx.moveTo(this._lastPaintUv.x, this._lastPaintUv.y);
        this._paintCtx.lineTo(x, y);
        this._paintCtx.stroke();
      } else {
        this._paintCtx.beginPath();
        this._paintCtx.arc(x, y, 11, 0, Math.PI * 2);
        this._paintCtx.fill();
      }
      this._paintCtx.restore();
      this._lastPaintUv = { x, y };
      this._composeTexture();
      this.onDecorate?.();
    }
  }

  /* ========================================================================
     Resize & Render Loop
     ======================================================================== */

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Leave room for the widest wings even on narrow portrait screens.
    this.camera.zoom = Math.min(1, this.camera.aspect * .78);
    this.camera.updateProjectionMatrix();
  }

  setPaused(flag) {
    this._paused = Boolean(flag);
  }

  _startLoop() {
    let last = performance.now();
    const tick = (now) => {
      requestAnimationFrame(tick);
      if (this._paused) {
        last = now;
        return;
      }
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      this._time += dt;
      this._update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }

  _update(dt) {
    // 1. Animate 3-step paper fold
    for (let i = 0; i < 3; i++) {
      this._foldAngles[i] = lerp(this._foldAngles[i], this._targetAngles[i], Math.min(1, dt * 10));
    }
    if (this._paperGroup.visible) {
      const f0 = this._foldAngles[0];
      const f1 = this._foldAngles[1];
      const f2 = this._foldAngles[2];
      // Step 1: fold crease inward slightly & pop back open with V-crease
      const halfAngle = Math.sin(f0 * Math.PI * 0.72) * 0.85 + f2 * 0.65;
      this._leftPivot.rotation.y = halfAngle;
      this._rightPivot.rotation.y = -halfAngle;
      // Step 2: top corners fold sharply toward center
      this._cornerLeft.rotation.z = -f1 * 0.78;
      this._cornerRight.rotation.z = f1 * 0.78;
      this._cornerLeft.rotation.y = f1 * 0.55;
      this._cornerRight.rotation.y = -f1 * 0.55;
      // Gentle float
      this._paperGroup.position.y = Math.sin(this._time * 2.2) * 0.06;
      this._paperGroup.rotation.z = Math.sin(this._time * 1.4) * 0.03;
    }

    // 2. Animate 3D plane showcase / launch
    if (this._planeRoot.visible) {
      if (this.mode === 'select' && !this._pointerDown) {
        this._orbitYaw += dt * 0.65;
      }

      if (this._popAnim > 0) {
        this._popAnim = Math.max(0, this._popAnim - dt * 3.5);
      }
      const bounceScale = 1.0 + Math.sin(this._popAnim * Math.PI) * 0.22;

      if (this._isLaunching) {
        this._launchAnim += dt * 2.6;
        this._planeRoot.position.set(0, this._launchAnim * 3.2, -this._launchAnim * 12);
        this._planeRoot.rotation.set(0.38, 0, Math.sin(this._launchAnim * 8) * 0.15);
        this._planeRoot.scale.setScalar(Math.max(0.15, 1 - this._launchAnim * 0.6));
      } else {
        const floatY = Math.sin(this._time * 2.4) * 0.08 + this._previewTilt * 0.25;
        this._planeRoot.position.set(0, floatY, 0);
        this._planeRoot.rotation.set(
          this._orbitPitch + this._previewTilt * 0.35,
          this._orbitYaw,
          Math.sin(this._time * 1.6) * 0.04,
          'YXZ'
        );
        this._planeRoot.scale.setScalar(bounceScale);
      }
    }

    // 3. Sparkles
    for (const sp of this._sparkles) {
      if (!sp.active) continue;
      sp.life += dt;
      if (sp.life >= 0.7) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      sp.mesh.rotation.x += dt * 8;
      sp.mesh.rotation.y += dt * 9;
      sp.mesh.material.opacity = 1 - sp.life / 0.7;
    }
  }
}


