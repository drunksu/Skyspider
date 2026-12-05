import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';

const N = 16;

/** 丝线：白色 3 px 加深色 6 px 描边，松弛时中段下垂；挂点处一个小亮球。 */
export function createRope() {
  const group = new THREE.Group();
  const mk = (color, width, order) => {
    const geo = new LineGeometry();
    geo.setPositions(new Float32Array(N * 3));
    const mat = new LineMaterial({ color, linewidth: width, worldUnits: false });
    mat.resolution.set(window.innerWidth, window.innerHeight);
    const line = new Line2(geo, mat);
    line.frustumCulled = false;
    line.renderOrder = order;
    line.visible = false;
    group.add(line);
    return line;
  };
  const outline = mk(0x1b2a33, 6, 1);
  const core = mk(0xf6f6f0, 3, 2);
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
  );
  dot.visible = false;
  group.add(dot);
  window.addEventListener('resize', () => {
    outline.material.resolution.set(window.innerWidth, window.innerHeight);
    core.material.resolution.set(window.innerWidth, window.innerHeight);
  });
  const pts = new Float32Array(N * 3);
  /** 丝线这一帧的起点（手的世界坐标），供调试接口核对。 */
  const start = [0, 0, 0];

  return {
    group,
    start,
    /**
     * hand 是手的世界坐标；不给就退回物理的手部位置 pos + handHeight。
     * 丝线系在手部（设计 §2），所以有模型时用模型给的手尖位置。
     */
    update(player, cfg, hand) {
      const r = player.rope;
      outline.visible = core.visible = dot.visible = !!r;
      if (!r) return;
      const hx = hand ? hand[0] : player.pos[0];
      const hy = hand ? hand[1] : player.pos[1] + cfg.handHeight;
      const hz = hand ? hand[2] : player.pos[2];
      start[0] = hx;
      start[1] = hy;
      start[2] = hz;
      const a = r.anchor;
      const dist = Math.hypot(a[0] - hx, a[1] - hy, a[2] - hz);
      const sag = Math.min(Math.max((r.length - dist) * 0.6, 0), 0.3 * r.length);
      for (let i = 0; i < N; i++) {
        const t = i / (N - 1);
        pts[3 * i] = hx + (a[0] - hx) * t;
        pts[3 * i + 1] = hy + (a[1] - hy) * t - sag * 4 * t * (1 - t);
        pts[3 * i + 2] = hz + (a[2] - hz) * t;
      }
      core.geometry.setPositions(pts);
      outline.geometry.setPositions(pts);
      dot.position.set(a[0], a[1], a[2]);
    }
  };
}
