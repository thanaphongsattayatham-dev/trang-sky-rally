import { CONFIG } from '../config.js';
import { routeLength } from './tv-route.js';

// Race positions recorded on the TV at 20 Hz. Add the exact finish instant,
// even when both planes finished between the last tick and the next render.
export function replayDistance(p, t) {
  if (t >= p.finish) return routeLength;
  const frames = p.finishLog;
  let a = frames[0];
  if (!a) return 0;
  for (let i = 1; i <= frames.length; i++) {
    const b = frames[i] || { d: routeLength, t: p.finish };
    if (b.t >= t) return a.d + (b.d - a.d) * Math.max(0, (t - a.t) / (b.t - a.t || 1));
    a = b;
  }
  return a.d;
}
export function drawReplay(canvas, r, now) {
  const [first, second] = r.results;
  if (second?.finish == null || second.finish - first.finish > 0.50001) {
    canvas.hidden = true;
    return;
  }
  canvas.hidden = false;
  const ctx = canvas.getContext('2d');
  const elapsed = CONFIG.gameplay.summaryDurationSec - (r.until - now);
  const t = first.finish - 0.75 + elapsed * 0.3;
  const end = 832;
  ctx.fillStyle = '#0a1835';
  ctx.fillRect(0, 0, 960, 148);
  ctx.fillStyle = '#39547b';
  ctx.fillRect(0, 74, 960, 2);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 15; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#192e4e' : '#fff5cd';
      ctx.fillRect(end + i * 10, 10 * j, 10, 10);
    }
  ctx.textAlign = 'center';
  ctx.font = '800 20px Prompt';
  for (const [i, result] of [first, second].entries()) {
    const p = r.players[result.slot],
      y = 37 + 74 * i;
    const x = end - Math.min(625, (routeLength - replayDistance(p, t)) * 7);
    const color = CONFIG.gameplay.pilots[p.slot].color;
    ctx.fillStyle = color;
    ctx.fillRect(135, y - 2, x - 200, 4);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 68, y - 23);
    ctx.lineTo(x - 54, y);
    ctx.lineTo(x - 68, y + 23);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 68, y - 23);
    ctx.lineTo(x - 54, y);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x - 97, y, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#08162d';
    ctx.fillText(String(p.slot + 1), x - 97, y + 7);
    ctx.fillStyle = '#fff';
    ctx.fillText(t >= p.finish ? p.finish.toFixed(3) : '–', 918, y + 7);
  }
  ctx.fillStyle = '#ffda54';
  ctx.fillText('REPLAY', 64, 54);
  ctx.fillStyle = '#d0faff';
  ctx.fillText('×0.30', 64, 101);
}

// Replay uses detached poses. Never seek or mutate the authoritative race.
export function finishReplay(r, now) {
  if (r.phase !== 'summary' || r.practice || r.players.some((p) => !p.bot && p.controller)) return null;
  const elapsed = CONFIG.gameplay.summaryDurationSec - (r.until - now);
  const winner = r.results[0];
  if (winner?.finish == null || elapsed >= 2.2) return null;
  const time = winner.finish - 0.48 + elapsed * 0.32;
  const players = r.players.map((p) => {
    const frames = p.finishLog;
    const first = frames[0];
    if (!first || time < first.t) return { ...p, distance: routeLength - 200 };
    const b = frames.findIndex((f) => f.t >= time);
    const left = b > 0 ? frames[b - 1] : b === 0 ? first : frames.at(-1);
    const right = frames[b] || left;
    const u = Math.min(1, Math.max(0, (time - left.t) / (right.t - left.t || 1)));
    const lane = left.lane + (right.lane - left.lane) * u;
    const distance = left.d + (right.d - left.d) * u;
    const coast =
      p.finish != null && time > p.finish
        ? (time - p.finish) *
          Math.min(
            100,
            (left.d - (frames.at(-2)?.d ?? left.d)) / Math.max(0.001, left.t - (frames.at(-2)?.t ?? left.t)),
          )
        : 0;
    return {
      ...p,
      from: lane,
      lane,
      changedAt: -1,
      distance: distance + coast,
      altitude: 0,
      sky: null,
      finish: null,
      nextRow: r.course.length,
      feedback: null,
      shield: false,
      barrierUntil: 0,
      shockAt: 0,
    };
  });
  return {
    players,
    time,
    shot: { slot: winner.slot, kind: 'finish', index: 0, started: time, until: time + 1 },
  };
}
