import * as T from 'three';
import { routeAt } from './tv-route.js';
import { heightAt } from './race-skills.js';
import { maskAt } from './arcade.js';

function part(root, geo, color, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color }));
  m.position.set(x, y, z);
  root.add(m);
  return m;
}
function cube(root, color, w, h, d, x = 0, y = 0, z = 0) {
  return part(root, new T.BoxGeometry(w, h, d), color, x, y, z);
}
function question() {
  const group = new T.Group();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d');
  c.fillStyle = '#361386';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#a948ff';
  c.fillRect(5, 5, 118, 118);
  c.fillStyle = '#471397';
  c.fillRect(10, 10, 108, 108);
  c.fillStyle = '#fff99c';
  c.font = '1000 115px Arial';
  c.textAlign = 'center';
  c.fillText('?', 64, 105);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const box = new T.Mesh(new T.BoxGeometry(2.86, 2.86, 2.86), new T.MeshBasicMaterial({ map }));
  group.add(box);
  group.add(
    new T.LineSegments(new T.EdgesGeometry(box.geometry), new T.LineBasicMaterial({ color: 0xfff4bd })),
  );
  return group;
}
function incident(kind) {
  const group = new T.Group();
  if (kind === 'laser') {
    for (const side of [-1, 1]) cube(group, 0x40165b, 0.45, 5, 0.55, side * 2.45, 2.5);
    for (const y of [1, 2.4, 3.8]) {
      cube(group, 0xff004e, 4.9, 0.46, 0.33, 0, y);
      cube(group, 0xffead0, 4.9, 0.16, 0.12, 0, y, 0.22);
    }
  } else if (kind === 'jet') {
    const body = part(group, new T.CapsuleGeometry(0.95, 6, 5, 10), 0xfaf8ff, 0, 2.2);
    body.rotation.z = Math.PI / 2;
    cube(group, 0xf43b57, 6.7, 0.34, 1.97, 0, 2.2);
    cube(group, 0x173763, 1.8, 0.64, 1.87, 2, 2.44);
    cube(group, 0xf43b57, 0.98, 2.7, 0.4, -2.9, 3.15).rotation.z = 0.3;
    cube(group, 0xeefeff, 2.1, 0.28, 7, 0, 2).rotation.y = 0.14;
    for (const z of [-2, 2]) cube(group, 0x213056, 1.5, 0.91, 0.87, 0.22, 1.5, z);
  } else if (kind === 'wind') {
    for (let i = 0; i < 3; i++)
      part(group, new T.TorusGeometry(2.48, 0.085, 6, 28), 0x80fff9, 0, 2.42, -i * 2.4);
  } else if (kind === 'cave') {
    cube(group, 0x3a244b, 24, 1.5, 5, 0, 7.8);
    for (const s of [-1, 1]) cube(group, 0x563358, 1.5, 8, 5, s * 11.4, 4);
    for (let i = 0; i < 13; i++) part(group, new T.OctahedronGeometry(0.95), 0xa56c75, i * 1.73 - 10.4, 6.7, 2);
  } else if (kind === 'lava') {
    for (let i = 0; i < 7; i++) {
      const rock = part(
        group,
        new T.DodecahedronGeometry(i === 0 ? 2.22 : 0.53),
        i % 2 ? 0xffcb23 : 0xff5312,
        Math.sin(i * 5) * i * 0.38,
        2 + i * 0.64,
        0,
      );
      rock.rotation.set(i, 2 * i, 0.3);
    }
    part(group, new T.DodecahedronGeometry(2.07), 0x5b263d, 0, 2, 0.33);
  }
  return group;
}

