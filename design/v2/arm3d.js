// Vigil v2: a 3D robot arm (three.js), rendered with studio lighting. Pure geometry and materials,
// no external models or images. In the dashboard its pose will follow the arm_ctl ticks from QNX.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function mountArm(host, opts = {}) {
  const dark = !!opts.dark;
  const W = host.clientWidth, H = host.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = dark ? 1.0 : 1.05;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const cam = new THREE.PerspectiveCamera(opts.fov || 30, W / H, 0.1, 100);
  cam.position.set(...(opts.cam || [5.2, 3.4, 6.4])); cam.lookAt(...(opts.look || [0.2, 1.5, 0]));

  const key = new THREE.DirectionalLight(0xfff4e6, dark ? 2.4 : 2.2); key.position.set(4, 8, 5); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
  scene.add(key);
  const rim = new THREE.DirectionalLight(dark ? 0x9fe7c9 : 0xffffff, dark ? 1.4 : 0.6); rim.position.set(-5, 4, -4); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xffffff, dark ? 0x1a1a1a : 0xe9dccb, dark ? 0.35 : 0.6));

  const shell = new THREE.MeshPhysicalMaterial({ color: dark ? 0xe9e6df : 0xf3f0ea, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.35, metalness: 0.8 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.8 });
  const glow = new THREE.MeshStandardMaterial({ color: opts.accent || 0x2fbf86, emissive: opts.accent || 0x2fbf86, emissiveIntensity: dark ? 1.6 : 0.9 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: dark ? 0.5 : 0.18 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  const add = (parent, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(...pos); m.rotation.set(...rot);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

  // Base and turret.
  const root = new THREE.Group(); scene.add(root);
  add(root, new THREE.CylinderGeometry(0.95, 1.05, 0.22, 64), metal, [0, 0.11, 0]);
  add(root, new THREE.CylinderGeometry(0.72, 0.8, 0.5, 64), shell, [0, 0.47, 0]);
  add(root, new THREE.TorusGeometry(0.74, 0.025, 12, 96), glow, [0, 0.73, 0], [Math.PI / 2, 0, 0]);
  const turret = new THREE.Group(); turret.position.y = 0.74; root.add(turret);
  add(turret, new THREE.CylinderGeometry(0.5, 0.56, 0.42, 48), shell, [0, 0.21, 0]);

  // Joint: a short horizontal cylinder with a dark cap on each side.
  const joint = (parent, r, w, y = 0) => {
    const g = new THREE.Group(); g.position.y = y; parent.add(g);
    add(g, new THREE.CylinderGeometry(r, r, w, 48), shell, [0, 0, 0], [Math.PI / 2, 0, 0]);
    add(g, new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.04, 48), metal, [0, 0, 0], [Math.PI / 2, 0, 0]);
    add(g, new THREE.TorusGeometry(r * 0.7, 0.018, 10, 64), glow, [0, 0, w / 2 + 0.025]);
    return g; };
  const link = (parent, len, r) => add(parent, new THREE.CapsuleGeometry(r, len, 12, 32), shell, [0, len / 2, 0]);

  const shoulder = joint(turret, 0.36, 0.7, 0.62);
  const upper = new THREE.Group(); shoulder.add(upper); link(upper, 1.45, 0.24);
  const elbow = joint(upper, 0.29, 0.58, 1.45);
  const fore = new THREE.Group(); elbow.add(fore); link(fore, 1.15, 0.19);
  const wrist = joint(fore, 0.21, 0.44, 1.15);
  const hand = new THREE.Group(); wrist.add(hand);
  add(hand, new THREE.CylinderGeometry(0.17, 0.2, 0.26, 32), metal, [0, 0.13, 0]);
  add(hand, new THREE.BoxGeometry(0.46, 0.09, 0.2), shell, [0, 0.3, 0]);
  const finger = (x) => add(hand, new THREE.BoxGeometry(0.07, 0.34, 0.15), rubber, [x, 0.5, 0]);
  const f1 = finger(-0.16), f2 = finger(0.16);

  const pose = (a) => {   // a: 0..1 phase of a slow pick-and-place
    const s = Math.sin(a * Math.PI * 2);
    turret.rotation.y = (opts.yaw ?? -0.55) + 0.35 * s;
    shoulder.rotation.z = (opts.sh ?? -0.38) + 0.12 * s;
    elbow.rotation.z = (opts.el ?? -1.25) - 0.15 * s;
    wrist.rotation.z = (opts.wr ?? -0.75) + 0.1 * s;
    const g = 0.16 - 0.05 * Math.max(0, s); f1.position.x = -g; f2.position.x = g;
  };
  pose(opts.phase ?? 0.1);
  renderer.render(scene, cam);
  if (opts.animate) { const t0 = performance.now();
    renderer.setAnimationLoop(() => { pose(((performance.now() - t0) / 7000) % 1); renderer.render(scene, cam); }); }
  return { pose, render: () => renderer.render(scene, cam) };
}
