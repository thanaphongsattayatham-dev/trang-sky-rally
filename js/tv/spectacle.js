import * as T from 'three';
import { routeAt } from './tv-route.js';

// Local axes at each landmark follow the course tangent. The race clock is
// shared by every viewport, including pilots on different sections.
export function landmarks(scene, Batch, { box, ball, gem, cone }) {
  const sets = [];
  const white = 0xfff9dd,
    red = 0xff3942,
    gold = 0xffc72a,
    blue = 0x136ada,
    ink = 0x162456,
    ice = 0x6ee3ff;
  function stage(d) {
    const root = new T.Group(),
      at = routeAt(d);
    root.position.set(at.x, at.y, at.z);
    root.rotation.y = at.yaw;
    scene.add(root);
    const actions = [];
    sets.push({ root, d, actions });
    return (build, animate) => {
      const batch = new Batch();
      build((shape, c, x, y, z, w, h = w, l = w, angle = 0, glow = false) =>
        batch.add(shape, c, x, y, z, w, h, l, 0, angle, glow),
      );
      const part = batch.group();
      root.add(part);
      if (animate) actions.push((t) => animate(part, t));
      return part;
    };
  }
  for (const d of [167, 307]) {
    const add = stage(d);
    add((draw) => {
      for (let i = 0; i <= 18; i++) {
        const a = (i * Math.PI) / 18;
        draw(
          gem,
          [0xd55128, 0xfb8242, 0xffaf62][i % 3],
          15 * Math.cos(a),
          15 * Math.sin(a) - 1,
          0,
          3.1,
          3.15,
          4,
          i * 0.41,
        );
      }
      if (d === 307) {
        for (let i = -8; i <= 8; i++) {
          if (Math.abs(i) < 4) continue;
          draw(box, 0x663123, i * 3, -0.5, 1, 2.8, 0.7, 6, i * 0.09);
          draw(box, 0xd79949, i * 3, 1, 1, 0.4, 4, 0.4);
        }
      }
      if (d === 167) {
        draw(box, ink, 0, 15, 0, 71, 1, 4);
        for (let i = -8; i <= 8; i++) draw(box, gold, 4 * i, 15, 2.1, 2, 0.38, 0.14);
      }
    });
    if (d === 167)
      add(
        (draw) => {
          for (let i = -4; i <= 4; i++) {
            const x = 6 * i;
            draw(box, i === 4 ? red : blue, x, 17.5, 0, 5.7, 3, 3);
            draw(box, white, x, 19, 0, 5.8, 0.44, 3.3);
            for (const side of [-1, 1]) {
              draw(box, ice, x + side * 1.28, 18, 1.52, 1.6, 1, 0.15, 0, true);
              draw(ball, ink, x + side * 1.7, 16, 1, 0.66, 0.66, 0.66);
            }
          }
          draw(box, ink, 26, 19.5, 0, 1.3, 2, 1.4);
          for (let j = 0; j < 5; j++) draw(ball, white, 26 - j * 1.8, 21 + j, 0, 0.6 + j * 0.24);
        },
        (obj, t) => (obj.position.x = 11 * Math.sin(t * 1.6)),
      );
  }
  for (const d of [600, 710, 953]) {
    const add = stage(d);
    if (d !== 710)
      add((draw) => {
        for (const s of [-1, 1])
          for (let i = 0; i < 6; i++) {
            draw(box, [blue, red, gold][i % 3], s * 14, i * 4, 0, 6, 3.86, 8);
            for (let j = -1; j <= 1; j++) draw(box, white, s * 14 + j * 1.6, i * 4, 4.1, 1.2, 2, 0.15);
          }
        draw(box, blue, 0, 14, 0, 23, 4, 7);
        for (let j = -5; j <= 5; j++) draw(box, j % 2 ? white : gold, j * 2, 14, 3.6, 1.7, 2, 0.18);
      });
    else {
      add(
        (draw) => {
          draw(box, red, 0, 15, 0, 12, 7, 6);
          draw(box, gold, 0, 15, 3.1, 5, 3, 0.25);
          draw(box, blue, 0, 22, 0, 11, 6, 6);
          draw(box, ink, 0, 22, 3.1, 9, 4, 0.4);
          for (const s of [-1, 1]) {
            draw(box, ice, s * 2.6, 22.6, 3.5, 1.5, 1.4, 0.2, 0, true);
            draw(box, ice, s * 0.68, 21, 3.5, 1.5, 0.32, 0.2, s * 0.31, true);
            draw(box, blue, 8 * s, 16, 0, 4, 8, 4, s * 0.41);
            draw(ball, gold, 9.8 * s, 12.2, 0, 2.2);
          }
          draw(box, ink, 0, 26, 0, 0.45, 3, 0.45);
          draw(ball, red, 0, 28, 0, 1.2);
        },
        (o, t) => {
          o.scale.y = 0.8;
          o.position.y = 0.65 * Math.abs(Math.sin(t * 3));
          o.rotation.z = 0.065 * Math.sin(t * 3);
        },
      );
      for (const s of [-1, 1])
        add(
          (draw) => {
            draw(box, ink, 9 * s, 9, 0, 11, 3, 3, -s * 0.63);
            draw(box, blue, 13 * s, 3, 0, 4, 10, 4);
            draw(box, red, 13 * s, 0, 1, 5, 3, 7);
          },
          (o, t) => {
            o.position.z = s * 3 * Math.cos(t * 3);
            o.position.y = 2 * Math.max(0, s * Math.sin(t * 3));
          },
        );
    }
  }
  for (const d of [1150, 1610]) {
    const add = stage(d);
    add((draw) => {
      for (let i = 0; i <= 16; i++) {
        const a = (i * Math.PI) / 16;
        draw(gem, i % 2 ? ice : 0xdaffff, 15 * Math.cos(a), 16 * Math.sin(a) - 1, 0, 3.4, 3, 6);
        if (i > 4 && i < 12) draw(cone, 0xb7f8ff, 13 * Math.cos(a), 15 * Math.sin(a) - 2, 3, 1, 4, 1, Math.PI);
      }
    });
    for (const s of [-1, 1]) {
      add(
        (draw) => {
          draw(ball, ink, 0, 0, 0, 1.45, 2, 1.35);
          draw(ball, white, 0, -0.25, 0.71, 1.18, 1.4, 0.78);
          draw(cone, gold, 0, 0.51, 1.51, 0.42, 0.8, 0.4, -1.56);
          for (const x of [-1, 1]) {
            draw(ball, white, x * 0.49, 0.92, 1.17, 0.38);
            draw(ball, ink, x * 0.49, 0.96, 1.49, 0.15);
            draw(ball, ink, x * 1.52, 0.15, 0, 0.36, 1.12, 0.68, x * 0.82);
            draw(ball, gold, x * 0.7, -1.8, 0.35, 0.58, 0.32, 0.83);
          }
        },
        (o, t) => {
          o.position.set(10.85 * s, 2 + 4 * Math.abs(Math.sin(t * 2.9 + s)), 9);
          o.rotation.z = 0.2 * Math.sin(t * 4);
        },
      );
      add(
        (draw) => {
          for (let j = 0; j < 20; j++)
            draw(gem, 0xe8faff, s * (11 + ((j * 7) % 12)), j * 0.64, 1 - j * 0.7, 1 + (j % 4) * 0.6);
        },
        (o, t) => (o.position.y = 10 - ((t * 12 + 10 * s + 20) % 25)),
      );
    }
  }
  for (const d of [1850, 2160, 2395]) {
    const add = stage(d);
    add(
      (draw) => {
        for (let i = 0; i < 14; i++) {
          const x = (i % 2 ? 1 : -1) * (10.7 + ((i * 7) % 5));
          draw(ball, i % 3 ? 0xff7438 : gold, x, 3 + i * 1.4, -i, 1, 1.4, 1, 0, true);
          draw(box, gold, x, 1.45 + i * 1.4, -i, 0.7, 0.4, 0.7, 0, true);
        }
      },
      (o, t) => (o.position.y = 2 + 2 * Math.sin(t)),
    );
    for (let i = 0; i < 2; i++)
      add(
        (draw) => {
          for (let j = 0; j < 26; j++) {
            const a = j * 2.4;
            draw(
              gem,
              [gold, 0xff4aae, ice][(i + j) % 3],
              8 * Math.cos(a),
              8 * Math.sin(a),
              2 * Math.sin(j),
              0.37,
              0.93,
              0.4,
              a - 1.57,
              true,
            );
          }
        },
        (o, t) => {
          const u = (t * 0.63 + i * 0.49) % 1;
          o.position.set(i ? 14 : -14, 17 + u * 5, -8);
          o.scale.setScalar(Math.sqrt(u));
          o.visible = u < 0.82;
        },
      );
    if (d === 2160)
      for (let i = 0; i < 19; i++) {
        add(
          (draw) => {
            draw(gem, i % 2 ? red : 0xff7629, 0, 0, 0, 2 - i * 0.045, 2 - i * 0.045, 2 - i * 0.045);
            draw(cone, gold, 0, 1.66, 0, 0.7, 1.6, 0.68, 0.33);
            if (i === 0) {
              draw(box, red, 0, -0.5, 1, 4, 2, 3);
              for (const s of [-1, 1]) {
                draw(ball, white, s * 1.28, 0.62, 1.5, 0.78);
                draw(ball, ink, s * 1.28, 0.6, 2.12, 0.38);
                draw(cone, gold, s * 1.32, 2.35, 0, 0.56, 3, 0.5, -s * 0.46);
                draw(box, gold, s * 2.4, -0.64, 2, 2, 0.18, 0.2, s * 0.25);
              }
            }
          },
          (o, t) => {
            o.position.set(
              16 - i * 1.78 + 3 * Math.sin(t),
              15 + 2.6 * Math.sin(t * 3 - i * 0.52),
              Math.sin(i * 0.45 + t) * 2,
            );
            o.rotation.z = 0.32 * Math.cos(t * 3 - i * 0.52);
          },
        );
      }
  }
  return (d, t, active, cameraOffset = null) => {
    for (const set of sets) {
      const gap = set.d - d;
      set.root.visible =
        active &&
        (cameraOffset == null
          ? gap < 150 && gap > -2
          : Math.abs(gap) < 150 &&
            (gap > Math.max(0, cameraOffset) + 9 || gap < Math.min(0, cameraOffset) - 9));
      if (set.root.visible) for (const animate of set.actions) animate(t);
    }
  };
}
