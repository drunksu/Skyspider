import * as THREE from 'three';
import { buildCityGeometry, buildWaterGeometry } from './city-geometry.js';

export const SKY = 0xa9c1dc;

/** 渲染器、相机、灯光、雾、地面、城市与水面。查看器与游戏共用，画面一致。 */
export function createScene(city, opts = {}) {
  const { fov = 60, near = 2, preserveDrawingBuffer = false } = opts;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 2500, 14000);

  const camera = new THREE.PerspectiveCamera(fov, window.innerWidth / window.innerHeight, near, 40000);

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

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return { renderer, scene, camera, stats: { ...cg.stats, waterTriangles: wg.indices.length / 3 } };
}
