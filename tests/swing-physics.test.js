import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCity, box } from './helpers/load-city.js';
import { CONFIG } from '../src/swing/config.js';
import { buildWorld, buildingAt } from '../src/swing/collision.js';
import { createPlayer, respawn, attach, release, jumpOff, stepPlayer } from '../src/swing/physics.js';

const dt = CONFIG.dt;
const empty = buildWorld(makeCity([]));
const idle = () => ({ dir: [0, 0, 0], jump: false, swing: false, reel: false, anchor: null });
const hold = () => ({ ...idle(), swing: true });
const sky = (x, y, z) => ({ point: [x, y, z], kind: 'sky', id: -1 });

function run(s, input, world, seconds, cfg = CONFIG, each) {
  const n = Math.round(seconds / cfg.dt);
  for (let i = 0; i < n; i++) {
    stepPlayer(s, input, world, cfg, cfg.dt);
    if (each) each();
  }
}

test('地面跑动：2 秒后达到 runSpeed', () => {
  const s = createPlayer();
  respawn(s, [0, 0, 0]);
  s.grounded = true;
  run(s, { ...idle(), dir: [1, 0, 0] }, empty, 2);
  assert.ok(Math.abs(Math.hypot(s.vel[0], s.vel[2]) - CONFIG.runSpeed) < 1e-6);
  assert.ok(s.pos[0] > 18 && s.pos[0] < 23, 'x=' + s.pos[0]);
  assert.equal(s.grounded, true);
});

test('松开方向键：很快停下', () => {
  const s = createPlayer();
  respawn(s, [0, 0, 0]);
  s.grounded = true;
  run(s, { ...idle(), dir: [1, 0, 0] }, empty, 1);
  run(s, idle(), empty, 0.5);
  assert.equal(Math.hypot(s.vel[0], s.vel[2]), 0);
});

test('起跳：最高约 1.9 m，落地后 grounded', () => {
  const s = createPlayer();
  respawn(s, [0, 0, 0]);
  s.grounded = true;
  let top = 0;
  stepPlayer(s, { ...idle(), jump: true }, empty, CONFIG, dt);
  assert.ok(s.events.includes('jump'));
  run(s, idle(), empty, 2, CONFIG, () => { top = Math.max(top, s.pos[1]); });
  assert.ok(top > 1.8 && top < 2.0, 'top=' + top);
  assert.equal(s.grounded, true);
  assert.equal(s.pos[1], 0);
});

test('土狼时间：走出楼顶边缘 0.12 秒内仍可起跳', () => {
  const world = buildWorld(makeCity([box(20, 0, 10, 0, 10)]));
  const s = createPlayer();
  respawn(s, [9.5, 20, -5]);
  s.grounded = true;
  run(s, { ...idle(), dir: [1, 0, 0] }, world, 0.2);
  assert.equal(s.grounded, false);
  assert.ok(s.airTime > 0 && s.airTime <= CONFIG.coyoteTime, 'airTime=' + s.airTime);
  stepPlayer(s, { ...idle(), jump: true }, world, CONFIG, dt);
  assert.ok(s.vel[1] > CONFIG.jumpSpeed - 1, 'vy=' + s.vel[1]);
});

test('从 100 m 落下：落地，不穿地', () => {
  const s = createPlayer();
  respawn(s, [0, 100, 0]);
  run(s, idle(), empty, 6);
  assert.equal(s.grounded, true);
  assert.equal(s.pos[1], 0);
  assert.equal(s.vel[1], 0);
});

test('落水：回到 lastSafe', () => {
  const world = buildWorld(makeCity([], [{ o: [[100, 100, 120, 100, 120, 120, 100, 120]] }]));
  const s = createPlayer();
  respawn(s, [0, 0, 0]);
  s.lastSafe = [0, 0, 0];
  respawn(s, [110, 5, -110]);
  s.events.length = 0;
  run(s, idle(), world, 2);
  assert.ok(s.events.includes('water'));
  assert.deepEqual(s.pos, [0, 0, 0]);
  assert.equal(s.grounded, true);
});

test('单摆：5 个来回能量波动小于 2%', () => {
  const cfg = { ...CONFIG, airDrag: 0 };
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  attach(s, sky(0, 200, 0), cfg);
  const g = cfg.gravity;
  const floor = g * (200 - s.rope.length);
  const E = () => 0.5 * (s.vel[0] ** 2 + s.vel[1] ** 2 + s.vel[2] ** 2) + g * (s.pos[1] + cfg.handHeight) - floor;
  const e0 = E();
  let worst = 0;
  const period = 2 * Math.PI * Math.sqrt(s.rope.length / g);
  run(s, hold(), empty, period * 5, cfg, () => { worst = Math.max(worst, Math.abs(E() - e0) / e0); });
  assert.ok(worst < 0.02, 'worst=' + worst);
  assert.equal(s.grounded, false);
  assert.ok(s.rope);
});

