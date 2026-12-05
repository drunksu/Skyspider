import { CONFIG } from './config.js';
import { castRay, segmentClear, queryIds } from './collision.js';

/**
 * 找当前最佳挂点：准星直射 → 楼顶边缘辅助 → 空中兜底。
 * hand: 手部位置；aim: 视线方向（单位向量）；vel: 角色速度。
 */
export function findAnchor(world, hand, aim, vel, cfg = CONFIG) {
  return aimAnchor(world, hand, aim, cfg) || edgeAnchor(world, hand, aim, vel, cfg) || skyAnchor(hand, aim, vel, cfg);
}

function aimAnchor(world, hand, aim, cfg) {
  const hit = castRay(world, hand, aim, cfg.aimRange);
  if (!hit) return null;
  if (hit.point[1] - hand[1] < cfg.minRise) return null;
  if (hit.t < cfg.minDist) return null;
  return { point: hit.point, kind: 'aim', id: hit.id };
}

function edgeAnchor(world, hand, aim, vel, cfg) {
  const aimFlat = Math.hypot(aim[0], aim[2]);
  const ax = aimFlat > 1e-6 ? aim[0] / aimFlat : 0;
  const az = aimFlat > 1e-6 ? aim[2] / aimFlat : 0;
  const speedH = Math.hypot(vel[0], vel[2]);
  const moving = speedH > 8;
  const vx = moving ? vel[0] / speedH : 0;
  const vz = moving ? vel[2] / speedH : 0;
  const cosCone = Math.cos(cfg.coneHalfAngle);
  const cands = [];
  for (const k of queryIds(world, hand[0], hand[2], cfg.searchRadius)) {
    const h = world.heights[k];
    if (h < cfg.minAnchorY) continue;
    const rise = h - hand[1];
    if (rise < cfg.minRise) continue;
    const ring = world.rings[k];
    for (let i = 0; i < ring.length; i += 2) {
      const dx = ring[i] - hand[0];
      const dz = ring[i + 1] - hand[2];
      const dh = Math.hypot(dx, dz);
      const d = Math.hypot(dh, rise);
      if (d < cfg.minDist || d > cfg.maxDist) continue;
      let score;
      if (dh < 2) {
        if (aim[1] <= 0.3) continue;
        score = 0;
      } else {
        const cosA = (dx * ax + dz * az) / dh;
        if (cosA < cosCone) continue;
        score = Math.acos(Math.min(1, cosA)) / cfg.coneHalfAngle;
      }
      const distPen = d < cfg.prefDistMin ? (cfg.prefDistMin - d) / cfg.prefDistMin
        : d > cfg.prefDistMax ? (d - cfg.prefDistMax) / (cfg.maxDist - cfg.prefDistMax) : 0;
      const risePen = rise < cfg.prefRiseMin ? (cfg.prefRiseMin - rise) / cfg.prefRiseMin
        : rise > cfg.prefRiseMax ? Math.min(1, (rise - cfg.prefRiseMax) / (100 - cfg.prefRiseMax)) : 0;
      score += 0.5 * distPen + 0.5 * risePen;
      if (moving && dh >= 2 && dx * vx + dz * vz < 0) score += 0.5;
      cands.push({ score, point: [ring[i], h, ring[i + 1]], id: k });
    }
  }
  cands.sort((p, q) => p.score - q.score);
  const n = Math.min(8, cands.length);
  for (let i = 0; i < n; i++) {
    // 遮挡检查用 1 m 步进：2 m 的默认步进会漏掉绳子擦过楼顶角的情况——
    // 楼体只被擦到一小段（不足一个步长）时仍会被判成通，绳子就会穿楼。
    if (segmentClear(world, hand, cands[i].point, 1)) return { point: cands[i].point, kind: 'edge', id: cands[i].id };
  }
  return null;
}

function skyAnchor(hand, aim, vel, cfg) {
  let fx = aim[0], fz = aim[2];
  let fl = Math.hypot(fx, fz);
  if (fl < 1e-6) {
    fx = 0;
    fz = -1;
    fl = 1;
  }
  fx /= fl;
  fz /= fl;
  const sp = Math.hypot(vel[0], vel[2]);
  if (sp > 5) {
    const sx = fx + vel[0] / sp, sz = fz + vel[2] / sp;
    const sl = Math.hypot(sx, sz);
    if (sl > 1e-3) {
      fx = sx / sl;
      fz = sz / sl;
    }
  }
  const point = [hand[0] + fx * cfg.skyAhead, hand[1] + cfg.skyUp, hand[2] + fz * cfg.skyAhead];
  const need = cfg.clearance + cfg.handHeight + cfg.skyMinClear;
  if (point[1] < need) point[1] += Math.min(cfg.skyMaxRaise, need - point[1]);
  return { point, kind: 'sky', id: -1 };
}
