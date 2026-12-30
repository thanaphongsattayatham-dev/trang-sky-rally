import { landmarks } from './spectacle.js';
/** Shared sky course. The whole route is built before the first start. */
import * as T from 'three';
import { CONFIG } from '../config.js';
import { routeAt } from './tv-route.js';
import { metersAt } from './tv-physics.js';

const C = CONFIG.gameplay;
const length = metersAt(C.raceDurationSec);
const MAX_Z = 155;
const box = new T.BoxGeometry();
const ball = new T.SphereGeometry(1, 12, 8);
const gem = new T.DodecahedronGeometry(1, 0);
const cone = new T.ConeGeometry(1, 1, 7);
const pillar = new T.CylinderGeometry(0.83, 1, 1, 8);
const sunlit = new T.MeshLambertMaterial({ flatShading: true });
const light = new T.MeshBasicMaterial();

// One draw call per geometry/material pair, independent of number of props.
class Batch {
  constructor(side = 0) {
    this.side = side;
    this.items = new Map();
  }
  add(geometry, color, x, y, z, sx, sy, sz, ry = 0, rz = 0, flat = false) {
    const key = geometry.id * 2 + Number(flat);
    if (!this.items.has(key)) this.items.set(key, { geometry, flat, parts: [] });
    const pose = new T.Object3D();
    if (this.side) {
      const point = routeAt(-z, x + this.side * 10);
      y += point.y;
      x = point.x;
      z = point.z;
      ry += point.yaw;
    }
    pose.position.set(x, y, z);
    pose.scale.set(sx, sy, sz);
    pose.rotation.set(0, ry, rz);
    pose.updateMatrix();
    this.items.get(key).parts.push([pose.matrix, new T.Color(color)]);
  }
  group() {
    const root = new T.Group();
    for (const { geometry, flat, parts } of this.items.values()) {
      const mesh = new T.InstancedMesh(geometry, flat ? light : sunlit, parts.length);
      parts.forEach(([matrix, color], i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });
      root.add(mesh);
    }
    return root;
  }
}

