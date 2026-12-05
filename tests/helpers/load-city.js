import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 在 Node 里加载 dist/city.js（经典脚本，赋值给 window.CITY）。 */
export function loadCity() {
  const src = fs.readFileSync(path.join(root, 'dist', 'city.js'), 'utf8');
  const win = {};
  new Function('window', src)(win);
  return win.CITY;
}

/** 合成城市：buildings 是 [h, x0, n0, x1, n1, ...] 的数组；water 是 [{ o: [环], i: [环] }]，环是 [x, n, ...]。 */
export function makeCity(buildings, water = []) {
  return {
    origin: [0, 0],
    bbox: [0, 0, 0, 0],
    extent: {},
    buildings,
    water: water.map((w) => ({ o: w.o.map((r) => r.slice()), i: (w.i || []).map((r) => r.slice()) }))
  };
}

/** 矩形楼：x ∈ [x0, x1]，north ∈ [n0, n1]。 */
export function box(h, x0, x1, n0, n1) {
  return [h, x0, n0, x1, n0, x1, n1, x0, n1];
}
