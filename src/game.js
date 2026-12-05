import { createScene } from './scene.js';
import { CONFIG } from './swing/config.js';
import { buildWorld, findSpawn } from './swing/collision.js';
import { findAnchor } from './swing/anchor.js';
import { createPlayer, respawn, stepPlayer } from './swing/physics.js';
import { createInput } from './swing/input.js';
import { createChaseCamera } from './swing/camera.js';
import { createHud } from './swing/hud.js';
import { createPlayerModel } from './swing/player-model.js';
import { createRope } from './swing/rope.js';

const city = window.CITY;
const cfg = CONFIG;
const manual = new URLSearchParams(location.search).has('manual');

const { renderer, scene, camera, stats } = createScene(city, { fov: cfg.fovMin, near: 0.5 });
const world = buildWorld(city, cfg);
const spawn = findSpawn(world);
const player = createPlayer();
respawn(player, spawn);
player.lastSafe = spawn.slice();
player.events.length = 0;

const input = createInput(renderer.domElement);
const cam = createChaseCamera(camera, world, cfg);
const hud = createHud();
const model = createPlayerModel(world, cfg);
const rope = createRope();
scene.add(model.group, model.shadow, rope.group);
cam.setAim(Math.PI / 2, -0.15); // 初始朝西（外滩方向），略微俯视

let candidate = null;

function hand() {
  return [player.pos[0], player.pos[1] + cfg.handHeight, player.pos[2]];
}

function refreshCandidate() {
  candidate = findAnchor(world, hand(), cam.aim, player.vel, cfg);
}

function present(dt) {
  cam.update(player, dt);
  model.update(player, dt);
  rope.update(player, cfg, model.hand);
  hud.update(player, candidate, camera, !!player.rope);
}

// —— 调试接口：manual 模式下不跑实时循环，只由 advance 推进 ——
window.__game = {
  player,
  world,
  cfg,
  stats,
  spawn,
  model,   // 角色模型：测试要能把它挪开，验证 debug().model 不是常量
  setAim(yaw, pitch) {
    cam.setAim(yaw, pitch);
  },
  teleport(x, y, z) {
    respawn(player, [x, y, z]);
    player.lastSafe = [x, y, z];
    player.events.length = 0;
  },
  advance(seconds, inp = {}) {
    if (inp.yaw !== undefined) cam.setAim(inp.yaw, inp.pitch || 0);
    refreshCandidate();
    const n = Math.round(seconds / cfg.dt);
    for (let i = 0; i < n; i++) {
      stepPlayer(player, {
        dir: inp.dir || [0, 0, 0],
        jump: !!inp.jump && i === 0,
        swing: !!inp.swing,
        reel: !!inp.reel,
        anchor: candidate
      }, world, cfg, cfg.dt);
    }
    player.events.length = 0;
    present(seconds);
    renderer.render(scene, camera);
    return this.snapshot();
  },
  debug() {
    const r = player.rope;
    const g = model.group;
    // 角色模型：挂在场景里、可见、并且跟着 player.pos 走。
    // 这三项缺一不可，只有 "模型在场景中" 这一条的话这个值是常量、断言不可能失败。
    const onPlayer =
      Math.abs(g.position.x - player.pos[0]) < 1e-6 &&
      Math.abs(g.position.y - player.pos[1]) < 1e-6 &&
      Math.abs(g.position.z - player.pos[2]) < 1e-6;
    return {
      model: g.parent !== null && g.visible && onPlayer,
      shadow: model.shadow.visible,
      rope: rope.group.visible && rope.group.children[0].visible,
      ropeDist: r ? Math.hypot(r.anchor[0] - player.pos[0], r.anchor[1] - player.pos[1] - cfg.handHeight, r.anchor[2] - player.pos[2]) : 0,
      hand: model.hand.slice(),
      ropeStart: rope.start.slice()
    };
  },
  snapshot() {
    return {
      pos: player.pos.slice(),
      vel: player.vel.slice(),
      grounded: player.grounded,
      rope: !!player.rope,
      ropeKind: player.rope ? player.rope.kind : null,
      candidate: candidate ? candidate.kind : null
    };
  }
};

// —— 指针锁定 ——
// file:// 下浏览器可能拒绝指针锁定：requestPointerLock() 返回的 promise reject、
// 同步抛错，或者触发 pointerlockerror 事件。三条失败路径统一走 onLockFail，
// 把遮罩藏起来——遮罩一直盖在 canvas 上时 canvas 收不到 mousedown，
// 左键出丝 / 右键收丝都用不了。视角改用方向键兜底（设计 §10）。
const overlay = document.getElementById('overlay');
const canvas = renderer.domElement;

function hideOverlay() {
  overlay.style.display = 'none';
}

function showOverlay() {
  overlay.style.display = 'flex';
}

/** 请求指针锁定。三种失败路径（promise reject / 同步抛错 / pointerlockerror）都交给 onLockFail。 */
function requestLock() {
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(onLockFail);
  } catch (err) {
    onLockFail();
  }
}

/** 锁定失败：藏起遮罩，让 canvas 能收到鼠标事件。 */
function onLockFail() {
  hideOverlay();
}

overlay.addEventListener('click', () => {
  requestLock();
});
// pointerlockerror 可能派发在 canvas 上也可能派发在 document 上，
// 用捕获阶段挂在 document 上，两种情况都收得到（onLockFail 幂等，重复触发无害）。
document.addEventListener('pointerlockerror', onLockFail, true);
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) hideOverlay();
  else showOverlay();
});
// 没锁上的时候再点一次画面就重试锁定：Esc 之后 Chrome 会短暂拒绝重新锁定，
// 隔一会儿再点一次就能锁上。
canvas.addEventListener('mousedown', () => {
  if (document.pointerLockElement !== canvas) requestLock();
});

// —— 实时循环 ——
let last = performance.now();
let acc = 0;
// 跳跃按下状态锁存：input.read() 读后即清，若这一帧结束时累加器还不足一整步
// （高刷新率 >120 Hz 时经常发生），循环一次都不跑，这次按键就被彻底丢掉。
// 所以把“按下了”记在这里，等真的有子步跑起来时再消费。
let pendingJump = false;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  if (!manual) {
    const inp = input.read(dt, cfg);
    if (inp.respawn) {
      respawn(player, spawn);
      player.lastSafe = spawn.slice();
    }
    if (inp.jump) pendingJump = true;
    cam.look(inp.dyaw, inp.dpitch);
    refreshCandidate();
    const dir = cam.moveDir(inp.moveX, inp.moveZ);
    acc += dt;
    let n = 0;
    while (acc >= cfg.dt && n < cfg.maxSubsteps) {
      stepPlayer(player, { dir, jump: pendingJump && n === 0, swing: inp.swing, reel: inp.reel, anchor: candidate }, world, cfg, cfg.dt);
      if (n === 0) pendingJump = false;
      acc -= cfg.dt;
      n++;
    }
    if (n === cfg.maxSubsteps) acc = 0;
    player.events.length = 0;
    present(dt);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

refreshCandidate();
present(1);
renderer.render(scene, camera);
window.__ready = true;
requestAnimationFrame(frame);
