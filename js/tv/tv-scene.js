import { broadcastCamera } from './broadcast-camera.js';
import { flightFX } from './flight-fx.js';
import { hill, trackBank, routeLength } from './tv-route.js';
import { ArcadeScene } from './arcade-scene.js';
import { heightAt, activeLanes } from './race-skills.js';
import { routeAt, bankAt } from './tv-route.js';
import * as T from 'three';
import { CONFIG } from '../config.js';
import { createPaperPlaneMesh } from '../plane-models.js';
import { WorldManager } from './tv-world.js';
import { hazard, laneAt, biomeAt, viewport, cameraPilots, formationOffset } from './tv-physics.js';

const RULES = CONFIG.gameplay;
const lit = (color) => new T.MeshLambertMaterial({ color, flatShading: true });
const solid = (color) => new T.MeshBasicMaterial({ color });
function part(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function makeRing() {
  const ring = new T.Group();
  part(ring, new T.TorusGeometry(1.56, 0.235, 10, 36), lit(0xffaf14));
  part(ring, new T.TorusGeometry(1.56, 0.138, 8, 36), solid(0xffe23d), 0, 0, 0.16);
  part(ring, new T.TorusGeometry(1.56, 0.06, 6, 36, 2.05), solid(0xfffacc), 0, 0, 0.29).rotation.z = 0.65;
  part(ring, new T.OctahedronGeometry(0.29), solid(0xfff3aa), 1.14, 1.13, 0.23).scale.y = 1.55;
  return ring;
}

function makeBoost() {
  const boost = new T.Group();
  part(boost, new T.CylinderGeometry(1.74, 1.74, 0.4, 6), lit(0x008c84)).rotation.x = Math.PI / 2;
  part(boost, new T.CircleGeometry(1.58, 6), solid(0x15f2bf), 0, 0, 0.22).rotation.z = Math.PI / 6;
  part(boost, new T.CircleGeometry(1.36, 6), solid(0x085a67), 0, 0, 0.24).rotation.z = Math.PI / 6;
  const path = new T.Shape();
  path.moveTo(0.16, 1.18);
  for (const [x, y] of [
    [-0.74, -0.14],
    [-0.06, -0.14],
    [-0.3, -1.13],
    [0.82, 0.29],
    [0.12, 0.29],
    [0.5, 1.18],
  ])
    path.lineTo(x, y);
  part(boost, new T.ShapeGeometry(path), solid(0xfff891), 0, 0, 0.27);
  return boost;
}

function makeBlock() {
  const group = new T.Group();
  const warning = new T.BoxGeometry(3.03, 3.12, 1.55);
  const red = lit(0xff314e);
  part(group, warning, red);
  part(group, new T.BoxGeometry(2.72, 2.8, 0.1), solid(0xce1840), 0, 0, 0.81);
  const white = solid(0xfff8e7);
  for (const sign of [-1, 1]) {
    part(group, new T.BoxGeometry(0.38, 2.28, 0.13), white, 0, 0, 0.94).rotation.z = (sign * Math.PI) / 4;
    part(group, new T.BoxGeometry(0.26, 0.38, 1.65), white, sign * 0.93, 1.4, 0);
  }
  part(group, new T.BoxGeometry(3.26, 0.34, 1.82), lit(0x411945), 0, -1.54, 0);
  return group;
}

function makeShield() {
  const group = new T.Group();
  part(group, new T.OctahedronGeometry(1.93), lit(0x6d20af)).scale.z = 0.24;
  part(group, new T.TorusGeometry(1.59, 0.11, 6, 4), solid(0xffb8ff), 0, 0, 0.3);
  const badge = new T.Shape();
  badge.moveTo(0, 0.98);
  badge.lineTo(0.86, 0.65);
  badge.quadraticCurveTo(0.88, -0.55, 0, -1.02);
  badge.quadraticCurveTo(-0.88, -0.55, -0.86, 0.65);
  badge.closePath();
  part(group, new T.ShapeGeometry(badge), solid(0xffffff), 0, 0, 0.52);
  part(group, new T.BoxGeometry(0.24, 1.16, 0.06), solid(0x9d42ed), 0, 0.06, 0.57);
  return group;
}
function makeRotor() {
  const fan = new T.Group();
  part(fan, new T.CircleGeometry(1.64, 24), solid(0x391638));
  part(fan, new T.TorusGeometry(1.65, 0.14, 6, 24), solid(0xff3d36), 0, 0, 0.1);
  const blade = new T.BoxGeometry(0.58, 1.17, 0.15),
    tip = new T.BoxGeometry(0.58, 0.24, 0.18);
  for (let i = 0; i < 4; i++) {
    const arm = new T.Group();
    fan.add(arm);
    arm.rotation.z = (i * Math.PI) / 2;
    part(arm, blade, solid(0xff4442), 0, 0.92, 0.2);
    part(arm, tip, solid(0xffefb5), 0, 1.39, 0.2);
  }
  part(fan, new T.CircleGeometry(0.43, 10), solid(0xffbf2c), 0, 0, 0.4);
  return fan;
}

function makeStar() {
  const group = new T.Group();
  const star = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5,
      r = i % 2 ? 0.78 : 1.64;
    const x = Math.sin(a) * r,
      y = Math.cos(a) * r;
    if (i) star.lineTo(x, y);
    else star.moveTo(x, y);
  }
  star.closePath();
  part(
    group,
    new T.ExtrudeGeometry(star, { depth: 0.28, bevelSize: 0.11, bevelThickness: 0.1, bevelSegments: 1 }),
    lit(0xff9800),
  );
  part(group, new T.ShapeGeometry(star), solid(0xfff462), 0, 0, 0.42);
  part(group, new T.ShapeGeometry(star), solid(0xfffcdb), 0, 0, 0.45).scale.setScalar(0.53);
  return group;
}
function makeRamp() {
  const group = new T.Group();
  const badge = new T.CylinderGeometry(1.84, 1.84, 0.44, 8);
  part(group, badge, solid(0x27134b)).rotation.x = Math.PI / 2;
  part(group, new T.TorusGeometry(1.68, 0.15, 6, 8), solid(0xff57ed), 0, 0, 0.22);
  for (const i of [-1, 1]) {
    for (const side of [-1, 1]) {
      const tip = part(
        group,
        new T.BoxGeometry(1.25, 0.35, 0.16),
        solid(i === 1 ? 0xfffcff : 0xff7fef),
        0.45 * side,
        i * 0.42,
        0.37,
      );
      tip.rotation.z = -side * 0.6;
    }
  }
  for (const side of [-1, 1]) {
    const base = part(group, new T.BoxGeometry(0.16, 0.12, 7), solid(0xff5aff), side * 1.62, -1.55, 3);
    base.rotation.x = 0.06;
  }
  return group;
}