function scenery(biome, start, end) {
  const sections = [];
  let left, right, from;
  const flush = (to) =>
    sections.push({ start: from, end: to, group: new T.Group().add(left.group(), right.group()) });
  let seed = 91 + biome;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (let s = start; s < end; s += 7) {
    // Preserve the same random sequence, but cull whole sections behind the pilot.
    if (!left || s - from >= 112) {
      if (left) flush(s);
      from = s;
      left = new Batch(-1);
      right = new Batch(1);
    }
    for (const side of [-1, 1]) {
      const batch = side < 0 ? left : right;
      const z = -s - random() * 4;
      const x = side * (4.8 + random() * 4);
      const h = 5 + random() * 14;
      const outer = x + side * (12 + random() * 15);
      const col = [0xcb6440, 0x79bfe4, 0x6192c1, 0x65489c][biome];
      batch.add(gem, col, outer, -9, z, 12, 12 + h, 14, random());
      if (biome === 0) {
        // Strata, cap rocks and saguaro cacti.
        for (let j = 0; j < 4; j++) {
          const r = (j === 3 ? 4.5 : 3.8) + random() * 0.7;
          batch.add(
            pillar,
            [0xb74629, 0xe8793e, 0xc65531, 0xffaf67][j],
            x,
            ((j + 0.5) * h) / 4 - 6,
            z,
            r,
            h / 4 + 0.05,
            r,
            0.15 * j,
          );
        }
        const cx = side * (1.7 + random());
        batch.add(pillar, 0x238966, cx, 0, z + 3, 0.5, 5.9, 0.5);
        batch.add(box, 0x46ac74, cx + side * 0.6, 0.65, z + 3, 1.1, 0.55, 0.48);
        batch.add(pillar, 0x398d64, cx + side * 1.15, 1.32, z + 3, 0.31, 1.75, 0.31);
        batch.add(gem, 0xff5872, cx, 3.1, z + 3, 0.37, 0.4, 0.37);
      } else if (biome === 1) {
        const palette = [0xff5575, 0xffba30, 0x249ee9, 0x31c98c];
        const rot = side * -0.25;
        const bh = h * 0.65 + 3;
        batch.add(box, 0xfff5dc, x, bh / 2 - 0.8, z, 5.4, bh, 1.5, rot);
        batch.add(box, 0x273555, x, bh / 2 - 0.8, z + 0.83, 5.35, 0.17, 0.18, rot);
        for (const [dx, dy] of [
          [-1.3, 0.8],
          [1.3, 0.8],
          [0, 0.65],
          [-1.3, 0.25],
          [1.3, 0.25],
        ]) {
          batch.add(
            ball,
            0x282039,
            x + dx * Math.cos(rot) + Math.sin(rot) * 0.82,
            dy * bh - 0.8,
            z + Math.cos(rot) * 0.82 - dx * Math.sin(rot),
            0.49,
            0.49,
            0.22,
            rot,
          );
        }
        for (let j = 0; j < 5; j++) {
          batch.add(box, palette[(j + Math.floor(s)) % 4], side * 11, j * 2.9, z, 6.3, 2.85, 6.4, 0.14 * j);
        }
        batch.add(gem, palette[Math.floor(random() * 4)], side * 2.1, 0, z - 3, 1.7, 1.7, 1.7);
      } else if (biome === 2) {
        for (let j = 0; j < 2; j++) {
          const tx = j ? x : side * 3.3,
            tz = z + j * 3.4;
          const k = j ? h / 10 : 0.65;
          batch.add(pillar, 0x5a3850, tx, 0, tz, 0.52, 5, 0.52);
          for (let layer = 0; layer < 3; layer++) {
            const r = k * (3.4 - layer * 0.55);
            batch.add(cone, 0x176c86, tx, k * (3 + layer * 2.5), tz, r, 5 * k, r);
            batch.add(cone, 0xf0fbff, tx, k * (3.9 + layer * 2.5), tz, r * 0.86, 4.4 * k, r * 0.86);
          }
        }
        batch.add(gem, 0xd5edff, x, -2, z, 5.6, 3.4, 5);
        batch.add(cone, 0xf3faff, outer, 7 + h * 0.6, z, 7, 14, 7);
      } else {
        batch.add(pillar, 0x362465, x, h / 2 - 5, z, 3.5, h, 3.5);
        batch.add(pillar, 0xa779d9, x, h - 5, z, 3.85, 0.8, 3.85);
        const lx = side * 2.1;
        batch.add(pillar, 0x241d4a, lx, 2, z, 0.25, 9, 0.25);
        for (let j = 0; j < 2; j++) {
          batch.add(ball, j ? 0xffbb43 : 0xff7259, lx, 3.8 + 2.2 * j, z, 1.28, 1.08, 1.28, 0, 0, true);
          batch.add(pillar, 0x582757, lx, 4.9 + j * 2.2, z, 0.58, 0.26, 0.58);
        }
        batch.add(ball, 0xffdd89, x, h - 2.2, z, 1.4, 1.8, 1.4, 0, 0, true);
        batch.add(gem, 0xffe69b, outer, 12 + random() * 13, z, 0.45, 0.45, 0.45, 0, 0, true);
      }
    }
  }
  flush(end);
  return sections;
}

