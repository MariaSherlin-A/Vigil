'use client';
// Vigil's own arm: a 3D model built from plain geometry (no downloaded models or images).
// With `angleDeg` it follows the joint angle that joint_sensor reports on QNX; without it, it idles.
// `alert` turns the status rings orange (a missed step). SIMULATION: this arm drives no hardware.
import { useEffect, useRef } from 'react';
import type * as T from 'three';

type Props = { angleDeg?: number | null; alert?: boolean; accent?: number; className?: string; narrowFov?: number };

export default function Arm3D({ angleDeg = null, alert = false, accent = 0x7fe0b0, className, narrowFov = 38 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef({ angle: angleDeg, alert });
  live.current = { angle: angleDeg, alert };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stop = () => {};
    let cancelled = false;
    (async () => {
      const THREE = await import('three');
      const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js');
      if (cancelled) return;
      const W = () => el.clientWidth, H = () => el.clientHeight;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(W(), H());
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      const cam = new THREE.PerspectiveCamera(W() < 600 ? narrowFov : 32, W() / H(), 0.1, 100);
      cam.position.set(5.6, 3.3, 7.2);
      cam.lookAt(0, 1.9, 0);

      const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
      key.position.set(4, 8, 5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
      Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x9fe7c9, 1.4); rim.position.set(-5, 4, -4); scene.add(rim);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x1a1a1a, 0.35));

      const shell = new THREE.MeshPhysicalMaterial({ color: 0xe9e6df, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 });
      const metal = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.35, metalness: 0.8 });
      const rubber = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.8 });
      const glow = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.6 });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.5 }));
      floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

      type V3 = [number, number, number];
      const add = (parent: T.Object3D, geo: T.BufferGeometry, mat: T.Material, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]) => {
        const m = new THREE.Mesh(geo, mat); m.position.set(...pos); m.rotation.set(...rot);
        m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
      };
      const root = new THREE.Group(); scene.add(root);
      add(root, new THREE.CylinderGeometry(0.95, 1.05, 0.22, 64), metal, [0, 0.11, 0]);
      add(root, new THREE.CylinderGeometry(0.72, 0.8, 0.5, 64), shell, [0, 0.47, 0]);
      add(root, new THREE.TorusGeometry(0.74, 0.025, 12, 96), glow, [0, 0.73, 0], [Math.PI / 2, 0, 0]);
      const turret = new THREE.Group(); turret.position.y = 0.74; root.add(turret);
      add(turret, new THREE.CylinderGeometry(0.5, 0.56, 0.42, 48), shell, [0, 0.21, 0]);
      const joint = (parent: T.Object3D, r: number, w: number, y = 0) => {
        const g = new THREE.Group(); g.position.y = y; parent.add(g);
        add(g, new THREE.CylinderGeometry(r, r, w, 48), shell, [0, 0, 0], [Math.PI / 2, 0, 0]);
        add(g, new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.04, 48), metal, [0, 0, 0], [Math.PI / 2, 0, 0]);
        add(g, new THREE.TorusGeometry(r * 0.7, 0.018, 10, 64), glow, [0, 0, w / 2 + 0.025]);
        return g;
      };
      const link = (parent: T.Object3D, len: number, r: number) => add(parent, new THREE.CapsuleGeometry(r, len, 12, 32), shell, [0, len / 2, 0]);
      const shoulder = joint(turret, 0.36, 0.7, 0.62);
      const upper = new THREE.Group(); shoulder.add(upper); link(upper, 1.45, 0.24);
      const elbow = joint(upper, 0.29, 0.58, 1.45);
      const fore = new THREE.Group(); elbow.add(fore); link(fore, 1.15, 0.19);
      const wrist = joint(fore, 0.21, 0.44, 1.15);
      const hand = new THREE.Group(); wrist.add(hand);
      add(hand, new THREE.CylinderGeometry(0.17, 0.2, 0.26, 32), metal, [0, 0.13, 0]);
      add(hand, new THREE.BoxGeometry(0.46, 0.09, 0.2), shell, [0, 0.3, 0]);
      const f1 = add(hand, new THREE.BoxGeometry(0.07, 0.34, 0.15), rubber, [-0.16, 0.5, 0]);
      const f2 = add(hand, new THREE.BoxGeometry(0.07, 0.34, 0.15), rubber, [0.16, 0.5, 0]);

      // s in -1..1. Live: from the joint angle (35-55 degrees). Idle: a slow sine.
      const t0 = performance.now();
      let shown = 0;
      const ok = new THREE.Color(accent), bad = new THREE.Color(0xff5b1f);
      renderer.setAnimationLoop(() => {
        const { angle, alert: a } = live.current;
        const target = angle == null ? Math.sin(((performance.now() - t0) / 7000) * Math.PI * 2) : (angle - 45) / 10;
        shown += (target - shown) * 0.12;                      // ease towards the latest reading
        turret.rotation.y = -0.55 + 0.35 * shown;
        shoulder.rotation.z = -0.38 + 0.12 * shown;
        elbow.rotation.z = -1.25 - 0.15 * shown;
        wrist.rotation.z = -0.75 + 0.1 * shown;
        const g = 0.16 - 0.05 * Math.max(0, shown); f1.position.x = -g; f2.position.x = g;
        const c = a ? bad : ok; glow.color.copy(c); glow.emissive.copy(c);
        renderer.render(scene, cam);
      });
      const ro = new ResizeObserver(() => { renderer.setSize(W(), H()); cam.aspect = W() / H(); cam.updateProjectionMatrix(); });
      ro.observe(el);
      stop = () => { ro.disconnect(); renderer.setAnimationLoop(null); renderer.dispose(); pmrem.dispose(); el.removeChild(renderer.domElement); };
    })();
    return () => { cancelled = true; stop(); };
  }, [accent, narrowFov]);

  return <div ref={host} className={className} aria-label="Vigil's simulated robot arm (3D)" role="img" />;
}
