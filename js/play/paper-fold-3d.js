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
  { title: 'พับครึ่งตามรอยกลาง', hint: 'ปัดกระดาษไปทางซ้าย' },
  { title: 'พับมุมเข้าหากัน', hint: 'ปัดลงเพื่อทำหัวเครื่องบิน' },
  { title: 'กางปีกทั้งสองข้าง', hint: 'ปัดขึ้นเพื่อกางปีก' },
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
    this._projected = new THREE.Vector3();
    this._viewProjection = new THREE.Matrix4();
    this._reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
      color: 0xa0d7ff,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });

    // Each corner is a separate triangle hinged along its diagonal crease.
    const half = side => {
      const root = new THREE.Group();
      const x = side * 1.15;
      const polygon = new THREE.Shape();
      polygon.moveTo(0, -1.3);
      polygon.lineTo(x, -1.3);
      polygon.lineTo(x, .15);
      polygon.lineTo(0, 1.3);
      polygon.closePath();
      root.add(new THREE.Mesh(new THREE.ShapeGeometry(polygon), paperMat));
      const flap = new THREE.Group();
      const triangle = new THREE.Shape();
      triangle.moveTo(0, 0);
      triangle.lineTo(x, 0);
      triangle.lineTo(x, -1.15);
      triangle.closePath();
      flap.position.y = 1.3;
      flap.userData.axis = new THREE.Vector3(side, -1, 0).normalize();
      flap.add(new THREE.Mesh(new THREE.ShapeGeometry(triangle), backTintMat));
      root.add(flap);
      return [root, flap];
    };
    [this._leftPivot, this._cornerLeft] = half(-1);
    [this._rightPivot, this._cornerRight] = half(1);

    // Glowing Orange Dashed Crease Guides
    const creaseMat = new THREE.LineDashedMaterial({
      color: 0xff7100,depthTest:false,transparent:true,
      dashSize: 0.14,
      gapSize: 0.08,
    });
    const makeLine = (p1, p2) => {
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(p1[0], p1[1], 0.04),
        new THREE.Vector3(p2[0], p2[1], 0.04),
      ]);
      const l = new THREE.Line(g, creaseMat);
      l.computeLineDistances();l.renderOrder=3;
      return l;
    };

    this._creaseStep0 = makeLine([0, -1.3], [0, 1.3]);
    this._creaseStep1 = new THREE.Group();
    this._creaseStep1.add(makeLine([0, 1.3], [-1.15, 0.15]), makeLine([0, 1.3], [1.15, 0.15]));
    this._creaseStep2 = new THREE.Group();
    this._creaseStep2.add(makeLine([-0.32, 0.96], [-0.42, -1.3]), makeLine([0.32, .96], [0.42, -1.3]));

    this._paperGroup.add(
      this._leftPivot,
      this._rightPivot,
      this._creaseStep0,
      this._creaseStep1,
      this._creaseStep2
    );
    this._paperGroup.rotation.x = -0.39;
    paperMat.emissive.set(0x929ba9);backTintMat.emissive.set(0x36587c);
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

  // Reuse the studio renderer for stills. The six buttons do not need six WebGL contexts.
  portrait(canvas, modelId, colorId, custom = false) {
    const scene = new THREE.Scene();
    this.scene.children.filter(child=>child.isLight).forEach(light=>scene.add(light.clone()));
    const mesh=createPaperPlaneMesh({modelId,colorId,texture:custom?this._planeTexture:null,castShadow:false});
    scene.add(mesh);
    mesh.rotation.set(.59,-.84,-.12,'YXZ');
    const bounds=new THREE.Box3().setFromObject(mesh,true);
    const center=bounds.getCenter(new THREE.Vector3());
    mesh.position.sub(center);
    const size=bounds.getSize(new THREE.Vector3());
    const ratio=canvas.width/canvas.height;
    const half=Math.max(size.y,size.x/ratio)*.53;
    const camera=new THREE.OrthographicCamera(-half*ratio,half*ratio,half,-half,.1,40);
    camera.position.z=9;
    const renderer=this.renderer;
    const oldSize=renderer.getSize(new THREE.Vector2());
    const dpr=renderer.getPixelRatio();
    try{
      renderer.setSize(canvas.width/dpr,canvas.height/dpr,false);
      renderer.render(scene,camera);
      const ctx=canvas.getContext('2d');
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(this.canvas,0,0,canvas.width,canvas.height);
    } finally {
      renderer.setSize(oldSize.x,oldSize.y,false);
      const {material,edgesGeo,edgesMat}=mesh.userData;
      if(!custom)material.map.dispose();
      material.dispose();edgesGeo.dispose();edgesMat.dispose();
    }
  }

  setMode(mode) {
    if(mode!=='fold')this._cancelFolding();
    this.mode = mode;
    this._isLaunching = false;
    this._launchAnim = 0;

    const showPaper = mode === 'fold' && this.foldStep < 3;
    this._paperGroup.visible = showPaper;
    this._planeRoot.visible = !showPaper;


    if (mode === 'select') {
      this._orbitPitch = .28;this._orbitYaw=-.9;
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
    this._orbitYaw=-.9;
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

  _cancelFolding(){
    clearTimeout(this._autoTimer);
    clearTimeout(this._revealTimer);
    this._isAutoFolding=false;
  }

  resetFold() {
    this._cancelFolding();
    this.foldStep = 0;
    this._isAutoFolding = false;
    this._foldAngles = [0, 0, 0];
    this._targetAngles = [0, 0, 0];
    if (this.mode === 'fold') {
      this._paperGroup.visible = true;
      this._planeRoot.visible = false;

    }
    this._updateCreaseVisibility();
    this.resize();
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
      this._revealTimer=setTimeout(() => {
        this._paperGroup.visible = false;
        this._planeRoot.visible = true;
        this.resize();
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
        this._autoTimer=setTimeout(stepNext, 520);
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
          this._pointerDown=false;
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
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Leave room for the widest wings even on narrow portrait screens.
    const fit=this.mode==='fold' && this._paperGroup.visible;
    this.camera.zoom=fit ? Math.min(1.36,this.camera.aspect*1.34) : Math.min(.92,this.camera.aspect*(this.mode==='select'?.63:.76));
    this.camera.updateProjectionMatrix();
  }

  setPaused(flag) {
    this._paused = Boolean(flag);
  }

  // Frame the projected silhouette, not the aircraft origin. Some designs have
  // swept wings far behind the nose. Keep both arrow buttons unobstructed.
  _framePreview(){
    const mesh=this._planeMeshGroup.userData.bodyMesh;
    const pos=mesh.geometry.attributes.position;
    const cam=this.camera;
    mesh.updateWorldMatrix(true,false);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const projection=this._viewProjection.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).multiply(mesh.matrixWorld);
    let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity;
    for(let i=0;i<pos.count;i++){
      const pt=this._projected.fromBufferAttribute(pos,i).applyMatrix4(projection);
      left=Math.min(left,pt.x);right=Math.max(right,pt.x);
      top=Math.max(top,pt.y);bottom=Math.min(bottom,pt.y);
    }
    const factor=Math.min(1.29/(right-left),1.4/(top-bottom),1.85)*(1+.045*Math.sin(this._popAnim*Math.PI));
    const m=cam.projectionMatrix.elements;
    m[0]*=factor;m[5]*=factor;
    m[8]=(left+right)*factor/2;
    m[9]=(top+bottom)*factor/2-.025*Math.sin(this._time*2);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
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
      if(this.mode==='select')this._framePreview();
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
      const halfAngle = Math.sin(f0 * Math.PI) * 1.16 + f2 * 1.05;
      this._leftPivot.rotation.y = halfAngle;
      this._rightPivot.rotation.y = -halfAngle;
      // Step 2: top corners fold sharply toward center
      this._cornerLeft.setRotationFromAxisAngle(this._cornerLeft.userData.axis, -f1 * 3.12);
      this._cornerRight.setRotationFromAxisAngle(this._cornerRight.userData.axis, f1 * 3.12);
      // Gentle float
      this._paperGroup.position.y = Math.sin(this._time * 2.2) * 0.06;
      this._paperGroup.rotation.z = Math.sin(this._time * 1.4) * 0.03;
    }

    // 2. Animate 3D plane showcase / launch
    if (this._planeRoot.visible) {
      if (this.mode === 'select' && !this._pointerDown && !this._reduceMotion) {
        this._orbitYaw += Math.cos(this._time * .83)*.13*dt;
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


