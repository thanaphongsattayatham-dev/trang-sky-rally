import { CONFIG } from '../config.js';
import { metersAt } from './tv-physics.js';

export const routeLength = metersAt(CONFIG.gameplay.raceDurationSec);
// Integrate a unit tangent in one-metre steps. Equal distances in any view
// use identical coordinates. Leave the grid and finishing straight level.
const start = 90,
  end = routeLength - 90;
const xs = new Float64Array(Math.ceil(routeLength) + 1),
  zs = new Float64Array(xs.length);
function heading(d) {
  if (d <= start || d >= end) return 0;
  const u = (d - start) / (end - start);
  return 0.51 * Math.sin(10 * Math.PI * u) * Math.min(1, u * 22, (1 - u) * 22);
}
for (let i = 1; i < xs.length; i++) {
  const h = heading(i - 0.5);
  xs[i] = xs[i - 1] + Math.sin(h);
  zs[i] = zs[i - 1] - Math.cos(h);
}
export function routeAt(d, side = 0) {
  const i = Math.max(0, Math.min(xs.length - 2, Math.floor(d)));
  const h = heading(d),
    s = Math.sin(h),
    c = Math.cos(h);
  return {
    x: xs[i] + (d - i) * (xs[i + 1] - xs[i]) + side * c,
    z: zs[i] + (d - i) * (zs[i + 1] - zs[i]) + side * s,
    yaw: -h,
    y: hill(d) + side * trackBank(d),
  };
}
export function bankAt(d) {
  return (heading(d + 9) - heading(d - 9)) * 0.55;
}

export function hill(d) {
  if (d <= start || d >= end) return 0;
  return 9 * Math.sin((8 * Math.PI * (d - start)) / (end - start)) ** 2;
}
export function trackBank(d) {
  if (d <= start || d >= end) return 0;
  return bankAt(d) * 1.45 * Math.min(1, (d - start) / 45, (end - d) / 45);
}
