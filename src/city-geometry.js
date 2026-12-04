import { ShapeUtils, Vector2, Color } from 'three';

const LOW = new Color(0x46525f);
const HIGH = new Color(0xece4d2);
const BASE_SHADE = 0.72;
const WATER_Y = 1.0;

function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function signedArea(flat) {
  let s = 0;
  const n = flat.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += flat[2 * i] * flat[2 * j + 1] - flat[2 * j] * flat[2 * i + 1];
  }
  return s / 2;
}

function openRing(flat) {
  const n = flat.length / 2;
  if (n > 1 && flat[0] === flat[2 * (n - 1)] && flat[1] === flat[2 * (n - 1) + 1]) {
    return flat.slice(0, -2);
  }
  return flat;
}

function reverseRing(flat) {
  const out = [];
  const n = flat.length / 2;
  for (let i = n - 1; i >= 0; i--) out.push(flat[2 * i], flat[2 * i + 1]);
  return out;
}

function orientCCW(flat) {
  return signedArea(flat) < 0 ? reverseRing(flat) : flat;
}

function put(arr, i, x, y, z) {
  arr[i * 3] = x;
  arr[i * 3 + 1] = y;
  arr[i * 3 + 2] = z;
}

function putColor(arr, i, r, g, b, k) {
  arr[i * 3] = r * k;
  arr[i * 3 + 1] = g * k;
  arr[i * 3 + 2] = b * k;
}

function toVec2(flat) {
  const arr = [];
  for (let i = 0; i < flat.length / 2; i++) arr.push(new Vector2(flat[2 * i], flat[2 * i + 1]));
  return arr;
}

/** 把所有楼合并成一个网格：墙面 + 屋顶，顶点色按高度渐变。 */
export function buildCityGeometry(city) {
  const blds = city.buildings;
  const rings = new Array(blds.length);
  let vCount = 0;
  let iCount = 0;
  for (let k = 0; k < blds.length; k++) {
    const flat = orientCCW(openRing(blds[k].slice(1)));
    const n = flat.length / 2;
    rings[k] = flat;
    vCount += n * 4 + n;
    iCount += n * 6 + (n - 2) * 3;
  }
  const positions = new Float32Array(vCount * 3);
  const colors = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  let v = 0;
  let ii = 0;
  for (let k = 0; k < blds.length; k++) {
    const h = blds[k][0];
    const flat = rings[k];
    const n = flat.length / 2;
    const t = Math.min(h / 300, 1);
    const jitter = 0.9 + 0.2 * hash01(k);
    const r = (LOW.r + (HIGH.r - LOW.r) * t) * jitter;
    const g = (LOW.g + (HIGH.g - LOW.g) * t) * jitter;
    const b = (LOW.b + (HIGH.b - LOW.b) * t) * jitter;
    for (let e = 0; e < n; e++) {
      const p = e;
      const q = (e + 1) % n;
      const ax = flat[2 * p];
      const ay = flat[2 * p + 1];
      const bx = flat[2 * q];
      const by = flat[2 * q + 1];
      const base = v;
      put(positions, v, ax, 0, -ay);
      putColor(colors, v++, r, g, b, BASE_SHADE);
      put(positions, v, bx, 0, -by);
      putColor(colors, v++, r, g, b, BASE_SHADE);
      put(positions, v, bx, h, -by);
      putColor(colors, v++, r, g, b, 1);
      put(positions, v, ax, h, -ay);
      putColor(colors, v++, r, g, b, 1);
      indices[ii++] = base;
      indices[ii++] = base + 1;
      indices[ii++] = base + 2;
      indices[ii++] = base;
      indices[ii++] = base + 2;
      indices[ii++] = base + 3;
    }
    let faces = [];
    try {
      faces = ShapeUtils.triangulateShape(toVec2(flat), []);
    } catch (err) {
      faces = []; // 个别自相交轮廓：只保留墙面
    }
    const rb = v;
    for (let i = 0; i < n; i++) {
      put(positions, v, flat[2 * i], h, -flat[2 * i + 1]);
      putColor(colors, v++, r, g, b, 1);
    }
    for (const f of faces) {
      const a = f[0];
      let b2 = f[1];
      let c = f[2];
      const ax = flat[2 * a];
      const ay = flat[2 * a + 1];
      const bx = flat[2 * b2];
      const by = flat[2 * b2 + 1];
      const cx = flat[2 * c];
      const cy = flat[2 * c + 1];
      if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0) {
        const tmp = b2;
        b2 = c;
        c = tmp;
      }
      indices[ii++] = rb + a;
      indices[ii++] = rb + b2;
      indices[ii++] = rb + c;
    }
  }
  return {
    positions,
    colors,
    indices,
    stats: { buildings: blds.length, vertices: vCount, triangles: iCount / 3 }
  };
}

