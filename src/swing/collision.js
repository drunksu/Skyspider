import { CONFIG } from './config.js';

/** [x, n, x, n, ...] → [x, z, ...]（z = -n），去掉重复的收尾顶点。 */
function toXZ(flat) {
  let m = flat.length / 2;
  if (m > 1 && flat[0] === flat[2 * (m - 1)] && flat[1] === flat[2 * (m - 1) + 1]) m -= 1;
  const out = new Float32Array(m * 2);
  for (let i = 0; i < m; i++) {
    out[2 * i] = flat[2 * i];
    out[2 * i + 1] = -flat[2 * i + 1];
  }
  return out;
}

function ringBBox(r) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    if (r[i] < x0) x0 = r[i];
    if (r[i] > x1) x1 = r[i];
    if (r[i + 1] < z0) z0 = r[i + 1];
    if (r[i + 1] > z1) z1 = r[i + 1];
  }
  return [x0, x1, z0, z1];
}

/** 点是否在环内（奇偶规则）。 */
export function pointInRing(r, x, z) {
  let inside = false;
  const n = r.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = r[2 * i], zi = r[2 * i + 1];
    const xj = r[2 * j], zj = r[2 * j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 把城市数据整理成碰撞世界：楼高、轮廓、外接矩形、网格索引、水域。 */
export function buildWorld(city, cfg = CONFIG) {
  const cell = cfg.cell;
  const n = city.buildings.length;
  const heights = new Float32Array(n);
  const rings = new Array(n);
  const bbox = new Float32Array(n * 4);
  const centroid = new Float32Array(n * 2);
  /**
   * 每栋楼的有向面积符号：+1 表示轮廓在世界的 (x, z) 空间里逆时针，−1 表示顺时针。
   *
   * 判据是 toXZ 之后轮廓的鞋带和 Σ (x_j·z_i − x_i·z_j)（j 取 i 的前一个顶点）：
   * 和 ≥ 0 记 +1，否则记 −1；把 z 当作第二根轴看，+1 就是逆时针。
   *
   * 轮廓存的是 z = −north，相当于对源数据做了一次镜像，所以这个符号是
   * 源数据 city.buildings 在 (x, north) 空间里环绕方向的相反数
   * （源数据本身的绕法并不统一，city-geometry.js 只为渲染几何做了归一化）。
   *
   * 用法：按「逆时针轮廓」算出的外法向 q，乘以 orient[k] 才是该楼真正的外法向：
   *   nx = q.nx * world.orient[k];
   *   nz = q.nz * world.orient[k];
   */
  const orient = new Int8Array(n);
  let X0 = Infinity, X1 = -Infinity, Z0 = Infinity, Z1 = -Infinity;
  for (let k = 0; k < n; k++) {
    const b = city.buildings[k];
    heights[k] = b[0];
    const r = toXZ(b.slice(1));
    rings[k] = r;
    const bb = ringBBox(r);
    bbox.set(bb, k * 4);
    if (bb[0] < X0) X0 = bb[0];
    if (bb[1] > X1) X1 = bb[1];
    if (bb[2] < Z0) Z0 = bb[2];
    if (bb[3] > Z1) Z1 = bb[3];
    const m = r.length / 2;
    let sx = 0, sz = 0, area = 0;
    for (let i = 0, j = m - 1; i < m; j = i++) {
      sx += r[2 * i];
      sz += r[2 * i + 1];
      area += r[2 * j] * r[2 * i + 1] - r[2 * i] * r[2 * j + 1];
    }
    centroid[2 * k] = sx / m;
    centroid[2 * k + 1] = sz / m;
    orient[k] = area >= 0 ? 1 : -1; // area 是 (x, z) 空间的鞋带和，约定见上面 orient 的说明
  }
  if (n === 0) {
    // 没有楼时把边界收敛到原点，否则 X0/X1 是 ±Infinity，网格尺寸会变成非有限数。
    X0 = X1 = Z0 = Z1 = 0;
  }
  const x0 = Math.floor((X0 - cfg.margin) / cell) * cell;
  const z0 = Math.floor((Z0 - cfg.margin) / cell) * cell;
  const nx = Math.ceil((X1 + cfg.margin - x0) / cell);
  const nz = Math.ceil((Z1 + cfg.margin - z0) / cell);
  const cells = new Array(nx * nz);
  for (let k = 0; k < n; k++) {
    const cx0 = Math.max(0, Math.floor((bbox[4 * k] - x0) / cell));
    const cx1 = Math.min(nx - 1, Math.floor((bbox[4 * k + 1] - x0) / cell));
    const cz0 = Math.max(0, Math.floor((bbox[4 * k + 2] - z0) / cell));
    const cz1 = Math.min(nz - 1, Math.floor((bbox[4 * k + 3] - z0) / cell));
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const i = cz * nx + cx;
        if (!cells[i]) cells[i] = [];
        cells[i].push(k);
      }
    }
  }
  const water = [];
  for (const area of city.water || []) {
    for (const outer of area.o) {
      const o = toXZ(outer);
      if (o.length < 6) continue;
      const holes = (area.i || []).map(toXZ).filter((r) => r.length >= 6);
      water.push({ o, holes, bbox: ringBBox(o) });
    }
  }
  return {
    cell, x0, z0, nx, nz, cells, heights, rings, bbox, centroid, orient, water,
    waterLevel: cfg.waterLevel,
    stamp: new Uint32Array(n),
    stampId: 0
  };
}

