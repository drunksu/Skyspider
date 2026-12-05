import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCity, box } from './helpers/load-city.js';
import { CONFIG } from '../src/swing/config.js';
import { buildWorld, buildingAt, resolve } from '../src/swing/collision.js';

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
