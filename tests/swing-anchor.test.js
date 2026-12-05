import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCity, makeCity, box } from './helpers/load-city.js';
import { CONFIG } from '../src/swing/config.js';
import { buildWorld } from '../src/swing/collision.js';
import { findAnchor } from '../src/swing/anchor.js';

const zero = [0, 0, 0];
const UP = Math.SQRT1_2;

// #0：x ∈ [40,50]，高 60；#1：x ∈ [15,25]，高 30；两者 z ∈ [-5,5]
const two = buildWorld(makeCity([box(60, 40, 50, -5, 5), box(30, 15, 25, -5, 5)]));

test('准星直射：命中前方楼的墙面', () => {
  const a = findAnchor(two, [0, 10, 0], [UP, UP, 0], zero);
  assert.equal(a.kind, 'aim');
  assert.equal(a.id, 1);
  assert.ok(Math.abs(a.point[0] - 15) < 0.05);
  assert.ok(a.point[1] - 10 >= CONFIG.minRise);
});

test('准星水平：墙面不够高，改挂楼顶边缘；被自家楼体挡住的远侧顶点跳过', () => {
  const a = findAnchor(two, [0, 10, 0], [1, 0, 0], zero);
  assert.equal(a.kind, 'edge');
  assert.equal(a.id, 1);
  assert.equal(a.point[1], 30);
  assert.ok(a.point[0] < 16, '应挂在近侧顶点 x=' + a.point[0]);
});

test('被别的楼挡住：楼顶边缘候选跳过，退到空中挂点', () => {
  const hand = [0, 50, 0];
  const open = buildWorld(makeCity([box(80, 40, 50, -5, 5)]));
  assert.equal(findAnchor(open, hand, [1, 0, 0], zero).kind, 'edge');
  const blocked = buildWorld(makeCity([box(80, 40, 50, -5, 5), box(75, 15, 25, -100, 100)]));
  assert.equal(findAnchor(blocked, hand, [1, 0, 0], zero).kind, 'sky');
});

test('空中兜底：前方 28 m、高 42 m；离地太近时抬高', () => {
  const w = buildWorld(makeCity([]));
  const a = findAnchor(w, [0, 10, 0], [1, 0, 0], zero);
  assert.equal(a.kind, 'sky');
  assert.equal(a.id, -1);
  assert.deepEqual(a.point, [28, 52, 0]);
  const low = findAnchor(w, [0, 1.5, 0], [1, 0, 0], zero, { ...CONFIG, skyUp: 5 });
  assert.equal(low.point[1], CONFIG.clearance + CONFIG.handHeight + CONFIG.skyMinClear);
});

test('太矮的楼不作为楼顶边缘候选', () => {
  const w = buildWorld(makeCity([box(8, 5, 10, -2, 2)]));
  assert.equal(findAnchor(w, [0, 2, 0], [1, 0, 0], zero).kind, 'sky');
});

test('高出不足 4 m 的候选被拒：楼够高、距离够远，但楼顶只比手高 1 m', () => {
  const w = buildWorld(makeCity([box(11, 15, 20, -2, 2)]));
  assert.equal(findAnchor(w, [0, 10, 0], [1, 0, 0], zero).kind, 'sky');
});

test('真实城市：陆家嘴能直接挂到上海中心', () => {
  const w = buildWorld(loadCity());
  const hand = [2058.8, 98.4, -96.4]; // #6251 楼顶（高 96.9 m），上海中心在其西北 48 m
  const aim = [-0.435, 0.733, 0.523]; // 朝上海中心（#169，632 m）墙面
  const a = findAnchor(w, hand, aim, zero);
  assert.equal(a.kind, 'aim');
  assert.equal(a.id, 169);
});
