import { clamp } from './math.js';
import { buildingAt } from './collision.js';

/** 视线方向：yaw = 0 朝北（-z），增大向左转；pitch 为仰角。 */
export function aimFrom(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/** 第三人称追尾相机。 */
export function createChaseCamera(camera, world, cfg) {
  const st = { yaw: 0, pitch: 0, target: null, dist: cfg.camDistMin, fov: cfg.fovMin };
  return {
    state: st,
    get aim() {
      return aimFrom(st.yaw, st.pitch);
    },
    look(dyaw, dpitch) {
      st.yaw += dyaw;
      st.pitch = clamp(st.pitch + dpitch, cfg.pitchMin, cfg.pitchMax);
    },
    setAim(yaw, pitch) {
      st.yaw = yaw;
      st.pitch = clamp(pitch, cfg.pitchMin, cfg.pitchMax);
    },
    /** 相机水平朝向下的移动方向：moveZ 向前为正，moveX 向右为正。 */
    moveDir(moveX, moveZ) {
      if (!moveX && !moveZ) return [0, 0, 0];
      const x = -Math.sin(st.yaw) * moveZ + Math.cos(st.yaw) * moveX;
      const z = -Math.cos(st.yaw) * moveZ - Math.sin(st.yaw) * moveX;
      const l = Math.hypot(x, z);
      return [x / l, 0, z / l];
    },
    update(player, dt) {
      const want = [player.pos[0], player.pos[1] + cfg.camHeight, player.pos[2]];
      if (!st.target) st.target = want.slice();
      const k = 1 - Math.exp(-cfg.camSmooth * dt);
      for (let i = 0; i < 3; i++) st.target[i] += (want[i] - st.target[i]) * k;
      const speed = Math.hypot(player.vel[0], player.vel[1], player.vel[2]);
      const distWant = cfg.camDistMin + (cfg.camDistMax - cfg.camDistMin) * clamp(speed / 40, 0, 1);
      const a = aimFrom(st.yaw, st.pitch);
      let dist = distWant;
      for (let t = 0.5; t <= distWant + 1e-9; t += 0.5) {
        const x = st.target[0] - a[0] * t;
        const y = st.target[1] - a[1] * t;
        const z = st.target[2] - a[2] * t;
        if (y < 0.4 || buildingAt(world, x, z, y) >= 0) {
          dist = Math.max(1.0, t - 0.5);
          break;
        }
      }
      st.dist = dist;
      camera.position.set(st.target[0] - a[0] * dist, st.target[1] - a[1] * dist, st.target[2] - a[2] * dist);
      camera.rotation.set(st.pitch, st.yaw, 0, 'YXZ');
      const fovWant = cfg.fovMin + (cfg.fovMax - cfg.fovMin) * clamp(speed / 50, 0, 1);
      st.fov += (fovWant - st.fov) * (1 - Math.exp(-cfg.fovSmooth * dt));
      if (Math.abs(camera.fov - st.fov) > 0.01) {
        camera.fov = st.fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    }
  };
}
