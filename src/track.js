import * as THREE from 'three';

export const HALF_W = 9;       // half road width
export const CURB_W = 1.3;
export const WALL_D = 16;      // lateral distance of the walls from the center line
const SPACING = 2;

// Seeded RNG so every track always looks the same.
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track {
  constructor(def) {
    this.def = def;
    const pts = def.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const approxLen = curve.getLength();
    const n = Math.round(approxLen / SPACING);
    const raw = curve.getSpacedPoints(n).slice(0, n); // closed: last == first
    this.n = n;
    this.pos = raw;
    this.tan = [];
    this.right = [];
    this.heading = [];
    this.dist = [];
    let d = 0;
    for (let i = 0; i < n; i++) {
      const a = raw[(i - 1 + n) % n], b = raw[(i + 1) % n];
      const t = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
      this.tan.push(t);
      this.right.push(new THREE.Vector3(-t.z, 0, t.x));
      this.heading.push(Math.atan2(t.x, t.z));
      this.dist.push(d);
      d += raw[i].distanceTo(raw[(i + 1) % n]);
    }
    this.length = d;
    // curvature: signed heading change over ~10 units
    this.curv = [];
    for (let i = 0; i < n; i++) {
      const h1 = this.heading[i], h2 = this.heading[(i + 5) % n];
      this.curv.push(angleDiff(h2, h1) / (5 * SPACING));
    }
    // bounds
    const box = new THREE.Box3().setFromPoints(raw);
    this.center = box.getCenter(new THREE.Vector3());
    this.radius = box.getSize(new THREE.Vector3()).length() / 2;
  }

  wrap(i) { return ((i % this.n) + this.n) % this.n; }

  // Find closest sample to (x,z). hint = last known index for a fast local search.
  project(x, z, hint = -1, out = {}) {
    const n = this.n;
    let best = -1, bestD = Infinity;
    if (hint >= 0) {
      for (let k = -30; k <= 30; k++) {
        const i = (hint + k + n) % n;
        const p = this.pos[i];
        const dd = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (dd < bestD) { bestD = dd; best = i; }
      }
      if (bestD > 40 * 40) hint = -1; // lost; fall back
    }
    if (hint < 0) {
      for (let i = 0; i < n; i++) {
        const p = this.pos[i];
        const dd = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (dd < bestD) { bestD = dd; best = i; }
      }
    }
    const p = this.pos[best], t = this.tan[best], r = this.right[best];
    const dx = x - p.x, dz = z - p.z;
    out.idx = best;
    out.lateral = dx * r.x + dz * r.z;
    out.along = dx * t.x + dz * t.z;
    out.s = this.dist[best] + out.along;
    return out;
  }

  // world point at index with lateral offset
  pointAt(i, lateral = 0, out = new THREE.Vector3()) {
    i = this.wrap(Math.round(i));
    const p = this.pos[i], r = this.right[i];
    return out.set(p.x + r.x * lateral, 0, p.z + r.z * lateral);
  }

  idxAtFraction(f) { return this.wrap(Math.round(f * this.n)); }

  // minimum distance from (x,z) to the track center line (coarse)
  distToCenter(x, z, step = 3) {
    let best = Infinity;
    for (let i = 0; i < this.n; i += step) {
      const p = this.pos[i];
      const dd = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (dd < best) best = dd;
    }
    return Math.sqrt(best);
  }

  // sanity check used by tests: non-adjacent parts of the track must stay apart, curves not too tight
  validate() {
    const problems = [];
    const n = this.n;
    const minSep = WALL_D * 2 + 8;
    for (let i = 0; i < n; i += 2) {
      for (let j = i + 2; j < n; j += 2) {
        const gap = Math.min(j - i, n - (j - i)) * SPACING;
        if (gap < minSep * 2.2) continue;
        const d = this.pos[i].distanceTo(this.pos[j]);
        if (d < minSep) { problems.push(`overlap ${i}/${j} d=${d.toFixed(1)}`); break; }
      }
      if (problems.length > 5) break;
    }
    let minR = Infinity;
    for (let i = 0; i < n; i++) {
      const k = Math.abs(this.curv[i]);
      if (k > 1e-6) minR = Math.min(minR, 1 / k);
    }
    if (minR < WALL_D + 4) problems.push(`tight curve radius ${minR.toFixed(1)}`);
    return { problems, minR, length: this.length };
  }
}

