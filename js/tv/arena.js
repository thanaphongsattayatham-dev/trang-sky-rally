import { CONFIG } from '../config.js';
export const metersAt = (t) => (33 + (12 * t) / CONFIG.gameplay.raceDurationSec) * t;
// Visual telemetry only. All scoring, item use and collision tests stay on TV.
const timers = [
  'dashUntil',
  'turboUntil',
  'burstUntil',
  'kickUntil',
  'goldUntil',
  'rocketUntil',
  'magnetUntil',
  'barrierUntil',
  'slowUntil',
  'shockAt',
  'ringAt',
  'shatter',
  'bolt',
];
export function pose(p) {
  const fx = {};
  timers.forEach((key, i) => {
    if (p[key] > 0) fx['t' + i] = Math.round(p[key] * 1000);
  });
  return {
    model: p.modelId,
    color: p.color || 'red',
    pattern: p.pattern || 'solid',
    sticker: p.sticker || '',
    bot: p.bot,
    speed: Math.round(p.speed * 10),
    progress: Math.round(p.progress * 1000),
    sky: p.sky?.id ?? -1,
    draft: p.draftSlot,
    fx,
    feedback: p.feedback ? { type: p.feedback.type, at: p.feedback.at } : null,
    auto: p.autoItem,
    controller: p.controller,
  };
}
export function restore(p, seat, course) {
  const a = seat.pose;
  for (const [i, key] of timers.entries())
    p[key] = a.fx?.['t' + i] / 1000 || (['shatter', 'bolt', 'ringAt'].includes(key) ? -10 : 0);
  Object.assign(p, {
    speed: a.speed / 10,
    sky: course[a.sky]?.launch ?? null,
    draftSlot: a.draft,
    feedback: a.feedback ?? null,
    finish: seat.finish ?? null,
    shield: !!seat.shield,
    combo: seat.combo,
    perfect: seat.perfect,
    rank: seat.rank,
    charged: seat.charged,
  });
}
const labels = {
  grid: 'เตรียมออกตัว',
  start: 'ออกตัว',
  aerial: 'มุมสูง',
  pan: 'ข้างสนาม',
  front: 'กล้องหน้า',
  tracking: 'โดรนขนานข้างลำ',
  duel: 'ลุ้นแซง',
  rocket: 'จรวดพุ่งแซง',
  flyby: 'ผ่านกล้อง',
  finish: 'เส้นชัย',
};
const rotation = ['aerial', 'front', 'pan', 'flyby', 'aerial', 'pan', 'front', 'flyby'];
export function direct(r, previous) {
  if (
    r.practice ||
    !['countdown', 'flying'].includes(r.phase) ||
    (r.players.length <= 4 && r.players.some((p) => !p.bot && p.controller))
  )
    return null;
  const pack = r.players.filter((p) => p.finish == null).sort((a, b) => b.distance - a.distance);
  const front = pack[0];
  if (!front) return null;
  const end = metersAt(CONFIG.gameplay.raceDurationSec);
  const prev = previous?.round === r.round ? previous : null;
  const shot = (kind, p, duration, extra = {}) => ({
    kind,
    slot: p.slot,
    round: r.round,
    started: r.time,
    until: r.time + duration,
    cycle: prev?.cycle ?? 0,
    turn: prev?.turn ?? 0,
    droneAt: prev?.droneAt ?? 1.6,
    index: (prev?.index ?? -1) + 1,
    label: labels[kind],
    final: kind === 'finish',
    side: kind === 'rocket',
    ...extra,
  });
  if (r.phase === 'countdown') return prev?.kind === 'grid' ? prev : shot('grid', front, 3);
  if (front.distance >= end - 100) {
    return prev?.final && prev.slot === front.slot ? prev : shot('finish', front, 4, { anchor: end });
  }
  if (r.time < 1.6) return prev?.kind === 'start' ? prev : shot('start', front, 1.6, { anchor: 34, index: -1 });
  const rocket = pack.find((p) => p.rocketUntil > r.time + 0.35);
  const chase = pack.find(
    (p, i) =>
      i &&
      pack[i - 1].distance - p.distance < 22 &&
      p.speed > pack[i - 1].speed + 3 &&
      Math.abs(pack[i - 1].altitude - p.altitude) < 4,
  );
  const nextDrone = prev?.droneAt ?? 1.6;
  const held = prev && !['grid', 'start', 'finish'].includes(prev.kind) && r.players[prev.slot].finish == null;
  if (held && prev.until > r.time) {
    const passed = prev.anchor != null && r.players[prev.slot].distance > prev.anchor + 24;
    const interrupt = rocket && prev.kind !== 'rocket' && r.time - prev.started > 1.15;
    if (!passed && !interrupt) return prev;
  }
  if (r.time >= nextDrone && prev?.kind !== 'tracking' && !rocket) {
    const human = pack.filter((q) => !q.bot).sort((a, b) => a.slot - b.slot);
    const selected = human.length ? human[(prev?.turn ?? 0) % human.length] : front;
    return shot('tracking', selected, 4.25, { droneAt: r.time + 10, turn: (prev?.turn ?? 0) + 1 });
  }
  if (rocket && prev?.kind !== 'rocket') return shot('rocket', rocket, 1.65);
  if (chase && prev?.kind !== 'duel')
    return shot('duel', chase, 3.1, { other: pack[pack.indexOf(chase) - 1].slot });
  const n = prev?.cycle ?? 0;
  const kind = rotation[n % rotation.length];

  const fixed = kind === 'pan' || kind === 'flyby';
  const anchor = fixed ? Math.min(end - 20, front.distance + Math.min(97, front.speed * 1.48)) : null;
  return shot(kind, front, fixed ? 2.65 : 3.65 + (n % 3) * 0.42, { anchor, cycle: n + 1 });
}