function runwayTexture(tint) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1024;
  const c = canvas.getContext('2d');
  c.fillStyle = '#203e68';
  c.fillRect(0, 0, 768, 1024);
  const stripe = c.createLinearGradient(0, 0, 768, 0);
  stripe.addColorStop(0, tint);
  stripe.addColorStop(0.12, '#477697');
  stripe.addColorStop(0.5, '#285285');
  stripe.addColorStop(0.88, '#477697');
  stripe.addColorStop(1, tint);
  c.fillStyle = stripe;
  c.globalAlpha = 0.52;
  c.fillRect(0, 0, 768, 1024);
  c.fillStyle = tint;
  c.globalAlpha = 0.11;
  c.fillRect(256, 0, 256, 1024);
  c.globalAlpha = 0.38;
  c.fillStyle = '#a3e6ff';
  for (let y = 0; y < 1024; y += 128) c.fillRect(0, y, 768, 2);
  for (const x of [256, 512]) {
    c.fillRect(x - 1, 0, 2, 1024);
    for (let y = 0; y < 1024; y += 256) c.fillRect(x - 4, y + 18, 8, 148);
  }
  c.globalAlpha = 1;
  for (const x of [0, 750]) {
    c.fillStyle = tint;
    c.fillRect(x, 0, 18, 1024);
    c.fillStyle = '#fff';
    c.fillRect(x + 7, 0, 4, 1024);
    for (let j = 0; j < 4; j++) c.fillRect(x, j * 256, 18, 82);
  }
  c.globalAlpha = 0.28;
  c.strokeStyle = tint;
  c.lineWidth = 11;
  for (const x of [128, 384, 640]) {
    for (const y of [455, 490]) {
      c.beginPath();
      c.moveTo(x - 52, y);
      c.lineTo(x, y - 24);
      c.lineTo(x + 52, y);
      c.stroke();
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  map.repeat.y = (length + 220) / 20;
  map.anisotropy = 4;
  return map;
}

function sky() {
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new T.Color() },
      mid: { value: new T.Color() },
      horizon: { value: new T.Color() },
      night: { value: 0 },
    },
    vertexShader:
      'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      varying vec3 v;
      uniform vec3 top,mid,horizon;
      uniform float night;
      void main(){
        vec3 d=normalize(v);
        float f=d.y;
        vec3 col=mix(horizon,mid,smoothstep(-.18,.04,f));
        col=mix(col,top,smoothstep(-.01,.20,f));
        float sun=length(d.xy-vec2(-.275,.016));
        col+=vec3(1.,.77,.34)*(.22*exp(-sun*11.)+.95*(1.-smoothstep(.043,.045,sun)));
        vec2 uv=d.xy*140.;
        float p=fract(sin(dot(floor(uv),vec2(91.7,23.1)))*4096.);
        col+=night*step(.973,p)*(1.-smoothstep(.02,.18,length(fract(uv)-.5)));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
  return new T.Mesh(new T.SphereGeometry(225, 32, 16), mat);
}

