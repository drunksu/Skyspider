// 用法：node tools/swing_bot.mjs          打印两条路线的指标，全部达标时退出码 0
import { pathToFileURL } from 'node:url';
import { CONFIG } from '../src/swing/config.js';
import { buildWorld, findSpawn } from '../src/swing/collision.js';
import { findAnchor } from '../src/swing/anchor.js';
import { createPlayer, respawn, stepPlayer } from '../src/swing/physics.js';
import { loadCity } from '../tests/helpers/load-city.js';

// realRatioA 不再是达标条件：路线 A 前 600 m 有 337 m 在江面上，那一段只能是 sky 挂点。
// kinds、realFirst600、swingsFirst600、realRatioA 继续照实计算并打印，只作参考（见 task-5-report.md §4）。
export const TARGETS = {
  avgSpeed: 18, // m/s
  minFeet: 1.5, // m
  stuck: 0
};

const PITCH = (15 * Math.PI) / 180;

export function runRoute(world, cfg, name, start, waypoints) {
  const dt = cfg.dt;
  const s = createPlayer();
  respawn(s, start);
  s.lastSafe = start.slice();
  s.events.length = 0;
  const m = {
    name, time: 0, dist: 0, avgSpeed: 0, maxSpeed: 0, minFeet: Infinity,
    touches: 0, stuck: 0, swings: 0, kinds: { aim: 0, edge: 0, sky: 0 },
    realFirst600: 0, swingsFirst600: 0, realRatioA: 0, finished: false
  };
  let wp = 0;
  let started = false;
  let ropeTime = 0;
  let air = 0;
  let cooldown = 0;
  let jump = false;
  let ref = s.pos.slice();
  let refT = 0;
  let px = s.pos[0];
  let pz = s.pos[2];
  const maxSteps = Math.round(600 / dt);
  for (let step = 0; step < maxSteps && wp < waypoints.length; step++) {
    const t = waypoints[wp];
    const dx = t[0] - s.pos[0];
    const dz = t[2] - s.pos[2];
    const dh = Math.hypot(dx, dz);
    if (dh < 40) {
      wp++;
      continue;
    }
    const fx = dx / dh;
    const fz = dz / dh;
    const aim = [fx * Math.cos(PITCH), Math.sin(PITCH), fz * Math.cos(PITCH)];
    const hand = [s.pos[0], s.pos[1] + cfg.handHeight, s.pos[2]];
    const anchor = step % 4 === 0 ? findAnchor(world, hand, aim, s.vel, cfg) : null;
    let swing = true;
    if (s.rope) {
      ropeTime += dt;
      const A = s.rope.anchor;
      const ahead = (hand[0] - A[0]) * fx + (hand[2] - A[2]) * fz;
      if ((s.vel[1] > 0 && ahead > 0.15 * s.rope.length) || ropeTime > 5) {
        swing = false;
        cooldown = 0.05;
      }
    } else if (cooldown > 0) {
      cooldown -= dt;
      swing = false;
    }
    const hadRope = !!s.rope;
    stepPlayer(s, { dir: [fx, 0, fz], jump, swing, reel: false, anchor }, world, cfg, dt);
    jump = false;
    m.time += dt;
    m.dist += Math.hypot(s.pos[0] - px, s.pos[2] - pz);
    px = s.pos[0];
    pz = s.pos[2];
    const sp = Math.hypot(s.vel[0], s.vel[1], s.vel[2]);
    if (sp > m.maxSpeed) m.maxSpeed = sp;
    if (s.rope && !hadRope) {
      started = true;
      ropeTime = 0;
      m.swings++;
      m.kinds[s.rope.kind]++;
      if (name === 'A' && m.dist < 600) {
        m.swingsFirst600++;
        if (s.rope.kind !== 'sky') m.realFirst600++;
      }
    }
    air = s.grounded ? 0 : air + dt;
    if (started && !s.grounded && air > 0.3 && s.pos[1] < m.minFeet) m.minFeet = s.pos[1];
    if (started && s.events.includes('land')) m.touches++;
    s.events.length = 0;
    refT += dt;
    if (refT >= 3) {
      if (Math.hypot(s.pos[0] - ref[0], s.pos[2] - ref[2]) < 2) {
        m.stuck++;
        jump = true;
      }
      ref = s.pos.slice();
      refT = 0;
    }
  }
  m.finished = wp >= waypoints.length;
  m.avgSpeed = m.dist / m.time;
  if (m.minFeet === Infinity) m.minFeet = 0;
  m.realRatioA = m.swingsFirst600 ? m.realFirst600 / m.swingsFirst600 : 0;
  return m;
}

export function runAll() {
  const cfg = CONFIG;
  const world = buildWorld(loadCity(), cfg);
  const spawn = findSpawn(world);
  const A = runRoute(world, cfg, 'A', spawn, [[1150, 0, 250], [0, 0, 0], spawn]);
  const B = runRoute(world, cfg, 'B', [-2600, 0, 1200], [[-1600, 0, 1200]]);
  return [A, B];
}

export function passes(m) {
  return m.finished && m.avgSpeed >= TARGETS.avgSpeed && m.minFeet >= TARGETS.minFeet && m.stuck <= TARGETS.stuck;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rs = runAll();
  for (const m of rs) console.log(JSON.stringify(m));
  const ok = rs.every(passes);
  console.log(ok ? 'PASS' : 'FAIL');
  process.exit(ok ? 0 : 1);
}