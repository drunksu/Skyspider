import * as THREE from 'three';
import { surfaceBelow } from './collision.js';

/** 低多边形小人：长方体躯干、头、四肢，青绿色身体加橙色围巾。脚底为原点，面朝 -z。 */
export function createPlayerModel(world, cfg) {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const body = new THREE.MeshLambertMaterial({ color: 0x1f8a8f });
  const limb = new THREE.MeshLambertMaterial({ color: 0x24323b });
  const accent = new THREE.MeshLambertMaterial({ color: 0xff8a3d });
  const part = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  };
  const torso = new THREE.Group();
  torso.position.y = 0.64;
  torso.add(part(0.5, 0.62, 0.28, body, 0, 0.31, 0));
  torso.add(part(0.54, 0.1, 0.32, accent, 0, 0.6, 0));
  torso.add(part(0.3, 0.3, 0.3, limb, 0, 0.82, 0));
  const arm = (x) => {
    const g = new THREE.Group();
    g.position.set(x, 0.58, 0);
    g.add(part(0.14, 0.62, 0.14, limb, 0, -0.31, 0));
    return g;
  };
  const leg = (x) => {
    const g = new THREE.Group();
    g.position.set(x, 0.64, 0);
    g.add(part(0.18, 0.64, 0.18, limb, 0, -0.32, 0));
    return g;
  };
  const armL = arm(-0.33);
  const armR = arm(0.33);
  const legL = leg(-0.13);
  const legR = leg(0.13);
  group.add(torso, armL, armR, legL, legR);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.6, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = 1;

  let heading = 0;
  let phase = 0;
  const turn = (a) => {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  };

  return {
    group,
    shadow,
    update(player, dt) {
      const v = player.vel;
      const sp = Math.hypot(v[0], v[2]);
      if (sp > 1) heading += turn(Math.atan2(-v[0], -v[2]) - heading) * (1 - Math.exp(-12 * dt));
      group.position.set(player.pos[0], player.pos[1], player.pos[2]);
      group.rotation.y = heading;
      if (player.rope) {
        armR.rotation.x = 2.9;
        armL.rotation.x = 0.5;
        legL.rotation.x = -0.5;
        legR.rotation.x = -0.2;
        group.rotation.x = -Math.min(0.6, sp / 50);
      } else if (player.grounded) {
        phase += sp * dt * 1.6;
        const s = Math.sin(phase) * Math.min(1, sp / 6);
        legL.rotation.x = s * 0.9;
        legR.rotation.x = -s * 0.9;
        armL.rotation.x = -s * 0.7;
        armR.rotation.x = s * 0.7;
        group.rotation.x = 0;
      } else {
        armL.rotation.x = 2.4;
        armR.rotation.x = 2.4;
        legL.rotation.x = 0.3;
        legR.rotation.x = -0.2;
        group.rotation.x = 0;
      }
      const y = surfaceBelow(world, player.pos[0], player.pos[2], player.pos[1] + 0.5);
      const gap = player.pos[1] - y;
      shadow.visible = gap < 60;
      shadow.position.set(player.pos[0], y + 0.06, player.pos[2]);
      shadow.material.opacity = 0.35 * (1 - Math.max(0, Math.min(1, gap / 60)));
    }
  };
}