test('地面起荡：自动收丝后最低脚高不低于 1.5 m', () => {
  const s = createPlayer();
  respawn(s, [0, 0, 0]);
  s.grounded = true;
  attach(s, sky(28, 43.5, 0));
  let minFeet = Infinity;
  run(s, hold(), empty, 6, CONFIG, () => {
    if (!s.grounded && s.airTime > 0.3) minFeet = Math.min(minFeet, s.pos[1]);
  });
  assert.ok(minFeet >= 1.5, 'minFeet=' + minFeet);
  assert.ok(s.rope, 'still attached');
});

test('松手：速度乘 releaseBoost，vy 加 releaseUp', () => {
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  attach(s, sky(0, 200, 0));
  run(s, hold(), empty, 1);
  const before = s.vel.slice();
  release(s);
  assert.equal(s.rope, null);
  assert.ok(Math.abs(s.vel[0] - before[0] * CONFIG.releaseBoost) < 1e-9);
  assert.ok(Math.abs(s.vel[1] - (before[1] * CONFIG.releaseBoost + CONFIG.releaseUp)) < 1e-9);
  assert.ok(Math.abs(s.vel[2] - before[2] * CONFIG.releaseBoost) < 1e-9);
  assert.ok(s.events.includes('release'));
});

test('手动收丝：丝变短，角色被拉向挂点并获得向上速度', () => {
  const s = createPlayer();
  respawn(s, [0, 70, 0]);
  attach(s, sky(0, 100, 0));
  run(s, hold(), empty, 0.5);
  const y0 = s.pos[1];
  const len0 = s.rope.length;
  run(s, { ...hold(), reel: true }, empty, 0.5);
  assert.ok(Math.abs(len0 - s.rope.length - CONFIG.reelSpeed * 0.5) < 1e-6);
  assert.ok(s.pos[1] > y0 + 6, 'rose ' + (s.pos[1] - y0));
  assert.ok(s.vel[1] > 10, 'vy=' + s.vel[1]);
});

test('摆荡中碰到楼顶：落地即断丝，不留在楼里', () => {
  const world = buildWorld(makeCity([box(10, 35, 45, -5, 5)]));
  const s = createPlayer();
  respawn(s, [0, 30, 0]);
  attach(s, sky(40, 60, 0));
  let landed = false;
  run(s, hold(), world, 4, CONFIG, () => {
    if (s.events.includes('land')) landed = true;
    assert.equal(buildingAt(world, s.pos[0], s.pos[2], s.pos[1]), -1);
  });
  assert.ok(landed);
  assert.equal(s.rope, null);
});

test('蹬丝跳起：断丝并加向上的速度', () => {
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  attach(s, sky(0, 200, 0));
  run(s, hold(), empty, 1);
  const vy = s.vel[1];
  jumpOff(s);
  assert.equal(s.rope, null);
  assert.ok(Math.abs(s.vel[1] - (vy + CONFIG.jumpOffUp)) < 1e-9);
  assert.ok(s.events.includes('jumpoff'));
  attach(s, sky(0, 200, 0));
  run(s, hold(), empty, 0.5);
  const vy2 = s.vel[1];
  stepPlayer(s, { ...hold(), jump: true }, empty, CONFIG, dt);
  assert.equal(s.rope, null);
  assert.ok(s.vel[1] > vy2 + CONFIG.jumpOffUp - 1);
});

test('蹬丝跳起后：按住左键不再出丝（松开左键再按住才重新出丝）', () => {
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  const anchor = sky(0, 200, 0);
  // 先挂上丝
  stepPlayer(s, { ...hold(), anchor }, empty, CONFIG, dt);
  assert.ok(s.rope, 'rope attached');
  // 蹬丝跳起：断丝
  s.events.length = 0;
  stepPlayer(s, { ...hold(), jump: true, anchor }, empty, CONFIG, dt);
  assert.equal(s.rope, null, 'rope cut by the kick');
  assert.ok(s.events.includes('jumpoff'), JSON.stringify(s.events));
  // 按住左键不放：1 秒（120 步）内丝不能再自动接上，也不能再次蹬丝跳起
  s.events.length = 0;
  run(s, { ...hold(), anchor }, empty, 1);
  assert.equal(s.rope, null, 'rope must stay cut while the left button is held');
  assert.equal(s.events.filter((e) => e === 'attach').length, 0, JSON.stringify(s.events));
  assert.equal(s.events.filter((e) => e === 'jumpoff').length, 0, JSON.stringify(s.events));
  // 松开左键一步（解除一次性锁定），再按住 → 重新出丝
  stepPlayer(s, { ...idle(), anchor }, empty, CONFIG, dt);
  stepPlayer(s, { ...hold(), anchor }, empty, CONFIG, dt);
  assert.ok(s.rope, 'rope attaches again after the button is released and pressed');
  assert.ok(s.events.includes('attach'), JSON.stringify(s.events));
});

