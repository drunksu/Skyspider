import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCity, makeCity, box } from './helpers/load-city.js';
import {
  buildWorld,
  buildingAt,
  castRay,
  segmentClear,
  surfaceBelow,
  inWater,
  findSpawn,
  queryIds
} from '../src/swing/collision.js';

// #0：x ∈ [0,10]，z ∈ [-10,0]，高 20；#1：x ∈ [40,50]，高 8；水面：north ∈ [100,120]，孔 north ∈ [105,110]
const world = buildWorld(makeCity(
  [box(20, 0, 10, 0, 10), box(8, 40, 50, 0, 10)],
  [{ o: [[100, 100, 120, 100, 120, 120, 100, 120]], i: [[105, 105, 110, 105, 110, 110, 105, 110]] }]
));

test('buildingAt：轮廓内且低于楼顶才算在楼里', () => {
  assert.equal(buildingAt(world, 5, -5, 19.9), 0);
  assert.equal(buildingAt(world, 5, -5, 20), -1);
  assert.equal(buildingAt(world, -1, -5, 1), -1);
  assert.equal(buildingAt(world, 45, -5, 1), 1);
});

test('castRay：命中墙面与屋顶', () => {
  const wall = castRay(world, [-5, 5, -5], [1, 0, 0], 50);
  assert.ok(wall);
  assert.equal(wall.id, 0);
  assert.ok(Math.abs(wall.point[0]) < 0.05);
  const roof = castRay(world, [5, 30, -5], [0, -1, 0], 50);
  assert.ok(roof);
  assert.ok(Math.abs(roof.point[1] - 20) < 0.05);
  assert.equal(castRay(world, [-5, 5, -5], [-1, 0, 0], 50), null);
});

test('segmentClear：穿过楼体为不通', () => {
  assert.equal(segmentClear(world, [-5, 5, -5], [15, 5, -5]), false);
  assert.equal(segmentClear(world, [-5, 25, -5], [15, 25, -5]), true);
});

test('surfaceBelow：正下方最高的表面', () => {
  assert.equal(surfaceBelow(world, 5, -5, 30), 20);
  assert.equal(surfaceBelow(world, 5, -5, 10), 0);
  assert.equal(surfaceBelow(world, -5, -5, 30), 0);
});

test('inWater：外环内且不在孔内', () => {
  assert.equal(inWater(world, 102, -102), true);
  assert.equal(inWater(world, 107, -107), false);
  assert.equal(inWater(world, 50, -50), false);
});

test('queryIds：按半径返回候选楼', () => {
  assert.deepEqual(queryIds(world, 5, -5, 1).sort(), [0]);
  assert.deepEqual(queryIds(world, 5, -5, 60).sort(), [0, 1]);
});

test('真实城市：13,388 栋楼，出生点落在陆家嘴楼顶', () => {
  const w = buildWorld(loadCity());
  assert.equal(w.heights.length, 13388);
  const s = findSpawn(w);
  assert.ok(s[1] >= 120 && s[1] <= 220, 'spawn height ' + s[1]);
  const id = buildingAt(w, s[0], s[2], s[1] - 1);
  assert.ok(id >= 0);
  assert.equal(w.heights[id], s[1]);
});

test('空城市：buildWorld 不抛错，查询返回空', () => {
  let w = null;
  assert.doesNotThrow(() => {
    w = buildWorld(makeCity([]));
  });
  assert.equal(buildingAt(w, 0, 0, 1), -1);
  assert.deepEqual(queryIds(w, 0, 0, 50), []);
  assert.equal(surfaceBelow(w, 0, 0, 10), 0);
  assert.equal(inWater(w, 0, 0), false);
});
