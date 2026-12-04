import * as THREE from 'three';
import { buildCityGeometry, buildWaterGeometry } from './city-geometry.js';

const city = window.CITY;
const params = new URLSearchParams(location.search);
const num3 = (key, fallback) => {
  const v = (params.get(key) || '').split(',').map(Number);
  return v.length === 3 && v.every((n) => Number.isFinite(n)) ? v : fallback;
};

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.has('cam') });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const SKY = 0xa9c1dc;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 2500, 14000);

const camera = new THREE.PerspectiveCamera(
  Number(params.get('fov')) || 60,
  window.innerWidth / window.innerHeight,
  2,
  40000
);

scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3f45, 1.1));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
sun.position.set(-0.5, 1, 0.35);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(80000, 80000),
  new THREE.MeshLambertMaterial({ color: 0x2b3136 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const cg = buildCityGeometry(city);
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(cg.positions, 3));
geo.setAttribute('color', new THREE.BufferAttribute(cg.colors, 3));
geo.setIndex(new THREE.BufferAttribute(cg.indices, 1));
scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

const wg = buildWaterGeometry(city);
if (wg.indices.length) {
  const wgeo = new THREE.BufferGeometry();
  wgeo.setAttribute('position', new THREE.BufferAttribute(wg.positions, 3));
  wgeo.setIndex(new THREE.BufferAttribute(wg.indices, 1));
  scene.add(new THREE.Mesh(wgeo, new THREE.MeshLambertMaterial({
    color: 0x2f5f86,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  })));
}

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
hud.textContent = '建筑 ' + cg.stats.buildings + ' 栋 · 三角形 ' + cg.stats.triangles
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
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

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

window.__stats = { ...cg.stats, waterTriangles: wg.indices.length / 3 };
renderer.render(scene, camera);
window.__ready = true;
requestAnimationFrame(frame);
