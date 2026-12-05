import { CONFIG } from './config.js';
import { clamp, dist3 } from './math.js';
import { resolve, inWater } from './collision.js';

/** 角色状态。pos 是脚底位置，vel 是速度（m/s）。events 累积事件，由调用方读取后清空。 */
export function createPlayer() {
  return {
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    grounded: false,
    airTime: 0,
    jumpBuffer: 0,
    rope: null,
    kickLock: false,
    lastSafe: [0, 0, 0],
    safeTimer: 0,
    events: []
  };
}

/** 把角色放到 pos：速度清零、断丝、解除蹬丝跳起的一次性锁定。 */
export function respawn(s, pos) {
  s.pos = pos.slice();
  s.vel = [0, 0, 0];
  s.rope = null;
  s.kickLock = false;
  s.grounded = false;
  s.airTime = 0;
  s.jumpBuffer = 0;
  s.events.push('respawn');
}

/** 出丝：丝长等于手到挂点的距离。 */
export function attach(s, anchor, cfg = CONFIG) {
  const hand = [s.pos[0], s.pos[1] + cfg.handHeight, s.pos[2]];
  s.rope = {
    anchor: anchor.point.slice(),
    length: clamp(dist3(hand, anchor.point), cfg.ropeMinLen, cfg.ropeMaxLen),
    kind: anchor.kind,
    id: anchor.id
  };
  s.events.push('attach');
}

/** 松手：速度乘 releaseBoost，再加一份向上的速度。 */
export function release(s, cfg = CONFIG) {
  if (!s.rope) return;
  s.rope = null;
  s.vel[0] *= cfg.releaseBoost;
  s.vel[1] = s.vel[1] * cfg.releaseBoost + cfg.releaseUp;
  s.vel[2] *= cfg.releaseBoost;
  s.events.push('release');
}

/**
 * 跳跃被“蹬丝跳起”消费掉时的标记：跳跃缓冲为负表示“这一下已经用掉了”，
 * 等按键松开才允许再次起跳，免得同一次按下在蹬丝跳起之后又补一个普通起跳
 * （设计 §3：挂着丝时空格是蹬丝跳起，不是地面起跳）。
 */
const JUMP_CONSUMED = -1;

/**
 * 蹬丝跳起：断丝并加向上的速度，不乘 releaseBoost。
 * 同时上一次性锁定（kickLock）：蹬丝跳起之后即使左键还按着也不再出丝，
 * 直到玩家松开左键（设计 §3/§4.3 的优先级：蹬丝跳起 > 松手 > 出丝）。
 * 没有这个锁定的话，按住左键时断掉的丝会在下一个子步被重新接上，
 * 蹬丝跳起与它给的向上速度都被吃掉。
 */
export function jumpOff(s, cfg = CONFIG) {
  if (!s.rope) return;
  s.rope = null;
  s.vel[1] += cfg.jumpOffUp;
  s.jumpBuffer = JUMP_CONSUMED;
  s.kickLock = true;
  s.events.push('jumpoff');
}

/** 收丝与摆荡加力。返回本步是否在手动收丝。 */
function ropeForces(s, input, cfg, dt) {
  const rope = s.rope;
  let reeling = false;
  if (input.reel) {
    if (rope.length > cfg.ropeMinLen) {
      rope.length = Math.max(cfg.ropeMinLen, rope.length - cfg.reelSpeed * dt);
      reeling = true;
    }
  } else {
    const target = Math.max(cfg.ropeMinLen, rope.anchor[1] - (cfg.clearance + cfg.handHeight));
    if (rope.length > target) {
      const rate = clamp((rope.length - target) * cfg.autoReelRate, cfg.autoReelMin, cfg.autoReelMax);
      rope.length = Math.max(target, rope.length - rate * dt);
    }
  }
  const dir = input.dir;
  if (dir[0] === 0 && dir[2] === 0) return reeling;
  const dx = s.pos[0] - rope.anchor[0];
  const dy = s.pos[1] + cfg.handHeight - rope.anchor[1];
  const dz = s.pos[2] - rope.anchor[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < rope.length - 0.01 || dist < 1e-6) return reeling;
  const nx = dx / dist, ny = dy / dist, nz = dz / dist;
  const dn = dir[0] * nx + dir[2] * nz;
  const tx = dir[0] - dn * nx, ty = -dn * ny, tz = dir[2] - dn * nz;
  const tl = Math.hypot(tx, ty, tz);
  if (tl > 1e-6) {
    const a = (cfg.swingAccel * dt) / tl;
    s.vel[0] += tx * a;
    s.vel[1] += ty * a;
    s.vel[2] += tz * a;
  }
  return reeling;
}