export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------- Mesh building ----------

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; }
  tex.anisotropy = 4;
  return tex;
}

function roadTexture(night) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = night ? '#2c2a30' : '#3d3f46';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      const v = Math.random() * 40 - 20;
      g.fillStyle = `rgba(${128 + v},${128 + v},${135 + v},0.08)`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    g.fillStyle = '#f4f4f4';
    g.fillRect(10, 0, 6, h);
    g.fillRect(w - 16, 0, 6, h);
    g.fillStyle = '#ffd400';
    g.fillRect(w / 2 - 3, 0, 6, h / 2);
  });
}

function stripeTexture(c1, c2) {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = c1; g.fillRect(0, 0, w, h);
    g.fillStyle = c2; g.fillRect(0, 0, w, h / 2);
  });
}

function wallTexture(kind) {
  return canvasTex(128, 64, (g, w, h) => {
    if (kind === 'tires') {
      g.fillStyle = '#1b1b1f'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 32) {
        g.fillStyle = (x / 32) % 2 ? '#ffffff' : '#ff3030';
        g.fillRect(x, h * 0.42, 32, h * 0.16);
        g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeRect(x + 1, 2, 30, h - 4);
      }
    } else if (kind === 'logs') {
      g.fillStyle = '#7a4a22'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#5e3818';
      for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 4);
      g.fillStyle = '#9a6232';
      for (let i = 0; i < 20; i++) g.fillRect(Math.random() * w, Math.random() * h, 12, 2);
    } else if (kind === 'rocks') {
      g.fillStyle = '#8c5a34'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 18; i++) {
        g.fillStyle = ['#a56a3c', '#6e4428', '#b97a46'][i % 3];
        g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 8 + Math.random() * 12, 0, 7); g.fill();
      }
    } else {
      g.fillStyle = '#1a1214'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 32) {
        g.fillStyle = (x / 32) % 2 ? '#ff6a00' : '#ffcc00';
        g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h * 0.3); g.lineTo(x + 32, h); g.fill();
      }
    }
  });
}

function checkerTexture() {
  return canvasTex(64, 16, (g, w, h) => {
    for (let x = 0; x < w; x += 8) for (let y = 0; y < h; y += 8) {
      g.fillStyle = ((x + y) / 8) % 2 ? '#111' : '#fff';
      g.fillRect(x, y, 8, 8);
    }
  });
}

