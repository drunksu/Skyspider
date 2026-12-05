import * as THREE from 'three';

/** 界面：左上角速度与高度、底部操作提示、挂点标记。 */
export function createHud() {
  const hud = document.getElementById('hud');
  const help = document.getElementById('help');
  const mark = document.getElementById('anchor');
  const v = new THREE.Vector3();
  help.textContent = 'WASD 跑动 · 空格 跳 · 左键 出丝摆荡 · 右键/Shift 收丝 · R 复位 · Esc 释放鼠标';
  return {
    update(player, candidate, camera, attached) {
      const kmh = Math.round(Math.hypot(player.vel[0], player.vel[1], player.vel[2]) * 3.6);
      hud.textContent = '速度 ' + kmh + ' km/h · 高度 ' + Math.max(0, Math.round(player.pos[1])) + ' m';
      if (!candidate || attached) {
        mark.style.display = 'none';
        return;
      }
      v.set(candidate.point[0], candidate.point[1], candidate.point[2]).applyMatrix4(camera.matrixWorldInverse);
      if (v.z > -camera.near) {
        mark.style.display = 'none';
        return;
      }
      v.applyMatrix4(camera.projectionMatrix);
      mark.style.display = 'block';
      mark.style.left = (v.x * 0.5 + 0.5) * window.innerWidth + 'px';
      mark.style.top = (-v.y * 0.5 + 0.5) * window.innerHeight + 'px';
    }
  };
}