/** 积分前手部相对挂点的径向方向（单位向量）；重合时返回 null。 */
function radial(s, cfg) {
  const A = s.rope.anchor;
  const dx = s.pos[0] - A[0];
  const dy = s.pos[1] + cfg.handHeight - A[1];
  const dz = s.pos[2] - A[2];
  const d = Math.hypot(dx, dy, dz);
  return d > 1e-6 ? [dx / d, dy / d, dz / d] : null;
}

/**
 * 丝线约束：只能拉不能推。绷紧时去掉向外的径向速度，
 * 位置沿球面走弧线，切向速度保持模长（等价于角度坐标下的辛欧拉）。
 */
function ropeConstraint(s, n0, reeling, cfg, dt) {
  if (!n0) return;
  const rope = s.rope;
  const A = rope.anchor;
  const v = s.vel;
  const L = rope.length;
  const dx = s.pos[0] - A[0];
  const dy = s.pos[1] + cfg.handHeight - A[1];
  const dz = s.pos[2] - A[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < L - 1e-6) return;
  const n1x = dx / dist, n1y = dy / dist, n1z = dz / dist;
  const vr0 = v[0] * n0[0] + v[1] * n0[1] + v[2] * n0[2];
  const vr = reeling ? Math.min(vr0, -cfg.reelSpeed) : Math.min(vr0, 0);
  const tx = v[0] - vr0 * n0[0], ty = v[1] - vr0 * n0[1], tz = v[2] - vr0 * n0[2];
  const rad = reeling ? L : L + (vr < 0 ? vr * dt : 0);
  s.pos[0] = A[0] + n1x * rad;
  s.pos[1] = A[1] + n1y * rad - cfg.handHeight;
  s.pos[2] = A[2] + n1z * rad;
  const tt = tx * n1x + ty * n1y + tz * n1z;
  let rx = tx - tt * n1x, ry = ty - tt * n1y, rz = tz - tt * n1z;
  const tl = Math.hypot(tx, ty, tz);
  const rl = Math.hypot(rx, ry, rz);
  if (rl > 1e-9) {
    const m = tl / rl;
    rx *= m;
    ry *= m;
    rz *= m;
  }
  v[0] = rx + vr * n1x;
  v[1] = ry + vr * n1y;
  v[2] = rz + vr * n1z;
}

/**
 * 推进一步。input: { dir, jump, swing, reel, anchor }。
 * 步骤顺序按设计 §4.2：水平输入与起跳 → 重力、阻力与限速 → 丝线（出丝/放手/蹬丝跳起）→
 * 收丝与摆荡加力 → 积分 → 丝线约束 → 碰撞。
 *
 * input.swing 是电平信号（左键按住的每一帧都为真），input.jump 是按下的那一步为真。
 * 丝线规则的优先级是蹬丝跳起 > 松手 > 出丝：蹬丝跳起之后丝保持断开，
 * 直到 input.swing 变回假（左键松开）才允许重新出丝。
 */
