import * as THREE from 'three';
import { createScene } from './scene.js';

const city = window.CITY;
const params = new URLSearchParams(location.search);
const num3 = (key, fallback) => {
  const v = (params.get(key) || '').split(',').map(Number);
  return v.length === 3 && v.every((n) => Number.isFinite(n)) ? v : fallback;
};

const { renderer, scene, camera, stats } = createScene(city, {
  fov: Number(params.get('fov')) || 60,
  near: 2,
  preserveDrawingBuffer: params.has('cam')
});

// —— 飞行相机 ——
const state = { yaw: 0, pitch: 0, keys: new Set(), speed: 300 };

function setPose(cam, look) {
  camera.position.set(cam[0], cam[1], cam[2]);
  camera.lookAt(look[0], look[1], look[2]);
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  state.yaw = Math.atan2(-f.x, -f.z);
  state.pitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
}

setPose(num3('cam', [-600, 400, 900]), num3('look', [800, 150, -100]));

const hud = document.getElementById('hud');
hud.textContent = '建筑 ' + stats.buildings + ' 栋 · 三角形 ' + stats.triangles
  + ' · WASD 移动 / Q E 升降 / Shift 加速 / 拖动鼠标转向';

let dragging = false;
let lastX = 0;
let lastY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
});
window.addEventListener('pointerup', () => {
  dragging = false;
});
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  state.yaw -= (e.clientX - lastX) * 0.0025;
  state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch - (e.clientY - lastY) * 0.0025));
  lastX = e.clientX;
  lastY = e.clientY;
});
window.addEventListener('keydown', (e) => state.keys.add(e.code));
window.addEventListener('keyup', (e) => state.keys.delete(e.code));

const clock = new THREE.Clock();
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  camera.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
  camera.getWorldDirection(fwd);
  right.crossVectors(fwd, camera.up).normalize();
  const k = state.keys;
  const v = state.speed * (k.has('ShiftLeft') || k.has('ShiftRight') ? 3 : 1) * dt;
  if (k.has('KeyW')) camera.position.addScaledVector(fwd, v);
  if (k.has('KeyS')) camera.position.addScaledVector(fwd, -v);
  if (k.has('KeyD')) camera.position.addScaledVector(right, v);
  if (k.has('KeyA')) camera.position.addScaledVector(right, -v);
  if (k.has('KeyE')) camera.position.y += v;
  if (k.has('KeyQ')) camera.position.y -= v;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.__stats = stats;
renderer.render(scene, camera);
window.__ready = true;
requestAnimationFrame(frame);
