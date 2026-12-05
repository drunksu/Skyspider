import { createScene } from './scene.js';
import { CONFIG } from './swing/config.js';
import { buildWorld, findSpawn } from './swing/collision.js';
import { findAnchor } from './swing/anchor.js';
import { createPlayer, respawn, stepPlayer } from './swing/physics.js';
import { createInput } from './swing/input.js';
import { createChaseCamera } from './swing/camera.js';
import { createHud } from './swing/hud.js';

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
  hud.update(player, candidate, camera, !!player.rope);
}

// —— 调试接口：manual 模式下不跑实时循环，只由 advance 推进 ——
window.__game = {
  player,
  world,
  cfg,
  stats,
  spawn,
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
const overlay = document.getElementById('overlay');
overlay.addEventListener('click', () => {
  const p = renderer.domElement.requestPointerLock();
  if (p && p.catch) p.catch(() => {});
});
document.addEventListener('pointerlockchange', () => {
  overlay.style.display = document.pointerLockElement === renderer.domElement ? 'none' : 'flex';
});

// —— 实时循环 ——
let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  if (!manual) {
    const inp = input.read(dt, cfg);
    if (inp.respawn) {
      respawn(player, spawn);
      player.lastSafe = spawn.slice();
    }
    cam.look(inp.dyaw, inp.dpitch);
    refreshCandidate();
    const dir = cam.moveDir(inp.moveX, inp.moveZ);
    acc += dt;
    let n = 0;
    while (acc >= cfg.dt && n < cfg.maxSubsteps) {
      stepPlayer(player, { dir, jump: inp.jump && n === 0, swing: inp.swing, reel: inp.reel, anchor: candidate }, world, cfg, cfg.dt);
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