export function stepPlayer(s, input, world, cfg = CONFIG, dt = cfg.dt) {
  const pos = s.pos;
  const vel = s.vel;
  const wasGrounded = s.grounded;

  // 计时器：跳跃缓冲按下填满、松开衰减；被蹬丝跳起消费掉时保持锁定，等按键松开才解锁
  if (s.jumpBuffer < 0) {
    if (!input.jump) s.jumpBuffer = 0;
  } else {
    s.jumpBuffer = input.jump ? cfg.jumpBuffer : Math.max(0, s.jumpBuffer - dt);
  }
  s.airTime = s.grounded ? 0 : s.airTime + dt;

  // 水平输入
  const dir = input.dir;
  const hasInput = dir[0] !== 0 || dir[2] !== 0;
  if (s.grounded) {
    const tx = dir[0] * cfg.runSpeed;
    const tz = dir[2] * cfg.runSpeed;
    const rate = (hasInput ? cfg.groundAccel : cfg.groundDecel) * dt;
    const dx = tx - vel[0];
    const dz = tz - vel[2];
    const dl = Math.hypot(dx, dz);
    if (dl <= rate) {
      vel[0] = tx;
      vel[2] = tz;
    } else {
      vel[0] += (dx / dl) * rate;
      vel[2] += (dz / dl) * rate;
    }
  } else if (hasInput) {
    const along = vel[0] * dir[0] + vel[2] * dir[2];
    if (along < cfg.airSpeedLimit) {
      vel[0] += dir[0] * cfg.airAccel * dt;
      vel[2] += dir[2] * cfg.airAccel * dt;
    }
  }

  // 起跳
  const canJump = s.grounded || (s.airTime > 0 && s.airTime <= cfg.coyoteTime);
  if (s.jumpBuffer > 0 && canJump && !s.rope) {
    vel[1] = cfg.jumpSpeed;
    s.grounded = false;
    s.jumpBuffer = 0;
    s.events.push('jump');
  }

  // 重力、空气阻力、限速
  vel[1] -= cfg.gravity * dt;
  if (!s.grounded) {
    const k = 1 - cfg.airDrag * dt;
    vel[0] *= k;
    vel[1] *= k;
    vel[2] *= k;
  }
  const sp = Math.hypot(vel[0], vel[1], vel[2]);
  if (sp > cfg.maxSpeed) {
    const k = cfg.maxSpeed / sp;
    vel[0] *= k;
    vel[1] *= k;
    vel[2] *= k;
  }

  // 出丝、放手、蹬丝跳起（设计 §4.2 第 5 步：放在重力、阻力与限速之后，
  // 松手的加速不会被限速削掉；起跳在第 2 步，丝还在时不会同时给一次地面起跳）
  //
  // 优先级：蹬丝跳起 > 松手 > 出丝（设计 §3/§4.3）。
  // 蹬丝跳起后有一次性锁定 kickLock：左键还按着也不再出丝，
  // 松开左键才解锁（上一行解除）。
  if (!input.swing) s.kickLock = false;
  if (input.jump && s.rope) jumpOff(s, cfg);
  else if (input.swing && !s.rope && input.anchor && !s.kickLock) attach(s, input.anchor, cfg);
  else if (!input.swing && s.rope) release(s, cfg);

  // 丝线：收丝、摆荡加力
  let reeling = false;
  let n0 = null;
  if (s.rope) {
    reeling = ropeForces(s, input, cfg, dt);
    n0 = radial(s, cfg);
  }

  // 积分
  pos[0] += vel[0] * dt;
  pos[1] += vel[1] * dt;
  pos[2] += vel[2] * dt;

  // 丝线约束
  if (s.rope) ropeConstraint(s, n0, reeling, cfg, dt);

  // 碰撞：落地或上顶即断丝
  s.grounded = resolve(world, pos, vel, cfg);
  const landed = s.grounded && !wasGrounded;
  if (landed) {
    s.events.push('land');
    s.rope = null;
  }

  // 落水：回到最近一次站稳的位置
  if (pos[1] <= world.waterLevel && inWater(world, pos[0], pos[2])) {
    s.events.push('water');
    respawn(s, s.lastSafe);
    return;
  }

  // 记录安全位置
  if (s.grounded) {
    s.safeTimer += dt;
    if (s.safeTimer >= 0.5) {
      s.safeTimer = 0;
      s.lastSafe = pos.slice();
    }
  }
}