// Elevated paths share course coordinates with the regular lanes. Only the pilot
// who took the fork sees its guide surface. Other pilots still see the flight.
function skyBridge(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  for (const [t, c] of [
    [0, '#fd83ff'],
    [0.07, '#653fab'],
    [0.5, '#211e54'],
    [0.93, '#653fab'],
    [1, '#fd83ff'],
  ])
    grad.addColorStop(t, c);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#ffefff';
  for (let i = 0; i <= 3; i++) ctx.fillRect(i * 170 - 2, 0, 4, 512);
  ctx.strokeStyle = '#b9a3ff';
  ctx.lineWidth = 3;
  for (let j = 0; j < 4; j++) {
    ctx.beginPath();
    ctx.moveTo(0, j * 128);
    ctx.lineTo(512, j * 128);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const x = i * 170 + 85,
        z = j * 128 + 90;
      ctx.beginPath();
      ctx.moveTo(x - 22, z);
      ctx.lineTo(x, z - 21);
      ctx.lineTo(x + 22, z);
      ctx.stroke();
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapT = T.RepeatWrapping;
  map.repeat.y = 7;
  const mesh = part(
    scene,
    new T.PlaneGeometry(1, 1, 1, 96),
    new T.MeshBasicMaterial({ map, side: T.DoubleSide }),
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  return (path) => {
    mesh.visible = !!path;
    if (!path || mesh.userData.path === path) return;
    mesh.userData.path = path;
    const { position, uv } = mesh.geometry.attributes;
    for (let v = 0; v < position.count; v++) {
      const d = path.start + uv.getY(v) * (path.end - path.start);
      const pt = routeAt(d, (uv.getX(v) - 0.5) * 19.48);
      position.setXYZ(v, pt.x, pt.y + heightAt(path, d) + 0.03, pt.z);
    }
    position.needsUpdate = true;
  };
}

// Reuse one pool across camera passes. Each lane can independently show any item.
function gatePool(scene) {
  const models = {
    star: makeStar(),
    ramp: makeRamp(),
    ring: makeRing(),
    boost: makeBoost(),
    shield: makeShield(),
    hit: makeBlock(),
    rotor: makeRotor(),
  };
  // Lane markers warn before the solid obstacle is close enough to obscure the road.
  const warning = new T.Group();
  const rail = new T.BoxGeometry(0.13, 0.05, 9);
  const beam = solid(0xff3652);
  const stripe = new T.BoxGeometry(4.35, 0.05, 0.34);
  for (const sign of [-1, 1]) part(warning, rail, beam, sign * 2.2, 0.07, 4);
  for (let n = 0; n < 3; n++) part(warning, stripe, beam, 0, 0.07, 1.4 + n * 2);
  const halo = new T.Mesh(new T.TorusGeometry(1.98, 0.065, 6, 32), solid(0xfffa9d));
  return Array.from({ length: 5 }, () =>
    Array.from({ length: 3 }, () => {
      const group = new T.Group();
      scene.add(group);
      const modelsByType = {};
      for (const [type, source] of Object.entries(models)) {
        const mesh = source.clone();
        mesh.visible = false;
        group.add(mesh);
        modelsByType[type] = mesh;
      }
      const marker = warning.clone(),
        bonus = halo.clone();
      scene.add(marker);
      group.add(bonus);
      return { group, modelsByType, marker, bonus };
    }),
  );
}

// Keep identity legible when two children have picked the same paper color.
function makeNumber(slot) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = RULES.pilots[slot].color;
  ctx.strokeStyle = '#09224b';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#061934';
  ctx.font = slot >= 9 ? '900 66px Arial' : '900 85px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(slot + 1), 64, 69);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const badge = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false, depthTest: false }));
  badge.scale.set(1.48, 1.48, 1);
  badge.renderOrder = 2;
  return badge;
}

function makeRibbon(color) {
  const points = new T.BufferAttribute(new Float32Array(18 * 6), 3);
  const geometry = new T.BufferGeometry(),
    indices = [];
  for (let j = 0; j < 17; j++) indices.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
  geometry.setAttribute('position', points);
  geometry.setIndex(indices);
  const ribbon = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: T.DoubleSide, depthWrite: false }),
  );
  ribbon.frustumCulled = false;
  return ribbon;
}