/** (x, z) 周围 radius 米内可能相交的楼编号（去重）。 */
export function queryIds(world, x, z, radius) {
  const out = [];
  const id = ++world.stampId;
  const cx0 = Math.max(0, Math.floor((x - radius - world.x0) / world.cell));
  const cx1 = Math.min(world.nx - 1, Math.floor((x + radius - world.x0) / world.cell));
  const cz0 = Math.max(0, Math.floor((z - radius - world.z0) / world.cell));
  const cz1 = Math.min(world.nz - 1, Math.floor((z + radius - world.z0) / world.cell));
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const list = world.cells[cz * world.nx + cx];
      if (!list) continue;
      for (const k of list) {
        if (world.stamp[k] !== id) {
          world.stamp[k] = id;
          out.push(k);
        }
      }
    }
  }
  return out;
}

/** 点在楼内（轮廓内且 y 低于楼顶）时返回楼编号，否则 -1。 */
export function buildingAt(world, x, z, y) {
  const cx = Math.floor((x - world.x0) / world.cell);
  const cz = Math.floor((z - world.z0) / world.cell);
  if (cx < 0 || cz < 0 || cx >= world.nx || cz >= world.nz) return -1;
  const list = world.cells[cz * world.nx + cx];
  if (!list) return -1;
  for (const k of list) {
    if (y >= world.heights[k]) continue;
    const b = 4 * k;
    if (x < world.bbox[b] || x > world.bbox[b + 1] || z < world.bbox[b + 2] || z > world.bbox[b + 3]) continue;
    if (pointInRing(world.rings[k], x, z)) return k;
  }
  return -1;
}

/** 射线在 t 处的点是否落在楼里。buildingAt 的参数顺序是 (x, z, y)。 */
function rayHit(world, o, d, t) {
  return buildingAt(world, o[0] + d[0] * t, o[2] + d[2] * t, o[1] + d[1] * t) >= 0;
}

/** 射线与楼体的第一个交点：步进加二分。d 必须是单位向量。 */
export function castRay(world, o, d, maxDist, step = 2) {
  let prev = 0;
  for (let t = step; t <= maxDist + 1e-9; t += step) {
    if (rayHit(world, o, d, t)) {
      let lo = prev, hi = t;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (rayHit(world, o, d, mid)) hi = mid;
        else lo = mid;
      }
      const th = (lo + hi) / 2;
      return {
        t: th,
        point: [o[0] + d[0] * th, o[1] + d[1] * th, o[2] + d[2] * th],
        id: buildingAt(world, o[0] + d[0] * hi, o[2] + d[2] * hi, o[1] + d[1] * hi)
      };
    }
    prev = t;
  }
  return null;
}

/** a 到 b 的线段是否不穿楼；离终点 ignoreNear 米内的采样点不计。 */
export function segmentClear(world, a, b, step = 2, ignoreNear = 1.5) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const L = Math.hypot(dx, dy, dz);
  if (L < 1e-6) return true;
  const ux = dx / L, uy = dy / L, uz = dz / L;
  for (let t = step; t < L - ignoreNear; t += step) {
    if (buildingAt(world, a[0] + ux * t, a[2] + uz * t, a[1] + uy * t) >= 0) return false;
  }
  return true;
}

/** 正下方最高的表面：楼顶或地面 0。 */
export function surfaceBelow(world, x, z, y) {
  const cx = Math.floor((x - world.x0) / world.cell);
  const cz = Math.floor((z - world.z0) / world.cell);
  if (cx < 0 || cz < 0 || cx >= world.nx || cz >= world.nz) return 0;
  const list = world.cells[cz * world.nx + cx];
  let best = 0;
  if (list) {
    for (const k of list) {
      const h = world.heights[k];
      if (h <= y + 1e-6 && h > best && pointInRing(world.rings[k], x, z)) best = h;
    }
  }
  return best;
}

