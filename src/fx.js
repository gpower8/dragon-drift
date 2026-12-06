import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

// A pooled particle system drawn with a single InstancedMesh.
class ParticlePool {
  constructor(scene, max, geometry, material) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    // per-instance color
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.p = [];
    for (let i = 0; i < max; i++) this.p.push({ alive: false });
    this.cursor = 0;
    this.live = 0;
  }

  spawn(x, y, z, vx, vy, vz, life, size, color, opts) {
    // find a dead slot (ring buffer; overwrite oldest if full)
    let p = null;
    for (let k = 0; k < this.max; k++) {
      const i = (this.cursor + k) % this.max;
      if (!this.p[i].alive) { p = this.p[i]; this.cursor = (i + 1) % this.max; break; }
    }
    if (!p) { p = this.p[this.cursor]; this.cursor = (this.cursor + 1) % this.max; }
    p.alive = true;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.max = life; p.size = size;
    p.gravity = opts?.gravity ?? 0;
    p.drag = opts?.drag ?? 1;
    p.grow = opts?.grow ?? -1; // -1 shrink to 0, >0 grow factor
    p.spin = opts?.spin ?? 0;
    p.rx = Math.random() * 6; p.ry = Math.random() * 6;
    p.color = color;
    p.color2 = opts?.color2 ?? null;
    p.ground = opts?.ground ?? true;
  }

  update(dt) {
    let count = 0;
    const mesh = this.mesh;
    const ic = mesh.instanceColor.array;
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; continue; }
      p.vy -= p.gravity * dt;
      const d = Math.pow(p.drag, dt);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.ground && p.y < 0.1) { p.y = 0.1; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
      p.rx += p.spin * dt; p.ry += p.spin * 0.7 * dt;
      const t = p.life / p.max;
      const s = p.grow < 0 ? p.size * t : p.size * (1 + (1 - t) * p.grow);
      _p.set(p.x, p.y, p.z);
      _e.set(p.rx, p.ry, 0);
      _q.setFromEuler(_e);
      _s.set(s, s, s);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(count, _m);
      if (p.color2 !== null) { _c.setHex(p.color).lerp(_c2.setHex(p.color2), 1 - t); } else _c.setHex(p.color);
      ic[count * 3] = _c.r; ic[count * 3 + 1] = _c.g; ic[count * 3 + 2] = _c.b;
      count++;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    this.live = count;
  }

  clear() { for (const p of this.p) p.alive = false; this.mesh.count = 0; }
}
const _c2 = new THREE.Color();

