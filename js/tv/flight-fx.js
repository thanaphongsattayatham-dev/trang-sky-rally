import * as T from 'three';

// One reusable set per pilot. No particle allocations in the race loop.
export function flightFX(root) {
  const group = new T.Group(),
    pose = new T.Object3D();
  root.add(group);
  function add(geometry, color, count = 0) {
    const mat = new T.MeshBasicMaterial({ color, side: T.DoubleSide });
    const mesh = count ? new T.InstancedMesh(geometry, mat, count) : new T.Mesh(geometry, mat);
    if (count) mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }
  const jets = [-1, 1].map((s) => {
    const jet = add(new T.ConeGeometry(0.44, 4, 8), 0xff6412);
    jet.position.set(s * 0.76, 0, 1.6);
    jet.rotation.x = Math.PI / 2;
    jet.geometry.translate(0, 2, 0);
    const core = add(new T.ConeGeometry(0.33, 3, 8), 0xfff987);
    core.geometry.translate(0, 1.5, 0.19);
    jet.add(core);
    return jet;
  });
  const wave = add(new T.TorusGeometry(1, 0.045, 5, 36), 0xffed85);
  Object.assign(wave.material, { transparent: true, depthWrite: false });
  const bits = add(new T.OctahedronGeometry(0.24), 0x97fcff, 16);
  const path = new T.CatmullRomCurve3(
    [
      [0, 0],
      [0.82, 2.7],
      [-0.45, 2.35],
      [1, 6],
      [-1, 5.3],
      [0.44, 9],
      [-0.7, 10],
      [1, 17],
    ].map(([x, y]) => new T.Vector3(x, y, 0)),
    false,
    'catmullrom',
    0,
  );
  const bolt = add(new T.TubeGeometry(path, 7, 0.23, 5), 0x35bbff);
  const core = add(new T.TubeGeometry(path, 7, 0.12, 5), 0xffffff);
  core.position.z = 0.16;
  bolt.add(core);
  const wings = [-1, 1].map((s) => {
    const shape = new T.Shape();
    shape.moveTo(1, 0);
    shape.lineTo(4.65, 1.55);
    shape.lineTo(4, 0.72);
    shape.lineTo(4.22, 0.73);
    shape.lineTo(3.51, 0.12);
    shape.lineTo(3.73, 0.1);
    shape.lineTo(2.64, -0.36);
    shape.closePath();
    const wing = add(new T.ShapeGeometry(shape), 0xffc524);
    wing.scale.x = s;
    wing.position.z = 0.92;
    const inset = add(new T.ShapeGeometry(shape), 0xfffbaf);
    inset.scale.set(0.93, 0.58, 1);
    inset.position.z = 0.03;
    wing.add(inset);
    return wing;
  });
  const star = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5,
      r = i % 2 ? 0.14 : 0.34;
    star[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r);
  }
  const stars = add(new T.ShapeGeometry(star), 0xffdd33, 20);
  return (p, t, y, active) => {
    group.visible = active;
    if (!active) return;
    group.position.y = y;
    const rocket = p.rocketUntil > t,
      perfect = p.perfect && t < 0.95;
    for (const jet of jets) {
      jet.visible = rocket || perfect;
      jet.scale.y = 0.91 + 0.18 * Math.sin(t * 44);
    }
    const pulse = rocket ? t - p.rocketUntil + 1.32 : perfect ? t : 2;
    wave.visible = pulse >= 0 && pulse < 0.56;
    if (wave.visible) {
      wave.position.z = 1 + pulse * 6;
      wave.scale.setScalar(1 + pulse * 9);
      wave.material.opacity = 1 - pulse / 0.56;
    }
    bolt.visible = p.bolt != null && t >= p.bolt && t - p.bolt < 0.42;
    if (bolt.visible) bolt.scale.x = Math.sin(t * 38) > 0 ? 1 : -1;
    const u =
      (t - Math.max(p.shatter ?? -2, p.barrierUntil > 0 && t >= p.barrierUntil ? p.barrierUntil : -2)) / 0.6;
    bits.visible = u >= 0 && u < 1;
    if (bits.visible) {
      for (let i = 0; i < bits.count; i++) {
        const a = i * 2.4,
          r = 1.55 + u * 3;
        pose.position.set(r * Math.cos(a), r * Math.sin(a) - u * u * 2, u * (i % 5));
        pose.rotation.set(a, u * 8, a);
        pose.scale.set(1 - u, 2 * (1 - u), 1 - u);
        pose.updateMatrix();
        bits.setMatrixAt(i, pose.matrix);
      }
      bits.instanceMatrix.needsUpdate = true;
    }
    stars.visible = p.goldUntil > t;
    for (const w of wings) {
      w.visible = stars.visible;
      w.rotation.z = w.scale.x * 0.13 * Math.sin(t * 15);
    }
    if (stars.visible) {
      for (let i = 0; i < stars.count; i++) {
        const v = (i * 0.37 + t * 1.32) % 1;
        pose.position.set(
          (i % 2 ? 1 : -1) * (2.7 + v * Math.cos(i)),
          Math.sin(i * 3 + v * 5) * 0.7,
          1.2 + 9 * v,
        );
        pose.rotation.set(0, 0, i + t * 4);
        pose.scale.setScalar(1 - v);
        pose.updateMatrix();
        stars.setMatrixAt(i, pose.matrix);
      }
      stars.instanceMatrix.needsUpdate = true;
    }
  };
}