/** 点是否在水域内（外环内且不在孔内）。 */
export function inWater(world, x, z) {
  for (const w of world.water) {
    if (x < w.bbox[0] || x > w.bbox[1] || z < w.bbox[2] || z > w.bbox[3]) continue;
    if (!pointInRing(w.o, x, z)) continue;
    let inHole = false;
    for (const h of w.holes) {
      if (pointInRing(h, x, z)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/** 出生点：陆家嘴离 (1700, north 80) 最近、楼高 120–220 m 的楼顶；找不到就用 (1500, 0, 0)。 */
export function findSpawn(world) {
  const tx = 1700, tz = -80;
  let best = -1, bestD = Infinity;
  for (let k = 0; k < world.heights.length; k++) {
    const h = world.heights[k];
    if (h < 120 || h > 220) continue;
    const d = Math.hypot(world.centroid[2 * k] - tx, world.centroid[2 * k + 1] - tz);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  if (best < 0) return [1500, 0, 0];
  const r = world.rings[best];
  let x = world.centroid[2 * best];
  let z = world.centroid[2 * best + 1];
  if (!pointInRing(r, x, z)) {
    const d = Math.hypot(x - r[0], z - r[1]) || 1;
    x = r[0] + ((x - r[0]) / d) * 1;
    z = r[1] + ((z - r[1]) / d) * 1;
  }
  return [x, world.heights[best], z];
}

/** 环上离 (x, z) 最近的点，以及最近边的外法线（按逆时针环算）。 */
function closestOnRing(r, x, z) {
  const n = r.length / 2;
  let best = Infinity, bx = 0, bz = 0, bnx = 1, bnz = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = r[2 * j], az = r[2 * j + 1];
    const ex = r[2 * i] - ax, ez = r[2 * i + 1] - az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, pz = az + ez * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      bx = px;
      bz = pz;
      const l = Math.sqrt(l2) || 1;
      bnx = ez / l;
      bnz = -ex / l;
    }
  }
  return { x: bx, z: bz, d: best, nx: bnx, nz: bnz };
}

/** 一次推挤可能把角色推进旁边的楼里，最多迭代这么多趟。 */
const MAX_PASSES = 3;

/** 射线 (px, pz) + t·(dx, dz) 与轮廓各边的交点参数（t > 0，升序）。 */
function rayCrossings(ring, px, pz, dx, dz) {
  const n = ring.length / 2;
  const out = [];
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = ring[2 * j], az = ring[2 * j + 1];
    const ex = ring[2 * i] - ax, ez = ring[2 * i + 1] - az;
    const den = dx * ez - dz * ex;
    if (den > -1e-12 && den < 1e-12) continue; // 与边平行
    const wx = ax - px, wz = az - pz;
    const t = (wx * ez - wz * ex) / den;
    if (t <= 0) continue;
    const u = (wx * dz - wz * dx) / den;
    if (u < 0 || u > 1) continue;
    out.push(t);
  }
  out.sort((a, b) => a - b);
  return out;
}

/**
 * 角色被楼包住时的脱困。
 *
 * 必须按「包住角色的所有楼」的并集来算：只看一栋的话，角色会被推出这栋、
 * 推进隔壁那栋，两次推挤正好抵消，角色就永远卡在墙里（review 的 bug）。
 * 做法是挑一个能走出去的方向（各边的外法线，以及指向最近边中点的方向），
 * 沿它找出最近的、不落在任何楼轮廓内的落点。
 */
function escapeBuildings(world, pos, vel, r) {
  const inside = [];
  for (const k of queryIds(world, pos[0], pos[2], r)) {
    if (pos[1] >= world.heights[k]) continue;
    if (pointInRing(world.rings[k], pos[0], pos[2])) inside.push(k);
  }
  if (!inside.length) return;
  const dirs = [];
  for (const k of inside) {
    const ring = world.rings[k];
    const q = closestOnRing(ring, pos[0], pos[2]);
    if (q.d > 1e-6) dirs.push([(q.x - pos[0]) / q.d, (q.z - pos[2]) / q.d]);
    const n = ring.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = ring[2 * j], az = ring[2 * j + 1];
      const ex = ring[2 * i] - ax, ez = ring[2 * i + 1] - az;
      const l = Math.hypot(ex, ez) || 1;
      dirs.push([(ez / l) * world.orient[k], (-ex / l) * world.orient[k]]);
    }
  }
  let best = null;
  let fallback = null;
  for (const dir of dirs) {
    const dx = dir[0], dz = dir[1];
    // 走出包住角色的所有楼要走多远：最近的那个交点先试
    let tFirst = 0;
    let tLast = 0;
    for (const k of inside) {
      const cs = rayCrossings(world.rings[k], pos[0], pos[2], dx, dz);
      if (!cs.length) continue;
      if (cs[0] > tFirst) tFirst = cs[0];
      if (cs[cs.length - 1] > tLast) tLast = cs[cs.length - 1];
    }
    // 先按最近交点脱困（和单独推一栋楼时一样）；落点还在别的楼里才走远一点
    for (const t of [tFirst, tLast]) {
      const travel = t + r;
      const cand = { dx, dz, travel, x: pos[0] + dx * travel, z: pos[2] + dz * travel };
      if (!fallback || travel < fallback.travel) fallback = cand;
      if (buildingAt(world, cand.x, cand.z, pos[1]) >= 0) continue; // 落点还在别的楼里
      if (!best || travel < best.travel) best = cand;
      break;
    }
  }
  const c = best || fallback;
  if (!c) return;
  pos[0] = c.x;
  pos[2] = c.z;
  const vn = vel[0] * c.dx + vel[2] * c.dz;
  if (vn < 0) {
    vel[0] -= vn * c.dx;
    vel[2] -= vn * c.dz;
  }
}

/**
 * 角色（脚底 pos、水平圆半径 cfg.radius）与楼体、地面的碰撞。
 * 就地修改 pos 与 vel，返回是否有支撑（站在地面或楼顶）。
 */
export function resolve(world, pos, vel, cfg = CONFIG) {
  const r = cfg.radius;
  let grounded = false;
  if (pos[1] <= 0) {
    pos[1] = 0;
    if (vel[1] < 0) vel[1] = 0;
    grounded = true;
  }
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const x0 = pos[0], z0 = pos[2];
    for (const k of queryIds(world, pos[0], pos[2], r)) {
      const h = world.heights[k];
      if (pos[1] >= h) continue;
      const b = 4 * k;
      if (pos[0] < world.bbox[b] - r || pos[0] > world.bbox[b + 1] + r) continue;
      if (pos[2] < world.bbox[b + 2] - r || pos[2] > world.bbox[b + 3] + r) continue;
      const ring = world.rings[k];
      const q = closestOnRing(ring, pos[0], pos[2]);
      const inside = pointInRing(ring, pos[0], pos[2]);
      if (pos[1] >= h - cfg.stepUp) {
        if (inside) {
          pos[1] = h;
          if (vel[1] < 0) vel[1] = 0;
          grounded = true;
        } else if (q.d <= r && vel[0] * (pos[0] - q.x) + vel[2] * (pos[2] - q.z) < 0) {
          // 候选落点 A：朝楼的重心方向推 0.15 m（重心是顶点平均，凹形楼里会落到轮廓外）
          const cx = world.centroid[2 * k] - q.x;
          const cz = world.centroid[2 * k + 1] - q.z;
          const cl = Math.hypot(cx, cz) || 1;
          const ax = q.x + (cx / cl) * 0.15;
          const az = q.z + (cz / cl) * 0.15;
          // 候选落点 B：朝最近边的内法线推 0.15 m，落在轮廓内才算跨上楼顶
          const bx = q.x - q.nx * world.orient[k] * 0.15;
          const bz = q.z - q.nz * world.orient[k] * 0.15;
          let lx = null;
          let lz = null;
          if (pointInRing(ring, ax, az)) {
            lx = ax;
            lz = az;
          } else if (pointInRing(ring, bx, bz)) {
            lx = bx;
            lz = bz;
          }
          if (lx !== null) {
            pos[0] = lx;
            pos[2] = lz;
            pos[1] = h;
            vel[1] = 0;
            grounded = true;
          }
        }
        continue;
      }
      if (!inside && q.d >= r) continue;
      if (inside) {
        // 角色在楼里：按所有包住它的楼一起脱困，见 escapeBuildings
        escapeBuildings(world, pos, vel, r);
        continue;
      }
      let nx, nz;
      if (q.d > 1e-6) {
        nx = (pos[0] - q.x) / q.d;
        nz = (pos[2] - q.z) / q.d;
      } else {
        nx = q.nx * world.orient[k];
        nz = q.nz * world.orient[k];
      }
      const push = r - q.d;
      pos[0] += nx * push;
      pos[2] += nz * push;
      const vn = vel[0] * nx + vel[2] * nz;
      if (vn < 0) {
        vel[0] -= vn * nx;
        vel[2] -= vn * nz;
      }
    }
    // 复核：推挤可能把角色推进旁边的楼里，还留在楼里就脱困
    if (buildingAt(world, pos[0], pos[2], pos[1]) >= 0) escapeBuildings(world, pos, vel, r);
    if (pos[0] === x0 && pos[2] === z0) break;
  }
  // 返回前再复核一次，保证角色不在任何楼里
  if (buildingAt(world, pos[0], pos[2], pos[1]) >= 0) escapeBuildings(world, pos, vel, r);
  // 最后复核支撑：报 grounded 时脚下得有楼顶。
  // 跨上矮楼楼顶后，隔壁高楼的墙可能把角色推出楼顶轮廓，这时不能还报 grounded。
  if (grounded && pos[1] > 0 && buildingAt(world, pos[0], pos[2], pos[1] - 0.01) < 0) grounded = false;
  return grounded;
}