// Build a ribbon along the track between two lateral offsets.
function ribbon(track, l0, l1, y, vScale) {
  const n = track.n;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const idx = [];
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    const p = track.pos[i], r = track.right[i];
    const d = k === n ? track.length : track.dist[i];
    positions.set([p.x + r.x * l0, y, p.z + r.z * l0, p.x + r.x * l1, y, p.z + r.z * l1], k * 6);
    uvs.set([0, d / vScale, 1, d / vScale], k * 4);
    if (k < n) {
      const a = k * 2, b = a + 1, c = a + 2, e = a + 3;
      // winding so the face points up (+y): right vector is (-tz,0,tx)
      idx.push(a, c, b, b, c, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // ensure normals point up
  const nrm = geo.attributes.normal;
  if (nrm.getY(0) < 0) {
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    geo.index.array.reverse();
  }
  return geo;
}

function wallRibbon(track, lateral, height, vScale) {
  const n = track.n;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const idx = [];
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    const p = track.pos[i], r = track.right[i];
    const d = k === n ? track.length : track.dist[i];
    const x = p.x + r.x * lateral, z = p.z + r.z * lateral;
    positions.set([x, 0, z, x, height, z], k * 6);
    uvs.set([d / vScale, 0, d / vScale, 1], k * 4);
    if (k < n) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackMeshes(track, theme) {
  const group = new THREE.Group();
  const night = !!theme.night;

  // ground
  const groundR = track.radius + 260;
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(groundR, 48),
    new THREE.MeshLambertMaterial({ color: theme.ground }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(track.center.x, -0.02, track.center.z);
  ground.receiveShadow = true;
  group.add(ground);

  if (theme.water) {
    const water = new THREE.Mesh(
      new THREE.RingGeometry(track.radius + 90, track.radius + 1400, 48),
      new THREE.MeshLambertMaterial({ color: 0x2aa8e0, emissive: 0x0a3a5a }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(track.center.x, 0.05, track.center.z);
    group.add(water);
    group.userData.water = water;
  }

  const roadTex = roadTexture(night);
  const road = new THREE.Mesh(ribbon(track, -HALF_W, HALF_W, 0.05, 18), new THREE.MeshLambertMaterial({ map: roadTex }));
  road.receiveShadow = true;
  group.add(road);

  const curbTex = stripeTexture('#ffffff', night ? '#ff6a00' : '#ff2a2a');
  const curbMat = new THREE.MeshLambertMaterial({ map: curbTex });
  for (const s of [-1, 1]) {
    const g = ribbon(track, s * HALF_W, s * (HALF_W + CURB_W), 0.06, 4);
    const m = new THREE.Mesh(g, curbMat);
    m.receiveShadow = true;
    group.add(m);
    const sh = new THREE.Mesh(ribbon(track, s * (HALF_W + CURB_W), s * (WALL_D + 1), 0.03, 10), new THREE.MeshLambertMaterial({ color: theme.shoulder }));
    sh.receiveShadow = true;
    group.add(sh);
  }

  const wTex = wallTexture(theme.wall);
  const wMat = new THREE.MeshLambertMaterial({ map: wTex, side: THREE.DoubleSide, emissive: theme.wall === 'lava' ? 0x331000 : 0x000000 });
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(wallRibbon(track, s * (WALL_D + 0.4), 1.5, 4), wMat);
    m.castShadow = false;
    group.add(m);
  }

  // start line
  const ck = checkerTexture();
  ck.wrapS = THREE.RepeatWrapping; ck.repeat.set(3, 1);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, 3), new THREE.MeshLambertMaterial({ map: ck }));
  line.rotation.x = -Math.PI / 2;
  const lineHolder = new THREE.Group();
  lineHolder.add(line);
  lineHolder.position.copy(track.pos[0]).setY(0.08);
  lineHolder.rotation.y = track.heading[0];
  group.add(lineHolder);

  return group;
}

// Distant mountains ring for atmosphere
export function buildHorizon(track, theme) {
  const group = new THREE.Group();
  const R = track.radius + 330;
  const r = rng(track.def.id.length * 977);
  const col = theme.night ? 0x3a1e24 : theme.water ? 0x6aa0c0 : theme.ground === 0xd98c4a ? 0xb0663a : 0x5d8a52;
  const mat = new THREE.MeshLambertMaterial({ color: col, flatShading: true });
  const snow = new THREE.MeshLambertMaterial({ color: theme.night ? 0xff5a1a : 0xffffff, emissive: theme.night ? 0xff3300 : 0x000000, flatShading: true });
  const cone = new THREE.ConeGeometry(1, 1, 6);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2 + r() * 0.1;
    const h = 60 + r() * 110, w = 70 + r() * 80;
    const m = new THREE.Mesh(cone, mat);
    m.scale.set(w, h, w);
    m.position.set(track.center.x + Math.cos(a) * (R + r() * 120), h / 2 - 5, track.center.z + Math.sin(a) * (R + r() * 120));
    group.add(m);
    if (h > 120 || theme.night) {
      const cap = new THREE.Mesh(cone, snow);
      cap.scale.set(w * 0.3, h * 0.3, w * 0.3);
      cap.position.copy(m.position).setY(h - 5 - h * 0.15);
      group.add(cap);
    }
  }
  return group;
}
