import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCity, box } from './helpers/load-city.js';
import { CONFIG } from '../src/swing/config.js';
import { buildWorld, buildingAt, pointInRing, resolve } from '../src/swing/collision.js';

const world = buildWorld(makeCity([box(20, 0, 10, 0, 10)])); // #0：x ∈ [0,10]，z ∈ [-10,0]，高 20
const dt = CONFIG.dt;

test('60 m/s 正撞 10 m 厚的楼：不穿模，撞墙后法向速度归零', () => {
  const pos = [-0.2, 5, -5], vel = [60, 0, 0];
  for (let i = 0; i < 240; i++) {
    pos[0] += vel[0] * dt;
    pos[1] += vel[1] * dt;
    pos[2] += vel[2] * dt;
    const grounded = resolve(world, pos, vel);
    assert.equal(grounded, false);
    assert.equal(buildingAt(world, pos[0], pos[2], pos[1]), -1);
    assert.ok(pos[0] <= -0.5 + 1e-6);
  }
  assert.equal(vel[0], 0);
});

test('斜着撞墙：保留贴墙滑动', () => {
  const pos = [-0.2, 5, -5], vel = [30, 0, 12];
  for (let i = 0; i < 60; i++) {
    pos[0] += vel[0] * dt;
    pos[2] += vel[2] * dt;
    resolve(world, pos, vel);
  }
  assert.equal(vel[0], 0);
  assert.ok(Math.abs(vel[2] - 12) < 1e-6);
  assert.ok(pos[2] > -5);
});

test('从上方落到楼顶：站住', () => {
  const pos = [5, 25, -5], vel = [0, 0, 0];
  let grounded = false;
  for (let i = 0; i < 240 && !grounded; i++) {
    vel[1] -= CONFIG.gravity * dt;
    pos[1] += vel[1] * dt;
    grounded = resolve(world, pos, vel);
  }
  assert.equal(grounded, true);
  assert.equal(pos[1], 20);
  assert.equal(vel[1], 0);
});

test('站在楼顶边缘往外走：掉下去，不会被拉回楼顶', () => {
  const pos = [9.9, 20, -5], vel = [11, 0, 0];
  let grounded = true;
  for (let i = 0; i < 60; i++) {
    vel[1] -= CONFIG.gravity * dt;
    pos[0] += vel[0] * dt;
    pos[1] += vel[1] * dt;
    grounded = resolve(world, pos, vel);
  }
  assert.equal(grounded, false);
  assert.ok(pos[1] < 20);
  assert.equal(buildingAt(world, pos[0], pos[2], pos[1]), -1);
});

test('脚离楼顶不到 stepUp 且朝楼内运动：跨上楼顶', () => {
  const pos = [-0.3, 19.5, -5], vel = [5, 0, 0];
  const grounded = resolve(world, pos, vel);
  assert.equal(grounded, true);
  assert.equal(pos[1], 20);
  assert.equal(buildingAt(world, pos[0], pos[2], 19.9), 0);
});

test('地面：脚不低于 0，落地为 grounded', () => {
  const pos = [-5, -0.1, -5], vel = [0, -3, 0];
  const grounded = resolve(world, pos, vel);
  assert.equal(grounded, true);
  assert.equal(pos[1], 0);
  assert.equal(vel[1], 0);
});

test('两栋共墙的楼：resolve 后角色不会被留在楼里', () => {
  // #0 与 #1 共用 x = 10 这面墙：单独推任何一栋都会把角色推进另一栋体内
  const w2 = buildWorld(makeCity([box(20, 0, 10, 0, 10), box(20, 10, 20, 0, 10)]));
  const pos = [9.6, 5, -5], vel = [30, 0, 0];
  for (let i = 0; i < 30; i++) {
    pos[0] += vel[0] * dt;
    pos[2] += vel[2] * dt;
    resolve(w2, pos, vel);
    assert.equal(buildingAt(w2, pos[0], pos[2], pos[1]), -1, '第 ' + i + ' 帧还留在楼里');
  }
  // 脱困之后还能自由走动
  pos[2] += 1;
  resolve(w2, pos, vel);
  assert.equal(buildingAt(w2, pos[0], pos[2], pos[1]), -1);
});

test('两栋互相重叠的楼：resolve 后角色不会被留在楼里', () => {
  // #0 与 #1 在 x ∈ [8, 10] 上重叠，角色被两栋楼同时包住
  const w3 = buildWorld(makeCity([box(20, 0, 10, 0, 10), box(20, 8, 18, -4, 6)]));
  const pos = [9, 5, -3], vel = [0, 0, 0];
  resolve(w3, pos, vel);
  assert.equal(buildingAt(w3, pos[0], pos[2], pos[1]), -1);
  pos[0] += 0.5;
  resolve(w3, pos, vel);
  assert.equal(buildingAt(w3, pos[0], pos[2], pos[1]), -1);
});

test('矮楼旁边的高墙把角色推出楼顶：不能还报 grounded', () => {
  // #0 矮楼 h=10，x ∈ [0,10]；#1 高楼 h=15，x ∈ [0.3,10]（轮廓落在矮楼里面）
  // 跨上矮楼楼顶后，高楼的墙会把角色往矮楼外面推
  const w5 = buildWorld(makeCity([box(10, 0, 10, 0, 10), box(15, 0.3, 10, 0, 10)]));
  const pos = [-0.2, 9.5, -5], vel = [5, 0, 0];
  const grounded = resolve(w5, pos, vel);
  assert.equal(grounded, false, '被推出楼顶后不该还报 grounded');
  assert.equal(buildingAt(w5, pos[0], pos[2], pos[1]), -1);
});

test('凹形楼：重心在轮廓外时，跨上台阶后角色站在楼顶上', () => {
  // L 形楼：x ∈ [0,10] 且 north ∈ [0,10] 减去 x ∈ [4,10] 且 north ∈ [4,10] 的缺口
  // 顶点平均的重心在 (4.67, north 4.67)，正好落在缺口里（轮廓外）
  const lShape = [20, 0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10];
  const w4 = buildWorld(makeCity([lShape]));
  const k = 0;
  // 缺口那条边（z = -4）外侧：脚离楼顶 0.5 m，正朝楼里走
  const pos = [7, 19.5, -4.4], vel = [0, 0, 5];
  const grounded = resolve(w4, pos, vel);
  assert.equal(grounded, true);
  assert.equal(pos[1], 20);
  assert.ok(pointInRing(w4.rings[k], pos[0], pos[2]), '角色没落在楼顶轮廓内');
  assert.equal(buildingAt(w4, pos[0], pos[2], pos[1] - 0.1), k);
});