export class TVScene {
  constructor(canvas, mobile = false) {
    this.mobile = mobile;
    this.resolutionScale = 1;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(42, 16 / 9, 0.4, 280);
    this.scene.fog = new T.Fog(0xffdcb4, mobile ? 58 : 39, 156);
    const hemi = new T.HemisphereLight(0xfffbf3, 0xb1cbff, 1.75);
    const sun = new T.DirectionalLight(0xfff0d4, 2.05);
    sun.position.set(-24, 36, 15);
    this.scene.add(hemi, sun);
    this.world = new WorldManager(this.scene, mobile);
    this.pool = gatePool(this.scene);
    this.arcade = new ArcadeScene(this.scene, this.world, mobile);
    this.showBridge = skyBridge(this.scene);
    // Ground arrows indicate whose wake is feeding this camera's pilot.
    const arrow = new T.Shape();
    arrow.moveTo(0, -0.86);
    for (const [x, z] of [
      [1.55, 0.35],
      [1.55, 0.85],
      [0, -0.25],
      [-1.55, 0.85],
      [-1.55, 0.35],
    ])
      arrow.lineTo(x, z);
    arrow.closePath();
    const arrowGeo = new T.ShapeGeometry(arrow);
    arrowGeo.rotateX(Math.PI / 2);
    this.wake = new T.InstancedMesh(
      arrowGeo,
      new T.MeshBasicMaterial({
        color: 0x57fff4,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        side: T.DoubleSide,
      }),
      10,
    );
    this.wake.frustumCulled = false;
    this.scene.add(this.wake);
    const shard = new T.OctahedronGeometry(1);
    this.sparkTransform = new T.Object3D();
    this.sparks = RULES.pilots.map(() => {
      const mesh = new T.InstancedMesh(shard, solid(0xffffff), 28);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    });
    this.fleet = [];
    this.clock = 0;
    this.resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      // Keep the TV budget unchanged. Limit MSAA buffer size on tall phones and tablets.
      const ratio = mobile
        ? this.lightweight
          ? Math.min(devicePixelRatio, 1.5, 720 / width)
          : Math.min(Math.max(1.5, devicePixelRatio), 3, 1440 / width, Math.sqrt(2600000 / (width * height)))
        : Math.min(devicePixelRatio, 1920 / width, 1.5);
      this.renderer.setDrawingBufferSize(
        width,
        height,
        mobile ? Math.min(ratio, Math.max(1, ratio * this.resolutionScale)) : ratio,
      );
    };
    new ResizeObserver(this.resize).observe(canvas);
    this.resize();
    this.scene.add(this.camera);
    this.cameras = RULES.pilots.map(() => this.camera.clone());
    this.renderer.info.autoReset = false;
  }

  _aircraft(p) {
    const color = RULES.pilots[p.slot].color;
    const plane = createPaperPlaneMesh({
      modelId: p.modelId,
      colorId: p.color,
      patternId: p.pattern,
      stickerId: p.sticker,
      pilotName: p.name,
      textureUrl: p.textureUrl,
      castShadow: false,
    });
    plane.userData.material.transparent = true;
    plane.userData.material.forceSinglePass = true;
    const root = new T.Group();
    root.add(plane);
    this.scene.add(root);
    const trail = [-1, 1].map(() => makeRibbon(color));
    root.add(...trail);
    const shadow = part(
      root,
      new T.CircleGeometry(1, 24),
      new T.MeshBasicMaterial({ color: 0x0b1a3b, transparent: true, opacity: 0.42 }),
      0,
      0.085,
      0,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.94, 1.45, 1);
    const pad = part(root, new T.RingGeometry(1.38, 1.53, 36), solid(color), 0, 0.1, 0);
    pad.rotation.x = -Math.PI / 2;
    const bubble = part(
      root,
      new T.SphereGeometry(2.4, 20, 12),
      new T.MeshBasicMaterial({
        color: 0xbb86ff,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: T.BackSide,
      }),
    );
    bubble.scale.y = 0.72;
    const rim = part(root, new T.TorusGeometry(2.35, 0.055, 6, 32), solid(0xe5baff));
    rim.rotation.x = -Math.PI / 2;
    const sparkle = part(
      root,
      new T.TorusGeometry(1, 0.067, 5, 24),
      new T.MeshBasicMaterial({ color: 0xffe470, transparent: true, depthWrite: false }),
    );
    const tag = makeNumber(p.slot);
    root.add(tag);
    return {
      root,
      effects: flightFX(root),
      bubble,
      rim,
      sparkle,
      plane,
      trail,
      shadow,
      pad,
      tag,
      id: p.launchId,
      history: new Float32Array(18),
      lastX: null,
    };
  }

  _removeAircraft(f) {
    this.scene.remove(f.root);
    f.plane.userData.disposed = true;
    f.root.traverse((node) => {
      if (node.isInstancedMesh) node.dispose();
      if (!node.material) return;
      // The six paper body geometries are shared by all flights.
      if (node !== f.plane.userData.bodyMesh && !node.isSprite) node.geometry.dispose();
      node.material.map?.dispose();
      node.material.dispose();
    });
  }

  _positionAircraft(p, slot, t, dt, flying, players) {
    let f = this.fleet[slot];
    if (f?.id !== p.launchId) {
      if (f) this._removeAircraft(f);
      this.fleet[slot] = f = this._aircraft(p);
    }
    const x =
      this.world.x(this.split ? 0 : slot, laneAt(p, t)) + (this.split ? formationOffset(players, p, t) : 0);
    const moving = p.lane - laneAt(p, t);
    const since = p.feedback ? t - p.feedback.at : Infinity;
    const hit = p.feedback?.type === 'hit' && since < 0.5;
    const bob = Math.sin(this.clock * 3.1 + slot * 1.4) * 0.105;
    const dash = p.dashUntil > t;
    const gold = p.goldUntil > t;
    const turbo = dash || gold || p.rocketUntil > t || p.turboUntil > t;
    const mat = f.plane.userData.material;
    if (!f.tint) f.tint = mat.color.clone();
    if (gold) mat.color.set(0xffdb39);
    else mat.color.copy(f.tint);
    if (mat.emissive) mat.emissive.set(gold ? 0xff9a09 : 0x000000);
    const scale = Math.min(this.split ? 1.08 : 1.35, (this.world.width - 0.52) / 11.8);
    const lift = flying ? Math.min(1, t * 2.5) : 0;
    const y = 1.55 + bob + 0.45 * lift + (hit ? 0.9 * Math.sin(since * Math.PI * 2) : 0);
    const { plane, trail, root, pad, tag, history } = f;
    f.lateral = x;
    const point = routeAt(this.split ? p.distance : 0, x);
    root.position.set(point.x, this.split ? p.altitude + point.y : 0, point.z);
    root.rotation.set(
      this.split ? (hill(p.distance + 2) - hill(p.distance - 2)) / 4 : 0,
      point.yaw,
      this.split ? trackBank(p.distance) : 0,
      'YXZ',
    );
    plane.scale.setScalar(scale);
    plane.position.set(0, y, 0);
    f.effects(p, t, y, flying);
    if (f.intro) {
      plane.rotation.set(0, 0, 0);
      f.intro = false;
    }
    const life = (t - p.ringAt) / 0.14;
    f.sparkle.visible = flying && life >= 0 && life < 1;
    if (f.sparkle.visible) {
      f.sparkle.position.set(0, y, 0.65 + life * 1.85);
      f.sparkle.scale.setScalar(1.04 + life * 1.24);
      f.sparkle.material.opacity = 0.86 * (1 - life);
    }
    f.rim.visible = f.bubble.visible = (gold || dash || p.barrierUntil > t || p.shield) && flying;
    f.rim.material.color.set(gold ? 0xffdf41 : dash ? 0x61fffb : 0xe5baff);
    f.bubble.material.color.set(dash ? 0x5df7ff : 0xbb86ff);
    f.rim.position.y = f.bubble.position.y = y;
    f.rim.rotation.x = -Math.PI / 2 + 0.2 * Math.sin(this.clock * 5);
    plane.rotation.z = T.MathUtils.damp(
      plane.rotation.z,
      hit
        ? Math.sin(since * 25) * 0.52
        : (flying ? -bankAt(p.distance) * 2 : 0) - 0.53 * Math.sign(moving) * Math.min(1, Math.abs(moving) * 3),
      17,
      dt,
    );
    plane.rotation.y = -0.16 * moving;
    plane.rotation.x =
      0.085 + (hit ? -0.14 : 0) + (flying ? Math.max(0, 1 - t * 2) * 0.23 * (p.power || 0.7) : 0);
    tag.position.set(0, y + 2.02, 0.28);
    pad.material.color.set(hit ? '#ff415b' : RULES.pilots[slot].color);
    pad.scale.setScalar(turbo ? 1.16 : 1);
    if (f.lastX == null || !flying || Math.abs(f.lastX - x) > 8) history.fill(x);
    f.lastX = x;
    history.copyWithin(1, 0, 17);
    history[0] = x;
    trail.forEach((mesh, side) => {
      const pos = mesh.geometry.attributes.position;
      mesh.visible = flying;
      if (!flying) return;
      mesh.material.color.set(
        gold ? '#ffcf16' : p.burstUntil > t ? '#ffffc0' : turbo ? '#51ffeb' : RULES.pilots[slot].color,
      );
      mesh.material.opacity = turbo ? 0.95 : 0.62;
      const tip = plane.userData.wingtips[side];
      for (let i = 0; i < 18; i++) {
        const a = 1 - i / 18;
        const dx = history[i] - x + tip.x * scale * (0.86 + 0.14 * a);
        const yy = y + tip.y * scale + plane.rotation.z * tip.x * scale * a;
        const w = (turbo ? 0.21 : 0.115) * a;
        const z = tip.z * scale + i * (turbo ? 0.68 : 0.42);
        pos.setXYZ(2 * i, dx - w, yy, z);
        pos.setXYZ(2 * i + 1, dx + w, yy, z);
      }
      pos.needsUpdate = true;
    });
  }

  drawWake(p, players, time) {
    const rival = players[p.draftSlot];
    const mesh = this.wake;
    mesh.visible = !!rival && p.sky?.id === rival.sky?.id && p.finish === null;
    if (!mesh.visible) return;
    const n = (mesh.count = Math.min(10, Math.max(1, Math.floor((rival.distance - p.distance) / 4))));
    const obj = this.sparkTransform;
    for (let i = 0; i < n; i++) {
      const u = (i + ((time * 3) % 1)) / n;
      const point = routeAt(
        T.MathUtils.lerp(p.distance, rival.distance, u),
        T.MathUtils.lerp(this.fleet[p.slot].lateral, this.fleet[rival.slot].lateral, u),
      );
      obj.position.set(
        point.x,
        point.y + 0.14 + heightAt(p.sky, T.MathUtils.lerp(p.distance, rival.distance, u)),
        point.z,
      );
      obj.rotation.set(0, point.yaw, 0);
      obj.scale.setScalar(0.55 + 0.5 * Math.sin(Math.PI * u));
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  pickupBurst(p, time) {
    const sparks = this.sparks[p.slot];
    const fx = p.feedback;
    const age = fx ? time - fx.at : Infinity;
    const power = fx && p.burstUntil > fx.at;
    const life = power ? 0.52 : 0.36;
    sparks.visible = age < life && fx.type !== 'hit';
    if (!sparks.visible) return;
    const u = age / life;
    sparks.position.copy(this.fleet[p.slot].root.position);
    sparks.rotation.y = this.fleet[p.slot].root.rotation.y;
    const obj = this.sparkTransform;
    sparks.material.color.set(
      fx.type === 'shield' || fx.type === 'smash' ? 0xe9abff : power ? 0x92fff2 : 0xffed68,
    );
    sparks.count = power ? 28 : 16;
    for (let i = 0; i < sparks.count; i++) {
      const a = i * 2.4,
        radius = 1.5 + (power ? 7 : 4) * u * (0.6 + (i % 4) * 0.14);
      obj.position.set(Math.cos(a) * radius, 2 + Math.sin(a) * radius * 0.72 + u, u * (3 + (i % 7)));
      obj.rotation.set(a, u * 3, a + u);
      obj.scale.setScalar((1 - u) * 0.22);
      obj.scale.y *= 2.5;
      obj.updateMatrix();
      sparks.setMatrixAt(i, obj.matrix);
    }
    sparks.instanceMatrix.needsUpdate = true;
  }

  update(dt, players, course, time, phase, storms = [], remaining = 0, shot = null) {
    this.clock += dt;
    const onAir = !!shot?.kind;
    const count = players.length;
    const renderer = this.renderer;
    renderer.info.reset();
    const split = (this.split = phase === 'flying' || phase === 'countdown');
    const views = shot ? [players[shot.slot]] : cameraPilots(players);
    const front = Math.max(...players.map((p) => p.distance));
    const tracks = split ? 1 : count;
    if (tracks !== this.world.count) this.world.layout(tracks);
    while (this.fleet.length > count) this._removeAircraft(this.fleet.pop());
    const flying = phase === 'flying';
    const mobileFocus = this.mobile && split ? views[0] : null;
    for (const fx of this.sparks) fx.visible = false;
    for (const [i, p] of players.entries()) {
      // ระบบซ่อนลำไกลบนมือถือ: ถ้าคู่แข่งอยู่นอกระยะสายตา (-35m ถึง +175m) ไม่ต้องอัปเดตและไม่วาด 3D เพื่อคง 60 FPS!
      if (mobileFocus && p.slot !== mobileFocus.slot) {
        const rel = p.distance - mobileFocus.distance;
        if (rel < -35 || rel > 175) {
          if (this.fleet[i]) this.fleet[i].root.visible = false;
          continue;
        }
      }
      this._positionAircraft(p, i, time, dt, flying && p.finish === null, players);
      const f = this.fleet[i];
      f.root.visible = true;
      f.born ??= this.clock;
      if (
        !onAir &&
        (!shot || p.slot === shot.slot) &&
        !p.bot &&
        (phase === 'joining' || phase === 'countdown')
      ) {
        const grid = phase === 'countdown';
        const age = grid ? 3 - remaining : this.clock - f.born;
        const u = T.MathUtils.clamp(age / (grid ? 1.68 : 1.28), 0, 1);
        const enter = T.MathUtils.smoothstep(u, 0, 0.35);
        const reveal = enter * (1 - T.MathUtils.smoothstep(u, 0.54, 1));
        f.plane.position.z = (1 - enter) * (grid ? 9 : 13);
        f.plane.position.y += reveal * (grid ? 3.65 : 1.1) - (1 - enter) * 3;
        f.intro = true;
        f.plane.rotation.z = u >= 0.64 ? 0 : 2 * Math.PI * T.MathUtils.smoothstep(u, 0.08, 0.64);
        f.plane.rotation.y = -reveal * 0.72;
        f.plane.rotation.x = 0.1 + reveal * 0.48;
        f.plane.scale.multiplyScalar(1 + reveal * (grid ? 0.63 : 0.32));
      }
      if (flying) this.pickupBurst(p, time);
    }
    if (this.mobile) {
      const road = this.world.strips[0].geometry;
      const pieces = road.index.count / 6;
      const scale = pieces / (routeLength + 220);
      const first = Math.max(0, Math.floor((views[0].distance + 30 - 60) * scale));
      const last = Math.min(pieces, Math.ceil((views[0].distance + 30 + 175) * scale));
      // PlaneGeometry rows run from UV.y=1 to 0.
      road.setDrawRange((pieces - last) * 6, (last - first) * 6);
    }
    const W = renderer.domElement.width / renderer.getPixelRatio();
    const H = renderer.domElement.height / renderer.getPixelRatio();
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.clear();
    renderer.setScissorTest(true);
    for (let view = 0; view < (split ? views.length : 1); view++) {
      const focus = split ? views[view] : players[0];
      const hero = this.fleet[focus.slot];
      const rect = split ? viewport(views.length, view) : { x: 0, y: 0, w: 1, h: 1 };
      const { x, y, w, h } = rect;
      renderer.setViewport(x * W, (1 - y - h) * H, w * W, h * H);
      renderer.setScissor(x * W, (1 - y - h) * H, w * W, h * H);
      const d = split ? focus.distance : 0;
      const camera = split ? this.cameras[view] : this.camera;
      camera.aspect = (w * W) / (h * H);
      this.showBridge(split ? focus.sky : null);
      let lens = null;
      if (onAir) {
        lens = broadcastCamera(camera, shot, players, this.fleet, time, remaining);
      } else {
        const narrow = camera.aspect < 1.3;
        const zoom = this.mobile
          ? Math.max(0.83, 0.54 / camera.aspect)
          : split
            ? narrow
              ? 0.84
              : 0.6
            : [1, 0.7, 0.82, 0.94, 1][count] ?? Math.min(1.26, 0.88 + count * 0.038);
        const here = routeAt(d, split ? hero.lateral * (narrow ? 0.13 : 0.34) : 0);
        camera.position.set(
          here.x + Math.sin(here.yaw) * 37 * zoom,
          here.y + 2 + 18 * zoom + (split ? focus.altitude : 0),
          here.z + Math.cos(here.yaw) * 37 * zoom,
        );
        camera.rotation.order = 'YXZ';
        camera.rotation.y = here.yaw;
        camera.rotation.x =
          -0.282 +
          (split ? (heightAt(focus.sky, d + 24) - focus.altitude + (hill(d + 32) - hill(d)) * 1.8) * 0.011 : 0);
        const boosting =
          split &&
          (focus.rocketUntil > time ||
            focus.goldUntil > time ||
            focus.dashUntil > time ||
            focus.turboUntil > time) &&
          focus.finish === null;
        const burst = boosting && focus.burstUntil > time;
        const kick = split && focus.kickUntil > time && focus.finish === null;
        // Widen the view on the approach to the toy robot, keeping all three lanes visible.
        const approach = split
          ? T.MathUtils.smoothstep(d, 545, 608) * (1 - T.MathUtils.smoothstep(d, 653, 710))
          : 0;
        camera.rotation.x += approach * 0.046;
        camera.fov = T.MathUtils.damp(
          camera.fov,
          Math.max(
            42 + 12 * approach,
            burst ? 57 : boosting && focus.dashUntil > time ? 54 : boosting ? 49 : kick ? 45 : 42,
          ),
          burst ? 21 : 9,
          dt,
        );
        camera.rotation.z = T.MathUtils.damp(
          camera.rotation.z,
          split ? (focus.lane - laneAt(focus, time)) * 0.045 - bankAt(d) * 0.6 : 0,
          10,
          dt,
        );
        if (this.mobile) {
          camera.rotation.x -= 0.045;
          camera.fov = Math.max(47, camera.fov);
        }
        if (!this.mobile && phase === 'countdown')
          camera.fov = 42 - 9 * T.MathUtils.smoothstep(remaining, 1.25, 2.2);
      }
      camera.updateProjectionMatrix();
      this.scene.fog.near = shot?.kind === 'finish' ? 115 : this.mobile ? 58 : onAir ? 80 : 39;
      this.world.update(
        d,
        biomeAt(split ? focus.progress : time),
        split ? 10 : dt,
        this.scene,
        lens?.cutSide,
        onAir,
      );
      this.world.showLandmarks(d, time, split, lens?.offset);
      this.world.sky.position.copy(camera.position);
      if (onAir) this.wake.visible = false;
      else this.drawWake(focus, players, time);
      const drone = shot?.kind === 'tracking' || shot?.kind === 'rocket';
      const occlusion = drone ? Math.max(1, lens.offset) : lens?.offset;
      this.arcade.draw(split ? focus : null, course, time, storms, front, occlusion);
      for (const [i, f] of this.fleet.entries()) {
        const other = players[i];
        const gap = other.distance - focus.distance;
        const rival = split && other !== focus;

        f.root.visible =
          !(onAir && rival && other.finish !== null) && (!rival || (gap > (onAir ? -135 : -12) && gap < 156));

        // Keep the local plane readable during a pass without relocating opponents.
        const dx = Math.abs(f.lateral - hero.lateral);
        const overlap = rival
          ? T.MathUtils.smoothstep(5 - dx, 0, 3) * T.MathUtils.smoothstep(7 - Math.abs(gap), 0, 4)
          : 0;
        const alpha = onAir ? 1 : (1 - 0.58 * overlap) * (rival ? T.MathUtils.clamp((gap + 12) / 6, 0, 1) : 1);
        const { material, edgesMat } = f.plane.userData;
        material.opacity = alpha;
        material.depthWrite = alpha === 1;
        edgesMat.opacity = alpha * 0.28;
        edgesMat.depthWrite = false;
        f.shadow.material.opacity = 0.42 * alpha;
        for (const mesh of f.trail)
          mesh.material.opacity = alpha * (other.dashUntil > time || other.turboUntil > time ? 0.95 : 0.62);
        f.tag.visible = onAir
          ? Math.abs(gap) < 40
          : !split ||
            (!!shot && !this.mobile && !rival) ||
            (rival && gap > -5 && gap < 85 && focus.altitude - other.altitude < 3);
        const cameraDistance = camera.position.distanceTo(f.root.position);
        if (onAir) {
          f.tag.scale.setScalar(Math.min(2.4, cameraDistance * 0.06));
          if (rival && cameraDistance < 7) f.root.visible = false;
        } else f.tag.scale.setScalar(1.48);
        f.tag.material.opacity = rival ? Math.min(1, (85 - gap) / 30) : 1;
        f.pad.visible = !rival && !onAir;
      }
      for (const [k, slots] of this.pool.entries()) {
        const row = split ? course[focus.nextRow + k] : null;
        const lanes = row && activeLanes(focus, row);

        for (const [lane, entry] of slots.entries()) {
          const group = entry.group;
          const height = row
            ? heightAt(focus.sky, -row.z) + hill(-row.z) + this.world.x(0, lane) * trackBank(-row.z)
            : 0;
          group.visible = !!row && -row.z - d < 134 && !(occlusion > 0 && -row.z - d < occlusion + 3);
          entry.marker.visible = group.visible && hazard(lanes[lane]);
          if (!group.visible) continue;
          if (lane === row.danger && row.event !== 'wind') {
            group.visible = false;
            entry.marker.visible = true;
            const pt = routeAt(-row.z, this.world.x(0, lane));
            entry.marker.position.set(pt.x, height, pt.z);
            entry.marker.rotation.y = pt.yaw;
            continue;
          }
          const type = lanes[lane];
          if (entry.type !== type) {
            if (entry.type) entry.modelsByType[entry.type].visible = false;
            entry.modelsByType[type].visible = true;
            entry.type = type;
          }
          const point = routeAt(-row.z, this.world.x(0, lane));
          if (entry.marker.visible) {
            entry.marker.position.set(point.x, height, point.z);
            entry.marker.rotation.y = point.yaw;
          }
          entry.bonus.visible = k === 0 && type === 'ring' && focus.combo === 2;
          if (entry.bonus.visible) entry.bonus.scale.setScalar(1 + 0.055 * Math.sin(this.clock * 10));
          const box = type === 'hit',
            rotor = type === 'rotor';
          group.position.set(point.x, box ? 1.73 : 2.11 + 0.1 * Math.sin(this.clock * 3 + row.at), point.z);
          group.position.y += height;
          group.rotation.set(
            0,
            point.yaw,
            rotor ? this.clock * 3.9 : type === 'star' ? 0.18 * Math.sin(this.clock * 4) : 0,
            'YXZ',
          );
          group.scale.set(1.26, box ? 1 : 1.22, 1);
        }
      }

      renderer.render(this.scene, camera);
    }
    renderer.setScissorTest(false);
  }
}