/** 水面：外环 + 孔，位于 y = WATER_Y。 */
export function buildWaterGeometry(city) {
  let vCount = 0;
  let iCount = 0;
  const prepared = [];
  for (const area of city.water) {
    for (const outer of area.o) {
      const o = openRing(outer);
      if (o.length < 6) continue;
      const holes = (area.i || []).map(openRing).filter((r) => r.length >= 6);
      let faces = [];
      try {
        faces = ShapeUtils.triangulateShape(toVec2(o), holes.map(toVec2));
      } catch (err) {
        continue;
      }
      const all = [o, ...holes];
      const total = all.reduce((s, r) => s + r.length / 2, 0);
      prepared.push({ all, faces });
      vCount += total;
      iCount += faces.length * 3;
    }
  }
  const positions = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  let v = 0;
  let ii = 0;
  for (const p of prepared) {
    const base = v;
    for (const ring of p.all) {
      for (let i = 0; i < ring.length / 2; i++) {
        put(positions, v++, ring[2 * i], WATER_Y, -ring[2 * i + 1]);
      }
    }
    for (const f of p.faces) {
      indices[ii++] = base + f[0];
      indices[ii++] = base + f[1];
      indices[ii++] = base + f[2];
    }
  }
  // 统一朝上
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vz = positions[c + 2] - positions[a + 2];
    if (uz * vx - ux * vz < 0) {
      const tmp = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = tmp;
    }
  }
  return { positions, indices };
}

/** 网格空间索引：每格 cell 米，值是该格覆盖到的楼的下标数组。 */
export function buildSpatialIndex(city, cell = 50) {
  const map = new Map();
  let maxH = 0;
  city.buildings.forEach((b, idx) => {
    const h = b[0];
    if (h > maxH) maxH = h;
    const r = b.slice(1);
    let xmin = Infinity;
    let xmax = -Infinity;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (let i = 0; i < r.length; i += 2) {
      if (r[i] < xmin) xmin = r[i];
      if (r[i] > xmax) xmax = r[i];
      if (r[i + 1] < ymin) ymin = r[i + 1];
      if (r[i + 1] > ymax) ymax = r[i + 1];
    }
    for (let cx = Math.floor(xmin / cell); cx <= Math.floor(xmax / cell); cx++) {
      for (let cy = Math.floor(ymin / cell); cy <= Math.floor(ymax / cell); cy++) {
        const key = cx + ',' + cy;
        let list = map.get(key);
        if (!list) {
          list = [];
          map.set(key, list);
        }
        list.push(idx);
      }
    }
  });
  return { cell, maxH, map };
}

/** 返回 (x, north) 周围 radius 米内可能相交的楼下标集合。 */
export function queryIndex(index, x, north, radius = 0) {
  const out = new Set();
  const c = index.cell;
  for (let cx = Math.floor((x - radius) / c); cx <= Math.floor((x + radius) / c); cx++) {
    for (let cy = Math.floor((north - radius) / c); cy <= Math.floor((north + radius) / c); cy++) {
      const list = index.map.get(cx + ',' + cy);
      if (list) for (const i of list) out.add(i);
    }
  }
  return out;
}
