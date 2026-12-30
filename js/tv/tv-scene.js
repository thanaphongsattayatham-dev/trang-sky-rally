import { routeAt, bankAt } from './tv-route.js';
import * as T from 'three';
import { CONFIG } from '../config.js';
import { createPaperPlaneMesh } from '../plane-models.js';
import { WorldManager } from './tv-world.js';
import { laneAt, biomeAt, viewport, cameraPilots, formationOffset } from './tv-physics.js';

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

// Four sets of reusable gates. No geometry, materials or textures are
// constructed when a gate approaches or the biome changes.
function gatePool(scene) {
  const ring = makeRing(),
    boost = makeBoost(),
    hit = makeBlock();
  return Array.from({ length: RULES.maxActivePlanes }, () =>
    Array.from({ length: 7 }, () => {
      const row = { ring: ring.clone(), boost: boost.clone(), hit: hit.clone() };
      for (const obj of Object.values(row)) scene.add(obj);
      return row;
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
  ctx.font = '900 85px Arial';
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
  constructor(canvas) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(42, 16 / 9, 0.4, 280);
    this.scene.fog = new T.Fog(0xffdcb4, 39, 156);
    const hemi = new T.HemisphereLight(0xfffbf3, 0xb1cbff, 1.75);
    const sun = new T.DirectionalLight(0xfff0d4, 2.05);
    sun.position.set(-24, 36, 15);
    this.scene.add(hemi, sun);
    this.world = new WorldManager(this.scene);
    this.pool = gatePool(this.scene);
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
      const width = Math.max(1, canvas.clientWidth);
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1920 / width, 1.5));
      this.renderer.setSize(width, Math.max(1, canvas.clientHeight), false);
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
    const tag = makeNumber(p.slot);
    root.add(tag);
    return { root, plane, trail, shadow, pad, tag, id: p.launchId, history: new Float32Array(18), lastX: null };
  }

  _removeAircraft(f) {
    this.scene.remove(f.root);
    f.plane.userData.disposed = true;
    f.root.traverse((node) => {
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
    const turbo = p.turboUntil > t;
    const scale = Math.min(this.split ? 1.08 : 1.35, (this.world.width - 0.52) / 11.8);
    const lift = flying ? Math.min(1, t * 2.5) : 0;
    const y = 1.55 + bob + 0.45 * lift + (hit ? 0.9 * Math.sin(since * Math.PI * 2) : 0);
    const { plane, trail, root, pad, tag, history } = f;
    f.lateral = x;
    const point = routeAt(this.split ? p.distance : 0, x);
    root.position.set(point.x, 0, point.z);
    root.rotation.y = point.yaw;
    plane.scale.setScalar(scale);
    plane.position.set(0, y, 0);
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
      mesh.material.color.set(p.burstUntil > t ? '#ffffc0' : turbo ? '#51ffeb' : RULES.pilots[slot].color);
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
    sparks.material.color.set(power ? 0x92fff2 : 0xffed68);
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

  update(dt, players, course, time, phase) {
    this.clock += dt;
    const count = players.length;
    const renderer = this.renderer;
    renderer.info.reset();
    const split = (this.split = phase === 'flying' || phase === 'countdown');
    const views = cameraPilots(players);
    const tracks = split ? 1 : count;
    if (tracks !== this.world.count) this.world.layout(tracks);
    while (this.fleet.length > count) this._removeAircraft(this.fleet.pop());
    const flying = phase === 'flying';
    for (const fx of this.sparks) fx.visible = false;
    for (const [i, p] of players.entries()) {
      this._positionAircraft(p, i, time, dt, flying && p.finish === null, players);
      if (flying) this.pickupBurst(p, time);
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
      const narrow = camera.aspect < 1.3;
      const zoom = split ? (narrow ? 0.84 : 0.6) : [1, 0.7, 0.82, 0.94, 1][count];
      const here = routeAt(d, split ? hero.lateral * (narrow ? 0.13 : 0.34) : 0);
      camera.position.set(
        here.x + Math.sin(here.yaw) * 37 * zoom,
        2 + 18 * zoom,
        here.z + Math.cos(here.yaw) * 37 * zoom,
      );
      camera.rotation.order = 'YXZ';
      camera.rotation.y = here.yaw;
      camera.rotation.x = -0.282;
      const boosting = split && focus.turboUntil > time && focus.finish === null;
      const burst = boosting && focus.burstUntil > time;
      const kick = split && focus.kickUntil > time && focus.finish === null;
      camera.fov = T.MathUtils.damp(
        camera.fov,
        burst ? 57 : boosting ? 49 : kick ? 45 : 42,
        burst ? 21 : 9,
        dt,
      );
      camera.rotation.z = T.MathUtils.damp(
        camera.rotation.z,
        split ? (focus.lane - laneAt(focus, time)) * 0.045 - bankAt(d) * 0.6 : 0,
        10,
        dt,
      );
      camera.updateProjectionMatrix();
      this.world.update(d, biomeAt(split ? focus.progress : time), split ? 10 : dt, this.scene);
      this.world.sky.position.copy(camera.position);
      for (const [i, f] of this.fleet.entries()) {
        const other = players[i];
        const gap = other.distance - focus.distance;
        const rival = split && other !== focus;

        f.root.visible = !rival || (gap > -12 && gap < 156);

        // Keep the local plane readable during a pass without relocating opponents.
        const dx = Math.abs(f.lateral - hero.lateral);
        const overlap = rival
          ? T.MathUtils.smoothstep(5 - dx, 0, 3) * T.MathUtils.smoothstep(7 - Math.abs(gap), 0, 4)
          : 0;
        const alpha = (1 - 0.58 * overlap) * (rival ? T.MathUtils.clamp((gap + 12) / 6, 0, 1) : 1);
        const { material, edgesMat } = f.plane.userData;
        material.opacity = alpha;
        material.depthWrite = alpha === 1;
        edgesMat.opacity = alpha * 0.28;
        edgesMat.depthWrite = false;
        f.shadow.material.opacity = 0.42 * alpha;
        for (const mesh of f.trail) mesh.material.opacity = alpha * (other.turboUntil > time ? 0.95 : 0.62);
        f.tag.visible = !split || (rival && gap > -5 && gap < 85);
        f.tag.material.opacity = rival ? Math.min(1, (85 - gap) / 30) : 1;
        f.pad.visible = !rival;
      }
      for (let i = 0; i < this.pool.length; i++) {
        const p = split ? (i === 0 ? focus : null) : players[i];
        for (let k = 0; k < this.pool[i].length; k++) {
          const entry = this.pool[i][k];
          const row = p ? course[p.nextRow + k] : null;
          const z = row ? row.z + d : -200;
          const visible = z > -117;
          entry.hit.visible = visible && row.hazard !== null;
          entry.ring.visible = visible && row.type === 'ring';
          entry.boost.visible = visible && row.type === 'boost';
          if (!visible) continue;
          const target = entry[row.type];
          const scale = Math.min(1.34, this.world.width / 12.5);
          const point = routeAt(-row.z, this.world.x(i, row.lane));
          target.position.set(point.x, 2.08 + Math.sin(this.clock * 3 + row.at) * 0.1, point.z);
          target.rotation.y = point.yaw;
          target.scale.setScalar(scale);
          if (entry.hit.visible) {
            const obstacle = routeAt(-row.z, this.world.x(i, row.hazard));
            entry.hit.position.set(obstacle.x, 1.73, obstacle.z);
            entry.hit.rotation.y = obstacle.yaw;
            entry.hit.scale.set(scale, 1, 1);
          }
        }
      }

      renderer.render(this.scene, camera);
    }
    renderer.setScissorTest(false);
  }
}