test('控制优先级：蹬丝跳起 > 松手 > 出丝', () => {
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  attach(s, sky(0, 200, 0));
  run(s, hold(), empty, 1);
  const before = s.vel.slice();
  s.events.length = 0;
  // 同一帧：松开左键（swing=false）并按空格 → 蹬丝跳起优先于松手
  stepPlayer(s, { ...idle(), jump: true }, empty, CONFIG, dt);
  assert.equal(s.rope, null);
  assert.ok(s.events.includes('jumpoff'), JSON.stringify(s.events));
  assert.ok(!s.events.includes('release'), JSON.stringify(s.events));
  // 蹬丝跳起不加 releaseBoost：vy = (vy - g·dt)·(1 - drag·dt) + jumpOffUp
  const k = 1 - CONFIG.airDrag * CONFIG.dt;
  const wantVy = (before[1] - CONFIG.gravity * CONFIG.dt) * k + CONFIG.jumpOffUp;
  assert.ok(Math.abs(s.vel[1] - wantVy) < 1e-9, 'vy=' + s.vel[1] + ' want=' + wantVy);
});

test('按住左键出丝，松开即放手', () => {
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  stepPlayer(s, { ...hold(), anchor: sky(0, 200, 0) }, empty, CONFIG, dt);
  assert.ok(s.rope);
  assert.equal(s.rope.kind, 'sky');
  assert.ok(s.events.includes('attach'));
  stepPlayer(s, idle(), empty, CONFIG, dt);
  assert.equal(s.rope, null);
  assert.ok(s.events.includes('release'));
});

test('蹬丝跳起：按一次空格只出 jumpoff，不会随后补一个普通起跳', () => {
  const s = createPlayer();
  respawn(s, [0, 0, 0]);
  s.grounded = true;
  attach(s, sky(10, 1.5, 0));
  s.events.length = 0;
  // 按一次空格：设计 §3 规定挂着丝时空格是“蹬丝跳起”，不再额外给一次地面起跳
  stepPlayer(s, { ...hold(), jump: true }, empty, CONFIG, dt);
  const vy = s.vel[1];
  assert.equal(s.rope, null, 'rope cut by jumpoff');
  assert.ok(Math.abs(vy - (CONFIG.jumpOffUp - CONFIG.gravity * CONFIG.dt)) < 1e-9, 'vy=' + vy);
  // 这一下跳跃已被消费，之后不能再从缓冲里补一个 jump
  run(s, hold(), empty, 0.3);
  assert.equal(s.events.filter((e) => e === 'jumpoff').length, 1, JSON.stringify(s.events));
  assert.equal(s.events.filter((e) => e === 'jump').length, 0, JSON.stringify(s.events));
});

test('松手加速不被限速削掉：高空高速松手后速度乘 releaseBoost', () => {
  const s = createPlayer();
  respawn(s, [30, 160, 0]);
  attach(s, sky(0, 200, 0));
  s.vel = [58, 0, 0]; // 摆荡速度高于 maxSpeed / releaseBoost = 60 / 1.12
  s.events.length = 0;
  const k = 1 - CONFIG.airDrag * CONFIG.dt; // 松手之前空气阻力先作用
  const before = Math.hypot(s.vel[0], s.vel[1], s.vel[2]);
  stepPlayer(s, { ...idle(), swing: false }, empty, CONFIG, dt);
  assert.equal(s.rope, null);
  assert.ok(s.events.includes('release'));
  // 松手：v ×= releaseBoost、vy += releaseUp；松手在限速之后，加速不该被削掉
  const wantVx = before * k * CONFIG.releaseBoost;
  const wantVy = (0 - CONFIG.gravity * CONFIG.dt) * k * CONFIG.releaseBoost + CONFIG.releaseUp;
  assert.ok(Math.abs(s.vel[0] - wantVx) < 1e-9, 'vx=' + s.vel[0] + ' want=' + wantVx);
  assert.ok(Math.abs(s.vel[1] - wantVy) < 1e-9, 'vy=' + s.vel[1] + ' want=' + wantVy);
  const after = Math.hypot(s.vel[0], s.vel[1], s.vel[2]);
  assert.ok(after > CONFIG.maxSpeed, 'speed after=' + after);
});