// Draw each viewport from the current pilot's uncollected course. Geometry is shared.
export class ArcadeScene {
  constructor(scene, world, mobile = false) {
    this.world = world;
    this.root = new T.Group();
    scene.add(this.root);
    this.obj = new T.Object3D();
    const geom = new T.TorusGeometry(0.89, 0.155, mobile ? 5 : 7, mobile ? 22 : 26);
    const colors = [];
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i),
        z = pos.getZ(i);
      const col = new T.Color(z < 0.04 ? 0xde7409 : y > 0.32 ? 0xfffcb2 : y < -0.4 ? 0xffac0a : 0xffdc2c);
      colors.push(col.r, col.g, col.b);
    }
    geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    this.hoops = new T.InstancedMesh(geom, new T.MeshBasicMaterial({ vertexColors: true }), 100);
    this.hoops.frustumCulled = false;
    this.hoops.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.root.add(this.hoops);
    this.box = question();
    this.root.add(this.box);
    this.effects = Object.fromEntries(
      ['lava', 'cave', 'wind', 'jet', 'laser'].map((key) => [key, incident(key)]),
    );
    this.root.add(...Object.values(this.effects));
    this.debris = part(this.root, new T.DodecahedronGeometry(2.13), 0x743845);
    this.fans = Array.from({ length: 4 }, () => {
      const fan = new T.Group();
      for (let i = 0; i < 6; i++) {
        const circle = part(
          fan,
          new T.TorusGeometry(0.46 + i * 0.36, 0.16, 5, 21, 5.5),
          i % 2 ? 0xb170ff : 0x6e228f,
          0,
          0.4 + i * 0.68,
        );
        circle.rotation.x = -1.38;
      }
      this.root.add(fan);
      return fan;
    });
    this.fast = new T.Group();
    for (let i = 0; i < 4; i++)
      for (const side of [-1, 1]) {
        const arm = cube(
          this.fast,
          i % 2 ? 0x68fff4 : 0xfbff67,
          2.6,
          0.09,
          0.77,
          side * 1.03,
          0.14,
          2 + i * 2.2,
        );
        arm.rotation.y = -side * 0.56;
      }
    this.root.add(this.fast);
  }
  place(obj, d, lane, y) {
    const at = routeAt(d, this.world.x(0, lane));
    obj.position.set(at.x, y + at.y, at.z);
    obj.rotation.set(0, at.yaw, 0);
    obj.visible = true;
  }
  draw(p, course, time, storms, front, cameraOffset = 0) {
    this.root.visible = !!p;
    if (!p) return;
    for (const obj of Object.values(this.effects)) obj.visible = false;
    this.fast.visible = this.debris.visible = this.box.visible = false;
    let count = 0;
    for (let i = p.nextRow; i < course.length; i++) {
      const row = course[i],
        gap = -row.z - p.distance;
      if (gap > 175) break;
      const trail = row.trail || [];
      for (let j = i === p.nextRow ? p.trailIndex : 0; j < trail.length; j++) {
        const ring = trail[j];
        const distance = ring.d - p.distance;
        if (distance > 110) break;
        if (cameraOffset > 0 && distance < cameraOffset + 3) continue;
        const mask = maskAt(p, row, ring),
          height = heightAt(p.sky, ring.d);
        if (ring.prize >= 0) {
          this.place(this.box, ring.d, ring.prize, height + 2.12 + 0.16 * Math.sin(time * 5));
          this.box.rotation.y += time * 1.8;
          this.box.rotation.z = 0.15;
        }
        for (let lane = 0; lane < 3; lane++) {
          if (!(mask & (1 << lane))) continue;
          this.place(this.obj, ring.d, lane, height + 1.88 + 0.1 * Math.sin(time * 4 + ring.d * 0.16));
          const pull = p.magnetUntil > time ? Math.max(0, 1 - distance / 25) : 0;
          if (pull) {
            const target = routeAt(ring.d, this.world.x(0, p.lane));
            this.obj.position.y +=
              Math.sin(Math.PI * pull) * 1.7 + (target.y - this.obj.position.y + height + 1.88) * pull;
            this.obj.position.x += (target.x - this.obj.position.x) * pull;
            this.obj.position.z += (target.z - this.obj.position.z) * pull;
          }
          this.obj.rotation.y += 0.17 * Math.sin(time * 3 + ring.d * 0.12);
          this.obj.updateMatrix();
          this.hoops.setMatrixAt(count++, this.obj.matrix);
        }
      }
      if (gap > 120 || (cameraOffset > 0 && gap < cameraOffset + 3)) continue;
      if (row.shortcut != null) this.place(this.fast, -row.z, row.shortcut, 0);
      if (!row.event) continue;
      // All cameras see the same obstruction settle as the first aircraft approaches.
      const leadGap = -row.z - front;
      const obj = this.effects[row.event],
        fall = T.MathUtils.smoothstep(leadGap, 21, 88);
      this.place(obj, -row.z, row.danger, 0);
      if (row.event === 'cave') {
        this.place(obj, -row.z, 1, 0);
        this.place(this.debris, -row.z, row.danger, 2 + fall * 5);
        this.debris.rotation.x = fall * 6;
      } else if (row.event === 'jet') {
        obj.translateX((row.danger === 2 ? 1 : -1) * fall * 20);
        obj.position.y += fall * 6;
        if (row.danger === 2) obj.rotation.y += Math.PI;
      } else if (row.event === 'laser') {
        obj.scale.y = leadGap < 32 ? 1 : 0.62 + 0.38 * Math.sin(leadGap * 0.25);
      } else if (row.event === 'lava') {
        obj.position.y += fall * 13;
        obj.rotation.y += fall * 5;
      } else if (row.event === 'wind') {
        this.place(obj, -row.z, row.windLane, 0);
      }
    }
    this.hoops.count = count;
    this.hoops.instanceMatrix.needsUpdate = true;
    for (const [index, mesh] of this.fans.entries()) {
      const storm = storms[index];
      mesh.visible = false;
      if (!storm || storm.sky !== p.sky?.id || storm.d < p.distance - 6 || storm.d > p.distance + 100) continue;
      this.place(mesh, storm.d, storm.lane, heightAt(p.sky, storm.d));
      mesh.rotation.y = time * 8;
    }
  }
}
