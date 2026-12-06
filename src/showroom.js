import * as THREE from 'three';
import { buildCar, buildDragon, buildCrab, buildPlant, buildScenery } from './models.js';
import { FX } from './fx.js';

// The 3D scene behind all the menus: your car on a spinning turntable, with a dragon flying around.
export class Showroom {
  constructor(camera) {
    this.camera = camera;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x2a1650);
    s.fog = new THREE.Fog(0x2a1650, 40, 140);
    s.add(new THREE.HemisphereLight(0xd8c8ff, 0x3a2050, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(8, 14, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const c = key.shadow.camera; c.left = -10; c.right = 10; c.top = 10; c.bottom = -10;
    s.add(key);
    const rim = new THREE.DirectionalLight(0xff4fb5, 1.6);
    rim.position.set(-10, 6, -10);
    s.add(rim);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(160, 48), new THREE.MeshLambertMaterial({ color: 0x3a2266 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    const grid = new THREE.GridHelper(200, 50, 0x7a4aff, 0x4a2a8a);
    grid.position.y = 0.01;
    grid.material.transparent = true; grid.material.opacity = 0.5;
    s.add(grid);

    this.table = new THREE.Group();
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.4, 40), new THREE.MeshLambertMaterial({ color: 0x22223a }));
    plat.position.y = 0.2; plat.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.35, 0.12, 8, 60), new THREE.MeshBasicMaterial({ color: 0x2fd4ff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.4;
    this.ring = ring;
    this.table.add(plat, ring);
    s.add(this.table);
    this.carHolder = new THREE.Group();
    this.carHolder.position.y = 0.4;
    this.table.add(this.carHolder);

    // decorations
    const deco = [['jungleTree', -18, -20], ['palm', 20, -24], ['mesa', -40, -60], ['jungleTree', 30, -10], ['rock', -12, 6], ['cactusBig', 16, 10], ['volcanoRock', -26, -6]];
    for (const [t, x, z] of deco) { try { const g = buildScenery(t); g.position.set(x, 0, z); s.add(g); } catch { /* ignore */ } }
    for (const [t, x, z] of [['flower', -6, 3], ['mushroom', 7, 2], ['bush', -8, -3], ['flower', 9, -4]]) { const g = buildPlant(t); g.position.set(x, 0, z); s.add(g); }

    this.dragon = buildDragon();
    s.add(this.dragon.group);
    this.crab = buildCrab();
    s.add(this.crab.group);

    this.fx = new FX(s, true);
    this.t = 0;
    this.key = '';
    this.mode = 'title';
    this.camT = new THREE.Vector3(0, 1.2, 0);
  }

  setCar(vehicleId, wheelId, color) {
    const key = `${vehicleId}|${wheelId}|${color}`;
    if (key === this.key) return;
    this.key = key;
    this.carHolder.clear();
    const car = buildCar(vehicleId, wheelId, color);
    car.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.car = car;
    this.carHolder.add(car.group);
    this.fx.sparkle(0, 1.5, 0, 0xffffff, 16, 6);
  }

  celebrate() {
    for (let i = 0; i < 4; i++) setTimeout(() => this.fx.explosion((Math.random() - 0.5) * 10, 3 + Math.random() * 3, -4 - Math.random() * 4, 0.6, i % 2 ? 'blue' : 'pink'), i * 180);
    this.spinBoost = 3;
  }

  layout(mode) {
    this.mode = mode;
    const w = window.innerWidth, h = window.innerHeight;
    const cam = this.camera;
    cam.clearViewOffset();
    if (mode === 'garage') {
      if (w >= 1000 && h >= 600) cam.setViewOffset(w, h, 235, 0, w, h);
      else cam.setViewOffset(w, h, 0, Math.round(h * 0.24), w, h);
    } else if (mode === 'title') {
      cam.setViewOffset(w, h, 0, -Math.round(h * 0.02), w, h);
    }
    cam.updateProjectionMatrix();
  }

  update(dt) {
    this.t += dt;
    const t = this.t;
    this.spinBoost = Math.max(0, (this.spinBoost || 0) - dt * 2);
    this.table.rotation.y += dt * (0.5 + this.spinBoost * 3);
    if (this.car) for (const w of this.car.wheels) w.spinner.rotation.x += dt * 3;
    this.ring.material.color.setHSL((t * 0.1) % 1, 0.9, 0.6);
    // dragon circles in the sky
    const a = t * 0.35;
    this.dragon.group.position.set(Math.cos(a) * 26, 13 + Math.sin(t * 1.3) * 1.5, Math.sin(a) * 26 - 12);
    this.dragon.group.rotation.y = -a;
    this.dragon.group.rotation.z = 0.25;
    this.dragon.update(t, 1);
    // crab scuttles back and forth
    this.crab.group.position.set(Math.sin(t * 0.5) * 9, 0, -7);
    this.crab.update(t, true);
    this.fx.update(dt);
    // camera
    const cam = this.camera;
    const portrait = cam.aspect < 1;
    const garage = this.mode === 'garage';
    const dist = portrait ? 14 : garage ? 9.5 : 10.5;
    const ca = 0.6 + Math.sin(t * 0.15) * 0.25;
    cam.position.set(Math.sin(ca) * dist, garage ? 3.6 : 3.2, Math.cos(ca) * dist);
    cam.fov = portrait ? 62 : 45;
    cam.updateProjectionMatrix();
    cam.lookAt(0, 1.1, 0);
  }
}