export class FX {
  constructor(scene, lowQuality) {
    this.scene = scene;
    this.low = lowQuality;
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.solid = new ParticlePool(scene, lowQuality ? 600 : 1400, box, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    this.solid.mesh.castShadow = false;
    const ico = new THREE.IcosahedronGeometry(0.6, 0);
    this.glow = new ParticlePool(scene, lowQuality ? 700 : 1600, ico, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    // explosion flash spheres & shock rings
    this.flashes = [];
    const fgeo = new THREE.SphereGeometry(1, 16, 12);
    const rgeo = new THREE.TorusGeometry(1, 0.18, 6, 32);
    for (let i = 0; i < 10; i++) {
      const fm = new THREE.Mesh(fgeo, new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      const rm = new THREE.Mesh(rgeo, new THREE.MeshBasicMaterial({ color: 0xffdd88, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      rm.rotation.x = Math.PI / 2;
      fm.visible = rm.visible = false;
      scene.add(fm, rm);
      this.flashes.push({ fm, rm, t: 0, life: 0, size: 1 });
    }
    // pooled lights (always in scene, so shaders never recompile)
    this.lights = [];
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xff8833, 0, 40, 1.5);
      scene.add(l);
      this.lights.push({ l, t: 0 });
    }
    // lightning bolts
    this.bolts = [];
    this.boltMat = new THREE.MeshBasicMaterial({ color: 0xfff7a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.shake = 0;
  }

  explosion(x, y, z, size = 1, palette = 'fire') {
    const n = Math.round((this.low ? 22 : 40) * size);
    const fire = palette === 'fire' ? [0xffdd33, 0xff8a00, 0xff3b00] : palette === 'blue' ? [0x9af0ff, 0x2fd4ff, 0x2d6bff] : [0xff9af0, 0xc45cff, 0xffffff];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9 + 0.1;
      const sp = (8 + Math.random() * 16) * size;
      this.glow.spawn(x, y + 0.5, z, Math.cos(a) * sp * (1 - e * 0.5), sp * e, Math.sin(a) * sp * (1 - e * 0.5),
        0.4 + Math.random() * 0.5, (1 + Math.random() * 1.5) * size, fire[i % 3], { drag: 0.05, gravity: 4, ground: false });
    }
    // smoke + debris
    for (let i = 0; i < n * 0.3; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (3 + Math.random() * 7) * size;
      this.solid.spawn(x, y + 0.5, z, Math.cos(a) * sp, 4 + Math.random() * 6, Math.sin(a) * sp,
        0.5 + Math.random() * 0.5, (0.45 + Math.random() * 0.6) * size, i % 3 === 0 ? 0x6a6a6a : 0x9a9a9a, { drag: 0.3, gravity: -2, grow: 0.6, ground: false, spin: 2 });
    }
    for (let i = 0; i < n * 0.4; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (6 + Math.random() * 12) * size;
      this.solid.spawn(x, y + 0.6, z, Math.cos(a) * sp, 6 + Math.random() * 10, Math.sin(a) * sp,
        1 + Math.random(), 0.25 + Math.random() * 0.35, 0x3a2a20, { gravity: 30, drag: 0.6, spin: 10 });
    }
    this.flash(x, y + 1, z, 2.6 * size, fire[1]);
    this.light(x, y + 3, z, 6 * size, fire[1]);
  }

  flash(x, y, z, size, color = 0xffaa33) {
    // never let a flash swallow the camera
    if (this.camera) {
      const c = this.camera.position;
      const d = Math.sqrt((c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2);
      size = Math.min(size, d / 2.2);
      if (size < 0.6) return;
    }
    const f = this.flashes.find(f => f.life <= 0) || this.flashes[0];
    f.fm.position.set(x, y, z);
    f.rm.position.set(x, y - 0.6, z);
    f.fm.material.color.setHex(color);
    f.rm.material.color.setHex(color);
    f.fm.visible = f.rm.visible = true;
    f.t = 0; f.life = 0.45; f.size = size;
  }

  light(x, y, z, intensity, color) {
    const L = this.lights.reduce((a, b) => (a.t < b.t ? a : b));
    L.l.position.set(x, y, z);
    L.l.color.setHex(color);
    L.l.intensity = intensity * 25;
    L.t = 0.35;
  }

  bolt(x, z, topY = 60) {
    // jagged lightning from the sky down to (x, 0, z)
    const g = new THREE.Group();
    let px = x + (Math.random() - 0.5) * 10, py = topY, pz = z + (Math.random() - 0.5) * 10;
    const segs = 9;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const nx = i === segs ? x : x + (Math.random() - 0.5) * 8 * (1 - t);
      const nz = i === segs ? z : z + (Math.random() - 0.5) * 8 * (1 - t);
      const ny = topY * (1 - t);
      const a = new THREE.Vector3(px, py, pz), b = new THREE.Vector3(nx, ny, nz);
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, len, 0.5), this.boltMat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(m);
      px = nx; py = ny; pz = nz;
    }
    this.scene.add(g);
    this.bolts.push({ g, t: 0.35 });
    this.flash(x, 1, z, 2.5, 0xfff7a0);
    this.light(x, 6, z, 8, 0xfff7a0);
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * 6.28;
      this.glow.spawn(x, 0.5, z, Math.cos(a) * 12, 4 + Math.random() * 10, Math.sin(a) * 12, 0.4, 0.8, 0xfff7a0, { drag: 0.1, ground: false });
    }
  }

  // small bursts
  burst(x, y, z, colors, n = 14, speed = 8, size = 0.5, gravity = 18) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.solid.spawn(x, y, z, Math.cos(a) * sp, 3 + Math.random() * speed, Math.sin(a) * sp,
        0.7 + Math.random() * 0.7, size * (0.6 + Math.random() * 0.8), colors[i % colors.length], { gravity, drag: 0.5, spin: 8 });
    }
  }

  sparkle(x, y, z, color, n = 10, speed = 6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.glow.spawn(x, y, z, Math.cos(a) * speed, Math.random() * speed, Math.sin(a) * speed, 0.35 + Math.random() * 0.3, 0.5, color, { drag: 0.1, ground: false });
    }
  }

  addShake(v) { this.shake = Math.min(1.6, this.shake + v); }

  update(dt) {
    this.solid.update(dt);
    this.glow.update(dt);
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) { f.life = 0; f.fm.visible = f.rm.visible = false; continue; }
      const s = f.size * (0.4 + k * 1.2);
      f.fm.scale.setScalar(s);
      f.fm.material.opacity = 1 - k;
      f.rm.scale.setScalar(f.size * (0.5 + k * 3));
      f.rm.material.opacity = (1 - k) * 0.9;
    }
    for (const L of this.lights) {
      if (L.t > 0) { L.t -= dt; L.l.intensity *= Math.pow(0.002, dt); if (L.t <= 0) L.l.intensity = 0; }
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t -= dt;
      b.g.visible = Math.random() > 0.25;
      if (b.t <= 0) {
        this.scene.remove(b.g);
        b.g.traverse(o => o.geometry?.dispose());
        this.bolts.splice(i, 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  clear() {
    this.solid.clear(); this.glow.clear();
    for (const f of this.flashes) { f.life = 0; f.fm.visible = f.rm.visible = false; }
    for (const L of this.lights) { L.t = 0; L.l.intensity = 0; }
    for (const b of this.bolts) this.scene.remove(b.g);
    this.bolts = [];
    this.shake = 0;
  }
}
