import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCityGeometry,
  buildWaterGeometry,
  buildSpatialIndex,
  queryIndex
} from '../src/city-geometry.js';

function normal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

function tri(g, i) {
  return [0, 1, 2].map((k) => {
    const v = g.indices[i * 3 + k] * 3;
    return [g.positions[v], g.positions[v + 1], g.positions[v + 2]];
  });
}

function checkOrientation(g, cx, cz) {
  let roof = 0;
  let wall = 0;
  for (let i = 0; i < g.stats.triangles; i++) {
    const [a, b, c] = tri(g, i);
    const n = normal(a, b, c);
    if (Math.abs(n[1]) > 1e-9) {
      roof++;
      assert.ok(n[1] > 0, 'roof normal must face up');
    } else {
      wall++;
      const mx = (a[0] + b[0] + c[0]) / 3 - cx;
      const mz = (a[2] + b[2] + c[2]) / 3 - cz;
      assert.ok(n[0] * mx + n[2] * mz > 0, 'wall normal must face outward');
    }
  }
  return { roof, wall };
}

test('单栋方形楼：顶点数与三角形数正确', () => {
  const city = { buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10]], water: [] };
  const g = buildCityGeometry(city);
  assert.equal(g.stats.buildings, 1);
  assert.equal(g.stats.vertices, 20);
  assert.equal(g.stats.triangles, 10);
});

test('屋顶三角形朝上，墙面三角形朝外', () => {
  const city = { buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10]], water: [] };
  const g = buildCityGeometry(city);
  const { roof, wall } = checkOrientation(g, 5, -5);
  assert.equal(roof, 2);
  assert.equal(wall, 8);
});

test('顺时针轮廓同样得到朝外的墙面', () => {
  const cw = buildCityGeometry({ buildings: [[10, 0, 0, 0, 10, 10, 10, 10, 0]], water: [] });
  assert.equal(cw.stats.triangles, 10);
  const { roof, wall } = checkOrientation(cw, 5, -5);
  assert.equal(roof, 2);
  assert.equal(wall, 8);
});

test('闭合轮廓（首尾重复点）不会被当成多余顶点', () => {
  const g = buildCityGeometry({ buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10, 0, 0]], water: [] });
  assert.equal(g.stats.vertices, 20);
  assert.equal(g.stats.triangles, 10);
});

test('空间索引：按网格返回附近的楼', () => {
  const city = {
    buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10], [20, 500, 500, 510, 500, 510, 510, 500, 510]],
    water: []
  };
  const idx = buildSpatialIndex(city, 50);
  assert.equal(idx.maxH, 20);
  const near = queryIndex(idx, 5, 5, 0);
  assert.ok(near.has(0));
  assert.ok(!near.has(1));
  assert.equal(queryIndex(idx, 5, 5, 600).size, 2);
});

test('水面带孔：三角形朝上', () => {
  const city = {
    buildings: [],
    water: [{ o: [[0, 0, 100, 0, 100, 100, 0, 100]], i: [[[20, 20, 40, 20, 40, 40, 20, 40]]] }]
  };
  const g = buildWaterGeometry(city);
  assert.ok(g.indices.length > 0);
  for (let i = 0; i < g.indices.length / 3; i++) {
    const [a, b, c] = tri(g, i);
    assert.ok(normal(a, b, c)[1] > 0, 'water triangle must face up');
  }
});
