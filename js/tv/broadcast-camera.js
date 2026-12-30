import { routeAt, routeLength } from './tv-route.js';
import { heightAt } from './race-skills.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// A camera on the ground has a fixed course coordinate. The lens and pan
// follow the plane. A travelling camera uses the plane's course coordinate.
export function broadcastCamera(camera, shot, players, fleet, time, remaining) {
  const p = players[shot.slot],
    d = p.distance;
  const hero = fleet[p.slot];
  const u = clamp((time - shot.started) / (shot.until - shot.started), 0, 1);
  const sign = shot.index % 2 === 0 ? 1 : -1;
  const center = hero.root.position;
  let x = center.x,
    y = center.y + 2.1,
    z = center.z;
  let side,
    offset,
    h,
    fov,
    roll = 0;
  switch (shot.kind) {
    case 'grid': {
      const a = clamp(1 - remaining / 3, 0, 1);
      const pan = Math.cos(Math.PI * a);
      side = -9 * pan;
      offset = 12 + 4 * Math.sin(Math.PI * a);
      h = 4 + 4 * a;
      const midpoint = routeAt(0, hero.lateral * 0.22);
      x = midpoint.x;
      z = midpoint.z;
      fov = 48 - 10 * a;
      break;
    }
    case 'aerial': {
      side = sign * (16 + 3 * u);
      offset = -14 + 24 * u;
      h = 30 + 5 * Math.sin(Math.PI * u);
      fov = 50;
      const mid = routeAt(d + 6, hero.lateral * 0.35);
      x = mid.x;
      z = mid.z;
      roll = sign * 0.052;
      break;
    }
    case 'front':
      side = hero.lateral * 0.32 + sign * (4 - 8 * u);
      offset = 18 - 5 * u;
      h = 7 - 2.7 * u;
      fov = 49;
      break;
    case 'tracking':
    case 'rocket': {
      // Fly in the pilot's moving frame. Keep constant lateral clearance through
      // steering, turns and bridge climbs, with a gentle drift toward the nose.
      const a = routeAt(d).yaw;
      const sweep = Math.sin(Math.PI * (u - 0.5));
      const lateral = sign * (shot.side ? 10 : 12.5 - 1.6 * Math.sin(Math.PI * u));
      const behind = shot.side ? 4 - 6 * u : 3.4 - 5.6 * u;
      const rise = shot.side ? 3.6 : 4.1 + 1.2 * Math.sin(Math.PI * u);
      camera.position.set(
        center.x + Math.cos(a) * lateral + Math.sin(a) * behind,
        center.y + 2 + rise,
        center.z - Math.sin(a) * lateral + Math.cos(a) * behind,
      );
      camera.lookAt(center.x - Math.sin(a) * 1.2, center.y + 2, center.z - Math.cos(a) * 1.2);
      camera.rotateZ(0.025 * sweep * sign);
      camera.fov = shot.side ? 45 : 40 - 3 * Math.sin(Math.PI * u);
      return { cutSide: sign, offset: -behind };
    }
    case 'duel': {
      const other = players[shot.other];
      const pair = other && Math.abs(other.distance - d) < 24;
      if (pair) {
        const rival = fleet[other.slot].root.position;
        x = (x + rival.x) / 2;
        y = (y + rival.y + 2) / 2;
        z = (z + rival.z) / 2;
      }
      side = sign * (pair ? 26 : 19);
      offset = (pair ? (other.distance - d) / 2 : 0) + (u - 0.5) * 18;
      h = pair ? 12 : 7 + 2 * Math.sin(Math.PI * u);
      fov = pair ? 52 : 43;
      break;
    }
    case 'finish':
      offset = routeLength - d - 6;
      side = 24;
      h = 15;
      fov = clamp(39 - offset * 0.28, 15, 42);
      break;
    default: {
      offset = shot.anchor - d;
      side = sign * (shot.kind === 'flyby' ? 10 : shot.kind === 'start' ? 17 : 23);
      h = shot.kind === 'flyby' ? 5.3 : shot.kind === 'start' ? 6.4 : 11;
      fov = clamp(56 - Math.abs(offset) * 0.52, 18, 56);
    }
  }
  const at = routeAt(d + offset, side);
  const ground = routeAt(d + offset).y;
  const altitude = heightAt(p.sky, d + offset);
  camera.position.set(at.x, Math.max(ground + altitude + h, center.y + Math.min(h, 4)), at.z);
  camera.lookAt(x, y, z);
  camera.rotateZ(roll);
  camera.fov = fov;
  return { cutSide: shot.kind !== 'aerial' && Math.abs(side) >= 9 ? Math.sign(side) : 0, offset };
}