export class WorldManager {
  constructor(scene, mobile = false) {
    this.sky = sky();
    // Let solid terrain occlude the sky shader before it runs.
    this.sky.renderOrder = 100;
    scene.add(this.sky);
    this.strips = C.pilots.map(({ color }) => {
      const mesh = new T.Mesh(
        new T.PlaneGeometry(1, 1, 1, Math.ceil((length + 220) / 3)),
        new T.MeshBasicMaterial({ map: runwayTexture(color) }),
      );
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    this.firstTrack = this.strips[0].material.map;
    this.sharedTrack = runwayTexture('#82ecff');
    this.fields = CONFIG.biomes.flatMap((b, i) => {
      const t = C.raceDurationSec / CONFIG.biomes.length;
      const start = i ? metersAt(i * t) : -22,
        end = metersAt((i + 1) * t) + (i === CONFIG.biomes.length - 1 ? 160 : 0);
      const sections = scenery(i, start, end);
      for (const { group } of sections) {
        scene.add(group);
        group.updateMatrixWorld(true);
        group.traverse((node) => (node.matrixAutoUpdate = false));
      }
      return sections;
    });
    const clouds = new Batch();
    const cloudShape = mobile ? new T.SphereGeometry(1, 8, 5) : ball;
    for (let i = 0; i < 38; i++) {
      const x = Math.sin(i * 4.1) * 118,
        y = 8 + ((i * 13) % 25),
        z = -75 - ((i * 31) % 103);
      const k = 2.8 + (i % 4);
      for (let j = -1; j <= 1; j++) {
        clouds.add(
          cloudShape,
          0xfff9e7,
          x + j * k * 1.65,
          y - Math.abs(j) * 1.2,
          z,
          k * 1.64,
          k * (j ? 0.61 : 1),
          k,
        );
      }
    }
    this.clouds = clouds.group();
    scene.add(this.clouds);
    const floor = new T.Mesh(new T.PlaneGeometry(480, 300), new T.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -3, -80);
    this.floor = floor;
    scene.add(floor);
    this.goal = new T.Group();
    const check = new Batch();
    for (let i = 0; i < 48; i++)
      for (let j = 0; j < 3; j++) {
        check.add(box, (i + j) % 2 ? 0x14253e : 0xffffff, i - 23.5, 0.045, j - 1, 1.01, 0.06, 1.01, 0, 0, true);
      }
    // Elevated finish gantry and approach lights leave all lanes unobstructed.
    for (const side of [-1, 1]) {
      check.add(box, 0x142549, side * 23, 4.4, 0, 1.6, 9, 0.9);
      check.add(box, 0xffcf36, side * 23, 4.4, 0.53, 0.62, 9, 0.25, 0, 0, true);
      for (let i = 0; i < 15; i++)
        check.add(box, i % 3 ? 0x43ffdc : 0xffdd31, side * 22, 0.24, 4 + i * 4, 1, 0.36, 1.6, 0, 0, true);
    }
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 2; j++)
        check.add(
          box,
          (i + j) % 2 ? 0x101d38 : 0xfffcf0,
          i * 2 - 23,
          8 + j * 0.95,
          0,
          2,
          0.96,
          0.6,
          0,
          0,
          true,
        );
    this.goal.add(check.group());
    const finish = routeAt(length);
    this.goal.position.set(finish.x, 0, finish.z);
    scene.add(this.goal);
    this.tint = new T.Color();
    this.layout(4);
    this.showLandmarks = landmarks(scene, Batch, { box, ball, gem, cone });
  }

  layout(count) {
    this.width = [0, 20, 17.5, 15, 12.5][count] ?? Math.max(5.8, 52 / count);
    this.total = this.width * count;
    this.count = count;
    this.strips[0].material.map = count === 1 ? this.sharedTrack : this.firstTrack;
    this.strips.forEach((strip, i) => {
      strip.visible = i < count;
      if (!strip.visible) return;
      const { position, uv } = strip.geometry.attributes;
      for (let v = 0; v < position.count; v++) {
        const d = uv.getY(v) * (length + 220) - 30;
        const point = routeAt(d, this.center(i) + (uv.getX(v) - 0.5) * (this.width - 0.52));
        position.setXYZ(v, point.x, point.y, point.z);
      }
      position.needsUpdate = true;
    });
    this.goal.scale.x = this.total / 48;
    for (const { group } of this.fields) {
      group.children[0].position.x = 10 - this.total / 2;
      group.children[1].position.x = this.total / 2 - 10;
      for (const child of group.children) child.updateMatrix();
    }
  }

  center(i) {
    return (i - (this.count - 1) / 2) * this.width;
  }
  x(i, lane) {
    return this.center(i) + ((lane - 1) * (this.width - 0.52)) / 3;
  }

  update(distance, index, dt, scene, cutSide = 0, broadcast = false) {
    const alpha = this.index == null ? 1 : 1 - Math.exp(-dt * 4.6);
    this.index = index;
    const b = CONFIG.biomes[index],
      u = this.sky.material.uniforms;
    u.top.value.lerp(this.tint.set(b.skyTop), alpha);
    u.mid.value.lerp(this.tint.set(b.skyMid), alpha);
    u.horizon.value.lerp(this.tint.set(b.skyHorizon), alpha);
    u.night.value += ((index === 3 ? 1 : 0) - u.night.value) * alpha;
    this.floor.material.color.lerp(this.tint.set(b.groundColor), alpha);
    scene.fog.color.lerp(this.tint.set(b.fogColor), alpha);
    const here = routeAt(distance);
    this.clouds.position.set(here.x, 0, here.z);
    this.floor.position.set(here.x, -3, here.z - (broadcast ? 0 : 80));
    for (const { group, start, end } of this.fields) {
      group.visible = start - distance < MAX_Z && end - distance > (broadcast ? -150 : -36);
      group.children[0].visible = cutSide !== -1;
      group.children[1].visible = cutSide !== 1;
    }
    this.goal.visible = distance > length - MAX_Z;
  }
}
