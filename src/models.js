// Dragon Drift — all 3D models, built from three.js primitives.
// Conventions: Y up, meters, origin on the ground at the model's center, vehicles face +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
const TAU = PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// ---------------------------------------------------------------------------
// Material cache
// ---------------------------------------------------------------------------
const _matCache = new Map();

/**
 * Cached material. opts: { emissive (true = same as color | color), ei, opacity, side (true = double),
 * metal, rough (-> MeshStandardMaterial flatShading), flat, basic, additive, map }
 */
export function mat(color, opts = {}) {
  const hex = new THREE.Color(color).getHexString();
  const em = opts.emissive === undefined ? '' : opts.emissive === true ? 'self' : new THREE.Color(opts.emissive).getHexString();
  const key = [hex, em, opts.ei, opts.opacity, opts.side, opts.metal, opts.rough, opts.flat, opts.basic, opts.additive, opts.map ? opts.map.uuid : ''].join('|');
  let m = _matCache.get(key);
  if (m) return m;
  if (opts.basic) m = new THREE.MeshBasicMaterial({ color });
  else if (opts.metal !== undefined) m = new THREE.MeshStandardMaterial({ color, metalness: opts.metal, roughness: opts.rough ?? 0.35, flatShading: true });
  else m = new THREE.MeshLambertMaterial({ color });
  if (opts.emissive !== undefined && m.emissive) {
    m.emissive.set(opts.emissive === true ? color : opts.emissive);
    m.emissiveIntensity = opts.ei ?? 1;
  }
  if (opts.opacity !== undefined) { m.transparent = true; m.opacity = opts.opacity; m.depthWrite = false; }
  if (opts.side) m.side = THREE.DoubleSide;
  if (opts.flat) m.flatShading = true;
  if (opts.additive) { m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; }
  if (opts.map) m.map = opts.map;
  m.userData.shared = true;
  _matCache.set(key, m);
  return m;
}

const lighten = (c, f) => new THREE.Color(c).lerp(new THREE.Color(0xffffff), f);
const darken = (c, f) => new THREE.Color(c).multiplyScalar(1 - f);

// Common palette
const COL = {
  dark: 0x2b2e38, black: 0x16171b, grey: 0x9aa0aa, white: 0xf5f5f5, glass: 0x1c2a48,
  tire: 0x1e1e24, gunmetal: 0x4a4f5a,
};
const M = {
  dark: () => mat(COL.dark),
  black: () => mat(COL.black),
  grey: () => mat(COL.grey),
  white: () => mat(COL.white),
  glass: () => mat(COL.glass, { emissive: 0x0a1428 }),
  head: () => mat(0xfff4c2, { emissive: 0xfff0a0 }),
  tail: () => mat(0xff2a2a, { emissive: 0xff1010 }),
  chrome: () => mat(0xdfe5ec, { metal: 0.6, rough: 0.35, emissive: 0x2a2a2a }),
  steel: () => mat(0xd6dbe3, { metal: 0.6, rough: 0.35, emissive: 0x222222 }),
  gold: () => mat(0xffcc33, { metal: 0.8, rough: 0.3, emissive: 0x553300 }),
  fire: () => mat(0xff7a00, { emissive: 0xff6a00 }),
  visor: () => mat(0x2b3f66, { emissive: 0x0a1a3a }),
};

// ---------------------------------------------------------------------------
// Geometry cache
// ---------------------------------------------------------------------------
const _geoCache = new Map();
function G(key, fn) {
  let g = _geoCache.get(key);
  if (!g) { g = fn(); g.userData.shared = true; _geoCache.set(key, g); }
  return g;
}
const GEO = {
  box: () => G('box', () => new THREE.BoxGeometry(1, 1, 1)),
  sph: (ws = 12, hs = 8) => G(`sph${ws}_${hs}`, () => new THREE.SphereGeometry(1, ws, hs)),
  hemi: (ws = 14, hs = 6) => G(`hemi${ws}_${hs}`, () => new THREE.SphereGeometry(1, ws, hs, 0, TAU, 0, PI / 2)),
  cyl: (rt, rb, seg = 12, open = false) => G(`cyl${rt.toFixed(3)}_${rb.toFixed(3)}_${seg}_${open}`, () => new THREE.CylinderGeometry(rt, rb, 1, seg, 1, open)),
  dode: () => G('dode', () => new THREE.DodecahedronGeometry(1, 0)),
  ico: () => G('ico', () => new THREE.IcosahedronGeometry(1, 0)),
  torus: (tube, rs = 6, ts = 16) => G(`torus${tube}_${rs}_${ts}`, () => new THREE.TorusGeometry(1, tube, rs, ts)),
};

// Side-profile extrusion: pts are [z, y] pairs, extruded `depth` along X, centered on x=0.
function profileGeo(key, pts, depth) {
  return G('prof_' + key, () => {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
    g.rotateY(-PI / 2);
    g.translate(depth / 2, 0, 0);
    return g;
  });
}
// Flat shape in the ZY plane (x = 0); pts are [z, y].
function flatShapeGeo(key, pts) {
  return G('flat_' + key, () => {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    const g = new THREE.ShapeGeometry(sh);
    g.rotateY(-PI / 2);
    return g;
  });
}
function triGeo(key, tris) {
  return G('tri_' + key, () => {
    const pos = [];
    for (const t of tris) for (const p of t) pos.push(p.x, p.y, p.z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    g.computeVertexNormals();
    return g;
  });
}

// ---------------------------------------------------------------------------
// Kit: collects transformed primitive parts and merges them per material.
// ---------------------------------------------------------------------------
const _v = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();

function mergeList(list) {
  if (list.length === 1) return list[0];
  const anyNon = list.some((g) => !g.index);
  const L = anyNon ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list;
  for (const g of L) {
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.morphAttributes = {};
  }
  const out = mergeGeometries(L, false);
  for (const g of list) g.dispose();
  if (anyNon) for (const g of L) g.dispose();
  out.userData = {};
  return out;
}

class Kit {
  constructor() { this.parts = new Map(); this.base = new THREE.Matrix4(); this.stack = []; }
  push(p = [0, 0, 0], r = [0, 0, 0], s = 1) {
    this.stack.push(this.base.clone());
    const q = r.isQuaternion ? r : new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2]));
    const sv = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    this.base = this.base.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...p), q, sv));
    return this;
  }
  pop() { this.base = this.stack.pop(); return this; }
  add(geo, material, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
    const g = geo.clone();
    g.userData = {};
    if (typeof s === 'number') s = [s, s, s];
    if (r && r.isQuaternion) _q.copy(r); else _q.setFromEuler(_e.set(r[0], r[1], r[2]));
    _m.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
    _m.premultiply(this.base);
    g.applyMatrix4(_m);
    let list = this.parts.get(material);
    if (!list) this.parts.set(material, (list = []));
    list.push(g);
    return this;
  }
  box(w, h, d, m, p, r) { return this.add(GEO.box(), m, p, r, [w, h, d]); }
  sph(rad, m, p, sc = 1, ws = 12, hs = 8) {
    const s = typeof sc === 'number' ? [sc, sc, sc] : sc;
    return this.add(GEO.sph(ws, hs), m, p, [0, 0, 0], [rad * s[0], rad * s[1], rad * s[2]]);
  }
  cyl(rt, rb, h, m, p, r, seg = 12, open = false) {
    const mx = Math.max(rt, rb);
    return this.add(GEO.cyl(rt / mx, rb / mx, seg, open), m, p, r, [mx, h, mx]);
  }
  cone(rad, h, m, p, r, seg = 8) { return this.cyl(0, rad, h, m, p, r, seg); }
  torus(rad, tube, m, p, r, rs = 6, ts = 16) { return this.add(GEO.torus(tube / rad, rs, ts), m, p, r, rad); }
  // Tapered rod from a (radius ra) to b (radius rb).
  rod(a, b, ra, m, rb = ra, seg = 8) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize());
    const mid = A.add(B).multiplyScalar(0.5);
    const mx = Math.max(ra, rb);
    return this.add(GEO.cyl(rb / mx, ra / mx, seg), m, mid.toArray(), q, [mx, len, mx]);
  }
  // Cone whose base sits at `base` and points along `dir`.
  spike(base, dir, rad, h, m, seg = 6) {
    const d = new THREE.Vector3(...dir).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
    const c = new THREE.Vector3(...base).addScaledVector(d, h / 2);
    return this.add(GEO.cyl(0, 1, seg), m, c.toArray(), q, [rad, h, rad]);
  }
  // Oriented flattened blob: sphere whose local Y is aligned with `normal`.
  blob(p, normal, sc, m) {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...normal).normalize());
    return this.add(GEO.sph(8, 6), m, p, q, sc);
  }
  build(parent, shadow = true) {
    const meshes = [];
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeList(list), material);
      mesh.castShadow = shadow && !material.transparent;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.parts.clear();
    return meshes;
  }
  // Merge into shared, cached geometries (for reuse across many instances).
  toList() {
    const out = [];
    for (const [material, list] of this.parts) {
      const geo = mergeList(list);
      geo.userData.shared = true;
      out.push({ geo, mat: material });
    }
    this.parts.clear();
    return out;
  }
}

// ---------------------------------------------------------------------------
// Canvas textures (guarded so the module also loads in node)
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
const _texCache = new Map();
function canvasTex(key, w, h, draw) {
  if (_texCache.has(key)) return _texCache.get(key);
  const c = makeCanvas(w, h);
  let t = null;
  if (c) {
    draw(c.getContext('2d'), w, h);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.userData.shared = true;
  }
  _texCache.set(key, t);
  return t;
}
function cloneTex(t, rx, ry) {
  if (!t) return null;
  const c = t.clone();
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.userData = {};
  c.needsUpdate = true;
  return c;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const TEX = {
  question: () => canvasTex('q', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 10;
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; roundRect(ctx, 8, 8, w - 16, h - 16, 18); ctx.fill();
    ctx.font = 'bold 100px Arial Black, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 12; ctx.strokeStyle = '#3a2060'; ctx.strokeText('?', w / 2, h / 2 + 6);
    ctx.fillStyle = '#ffffff'; ctx.fillText('?', w / 2, h / 2 + 6);
  }),
  star: () => canvasTex('star', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffc61a'; ctx.fillRect(0, 0, w, h);
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.43, 0, TAU); ctx.lineWidth = 7; ctx.strokeStyle = '#e59400'; ctx.stroke();
    const star = (r1, r2) => {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? r2 : r1, a = -PI / 2 + (i * PI) / 5;
        ctx.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
      }
      ctx.closePath();
    };
    star(40, 17); ctx.fillStyle = '#e08a00'; ctx.fill();
    ctx.save(); ctx.translate(-3, -3); star(38, 16); ctx.fillStyle = '#fff3a0'; ctx.fill(); ctx.restore();
  }),
  tnt: () => canvasTex('tnt', 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#d81e1e'; ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < 2; i++) {
      const cx = w * (0.25 + i * 0.5);
      ctx.fillStyle = '#111'; roundRect(ctx, cx - 95, h / 2 - 52, 190, 104, 16); ctx.fill();
      ctx.font = 'bold 76px Arial Black, Arial, sans-serif'; ctx.fillStyle = '#ffd400'; ctx.fillText('TNT', cx, h / 2 + 4);
    }
    for (let i = 0; i < 2; i++) { // hazard triangles between labels
      const cx = w * (0.5 * i), cy = h / 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - 34); ctx.lineTo(cx + 34, cy + 28); ctx.lineTo(cx - 34, cy + 28); ctx.closePath();
      ctx.fillStyle = '#ffd400'; ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = 'bold 40px Arial'; ctx.fillText('!', cx, cy + 8);
    }
  }),
  hazard: () => canvasTex('hazard', 128, 32, (ctx, w, h) => {
    ctx.fillStyle = '#ffd400'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#151515';
    for (let x = -h; x < w + h; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + 16, h); ctx.lineTo(x + 16 + h, 0); ctx.lineTo(x + h, 0); ctx.closePath(); ctx.fill();
    }
  }),
  chevronRamp: () => canvasTex('chevRamp', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#1b1b1f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffd400';
    for (let i = 0; i < 3; i++) { // chevrons pointing toward canvas bottom (= +Z on the ramp)
      const y = 30 + i * 80;
      ctx.beginPath(); ctx.moveTo(20, y); ctx.lineTo(w / 2, y + 60); ctx.lineTo(w - 20, y); ctx.lineTo(w - 20, y + 30); ctx.lineTo(w / 2, y + 90); ctx.lineTo(20, y + 30); ctx.closePath(); ctx.fill();
    }
    ctx.fillRect(0, 0, 14, h); ctx.fillRect(w - 14, 0, 14, h);
  }),
  chevronBoost: () => canvasTex('chevBoost', 128, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#0047ff'); g.addColorStop(0.5, '#00b7ff'); g.addColorStop(1, '#0047ff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c8fbff';
    for (let i = 0; i < 2; i++) { // chevrons pointing toward canvas bottom (= +Z on the pad)
      const y = 4 + i * 64;
      ctx.beginPath(); ctx.moveTo(14, y); ctx.lineTo(w / 2, y + 34); ctx.lineTo(w - 14, y); ctx.lineTo(w - 14, y + 22); ctx.lineTo(w / 2, y + 56); ctx.lineTo(14, y + 22); ctx.closePath(); ctx.fill();
    }
  }),
  banner: () => canvasTex('banner', 1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1a1030'; ctx.fillRect(0, 0, w, h);
    const sq = 16;
    for (let x = 0; x < w; x += sq) for (const y of [0, h - sq * 1]) {
      ctx.fillStyle = ((x / sq) % 2) ? '#111' : '#fff'; ctx.fillRect(x, y, sq, sq);
    }
    ctx.font = 'bold 74px Arial Black, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 10; ctx.strokeStyle = '#7a0010'; ctx.strokeText('DRAGON DRIFT', w / 2, h / 2 + 4);
    const g = ctx.createLinearGradient(0, 30, 0, 100); g.addColorStop(0, '#fff36b'); g.addColorStop(1, '#ff7a00');
    ctx.fillStyle = g; ctx.fillText('DRAGON DRIFT', w / 2, h / 2 + 4);
  }),
  checker: () => canvasTex('checker', 64, 32, (ctx, w, h) => {
    const sq = 16;
    for (let x = 0; x < w; x += sq) for (let y = 0; y < h; y += sq) {
      ctx.fillStyle = ((x + y) / sq) % 2 ? '#111' : '#fff'; ctx.fillRect(x, y, sq, sq);
    }
  }),
};
function texMat(tex, fallback, opts = {}) {
  return tex ? mat(0xffffff, { ...opts, map: tex }) : mat(fallback, opts);
}

function enableShadows(root) {
  root.traverse((o) => { if (o.isMesh && !o.material.transparent) o.castShadow = true; });
}

// ---------------------------------------------------------------------------
// Wheels
// ---------------------------------------------------------------------------
const HOVER_TINT = {
  basic: 0x6fd6ff, slicks: 0xff4848, knobby: 0x9be35a, neon: 0x00ffff, spiked: 0xe8eef8,
  flame: 0xff7a00, gold: 0xffcc33, monster: 0x7cff4a,
};

function radialQuat(a) { return new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(Math.cos(a), 0, Math.sin(a))); }

// Wheel parts in a "cylinder frame" (axle along Y); cached per style/size.
function wheelList(style, r, w) {
  const key = `wheel_${style}_${r.toFixed(3)}_${w.toFixed(3)}`;
  if (_geoCache.has(key)) return _geoCache.get(key);
  const k = new Kit();
  const tire = mat(COL.tire);
  const cap = (rr, ww, m, seg = 12) => k.cyl(rr, rr, ww, m, [0, 0, 0], [0, 0, 0], seg);
  const knobs = (n, rad, depth, tang, m) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      k.add(GEO.box(), m, [Math.cos(a) * rad, 0, Math.sin(a) * rad], [0, -a, 0], [depth, w * 1.06, tang]);
    }
  };
  switch (style) {
    case 'slicks':
      cap(r, w, mat(0x18181c), 18);
      cap(r * 0.74, w + 0.02, mat(0xe02020));
      cap(r * 0.56, w + 0.04, mat(0xd0d4da));
      cap(r * 0.2, w + 0.08, M.dark(), 8);
      break;
    case 'knobby':
      cap(r * 0.86, w, tire, 14);
      knobs(10, r * 0.88, r * 0.3, r * 0.34, tire);
      cap(r * 0.5, w + 0.04, mat(0xc8a040));
      cap(r * 0.2, w + 0.08, M.dark(), 8);
      break;
    case 'neon':
      cap(r, w, mat(0x16161e), 18);
      cap(r * 0.76, w + 0.02, mat(0x00f0ff, { emissive: true }));
      cap(r * 0.55, w + 0.04, mat(0x24242e));
      cap(r * 0.18, w + 0.07, mat(0x00f0ff, { emissive: true }), 8);
      break;
    case 'spiked': {
      cap(r, w, tire, 16);
      cap(r * 0.58, w + 0.04, M.steel());
      cap(r * 0.2, w + 0.08, M.dark(), 8);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        k.spike([d.x * r * 0.9, 0, d.z * r * 0.9], [d.x, 0, d.z], r * 0.14, r * 0.55, M.steel(), 5);
      }
      break;
    }
    case 'flame':
      cap(r, w, mat(0x1a1210), 18);
      cap(r * 0.78, w + 0.02, mat(0xff6a00, { emissive: true }));
      cap(r * 0.58, w + 0.04, mat(0xffd000, { emissive: true }));
      cap(r * 0.34, w + 0.06, mat(0xd01818));
      break;
    case 'gold':
      cap(r, w, mat(COL.black), 18);
      cap(r * 0.72, w + 0.02, M.gold());
      cap(r * 0.5, w + 0.03, mat(0x2a2a2a));
      cap(r * 0.28, w + 0.06, M.gold(), 8);
      break;
    case 'monster':
      cap(r * 0.84, w, tire, 16);
      knobs(12, r * 0.86, r * 0.34, r * 0.32, tire);
      cap(r * 0.52, w + 0.04, M.chrome());
      cap(r * 0.22, w + 0.08, M.dark(), 8);
      break;
    default: // basic
      cap(r, w, tire, 18);
      cap(r * 0.58, w + 0.04, mat(0xa8aeb8));
      cap(r * 0.22, w + 0.08, mat(0x55585f), 8);
  }
  const list = k.toList();
  _geoCache.set(key, list);
  return list;
}

function makeWheelMeshes(style, r, w) {
  const holder = new THREE.Group();
  holder.rotation.z = PI / 2; // axle along X
  let first = true;
  for (const { geo, mat: m } of wheelList(style, r, w)) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = first; first = false;
    holder.add(mesh);
  }
  return holder;
}

// ---------------------------------------------------------------------------
// Car bodies. Each builder adds parts to Kit `k` (body-local, built for spec.R ride height)
// and returns exhaust points [[x,y,z], ...].
// ---------------------------------------------------------------------------
function addDriver(k, x, y, z, c, hands) {
  const shirt = mat(0xffffff);
  k.sph(1, shirt, [x, y + 0.38, z], [0.3, 0.4, 0.25]);
  k.sph(0.34, c.P, [x, y + 0.95, z + 0.02], 1, 12, 10);
  k.box(0.08, 0.05, 0.62, M.white(), [x, y + 1.29, z + 0.02], [0, 0, 0]);
  k.box(0.46, 0.16, 0.14, M.visor(), [x, y + 0.95, z + 0.3]);
  if (hands) {
    for (const s of [-1, 1]) {
      const h = [x + s * hands[0], hands[1], hands[2]];
      k.rod([x + s * 0.27, y + 0.62, z + 0.02], h, 0.075, shirt);
      k.sph(0.09, M.black(), h, 1, 6, 4);
    }
  }
}

function zoomerBody(k, c) {
  const P = c.P, D = M.dark(), K = M.black();
  k.box(1.5, 0.16, 3.5, D, [0, 0.32, 0]);
  k.box(1.35, 0.32, 0.95, P, [0, 0.52, 1.35]);
  k.box(1.1, 0.2, 0.6, P, [0, 0.62, 0.72], [0.35, 0, 0]);
  k.box(2.05, 0.18, 0.28, D, [0, 0.4, 2.0]);
  k.box(0.3, 0.14, 0.4, D, [0, 0.4, 1.85]);
  for (const s of [-1, 1]) {
    k.box(0.4, 0.36, 1.5, P, [s * 0.86, 0.5, -0.05]);
    k.box(0.42, 0.06, 1.52, M.white(), [s * 0.86, 0.7, -0.05]);
    k.cyl(0.09, 0.09, 0.55, M.chrome(), [s * 0.3, 0.55, -1.65], [PI / 2, 0, 0], 8);
    k.box(0.07, 0.55, 0.12, D, [s * 0.6, 0.98, -1.55]);
    k.box(0.05, 0.32, 0.5, D, [s * 0.95, 1.22, -1.6]);
  }
  // seat
  k.box(0.85, 0.14, 0.7, K, [0, 0.47, -0.35]);
  k.box(0.85, 0.7, 0.16, K, [0, 0.82, -0.74], [-0.2, 0, 0]);
  // engine + bumper + spoiler
  k.box(1.0, 0.45, 0.55, mat(0x9aa0aa), [0, 0.6, -1.25]);
  k.box(0.7, 0.12, 0.4, D, [0, 0.88, -1.25]);
  k.box(1.9, 0.16, 0.2, D, [0, 0.4, -1.85]);
  k.box(1.9, 0.07, 0.45, P, [0, 1.25, -1.6]);
  // steering
  k.rod([0, 0.6, 0.95], [0, 0.98, 0.5], 0.04, D);
  k.torus(0.2, 0.045, K, [0, 1.0, 0.46], [-0.6, 0, 0], 5, 14);
  addDriver(k, 0, 0.55, -0.32, c, [0.17, 1.02, 0.42]);
  return [[-0.3, 0.55, -1.95], [0.3, 0.55, -1.95]];
}

function drifterBody(k, c) {
  const P = c.P, D = M.dark();
  k.add(profileGeo('drifter', [[-2.05, 0.3], [1.9, 0.3], [2.1, 0.42], [2.0, 0.62], [0.9, 0.85], [-1.9, 0.92], [-2.08, 0.8]], 1.72), P);
  k.add(profileGeo('drifterCab', [[-1.45, 0.86], [0.75, 0.82], [-0.05, 1.38], [-1.05, 1.4]], 1.5), M.glass());
  k.box(1.42, 0.07, 0.95, P, [0, 1.42, -0.55]);
  for (const s of [-1, 1]) {
    for (const z of [1.35, -1.35]) {
      k.box(0.5, 0.14, 1.15, P, [s * 1.02, 0.97, z]);
      k.box(0.12, 0.3, 1.15, P, [s * 1.22, 0.85, z]);
    }
    k.box(0.22, 0.18, 1.4, D, [s * 0.92, 0.38, 0]);
    k.box(0.42, 0.1, 0.08, M.head(), [s * 0.6, 0.5, 2.05]);
    k.box(0.5, 0.12, 0.06, M.tail(), [s * 0.55, 0.78, -2.09]);
    k.box(0.22, 0.02, 1.15, M.white(), [s * 0.18, 0.755, 1.45], [0.205, 0, 0]);
    k.box(0.08, 0.45, 0.15, D, [s * 0.55, 1.12, -1.75]);
    k.box(0.06, 0.44, 0.72, P, [s * 1.1, 1.33, -1.8]);
    k.cyl(0.1, 0.1, 0.3, M.chrome(), [s * 0.45, 0.4, -2.05], [PI / 2, 0, 0], 8);
  }
  k.box(1.9, 0.06, 0.35, D, [0, 0.3, 2.0]);
  k.box(2.2, 0.07, 0.6, D, [0, 1.38, -1.8], [0.12, 0, 0]);
  return [[-0.45, 0.4, -2.25], [0.45, 0.4, -2.25]];
}

function monsterBody(k, c) {
  const P = c.P, D = M.dark(), CH = M.chrome(), GL = M.glass();
  k.box(1.4, 0.3, 3.8, D, [0, 1.0, 0]);
  for (const z of [1.55, -1.55]) {
    k.cyl(0.12, 0.12, 2.3, D, [0, 1.0, z], [0, 0, PI / 2], 8);
    for (const s of [-1, 1]) k.rod([s * 0.65, 1.0, z], [s * 0.8, 1.75, z - Math.sign(z) * 0.3], 0.09, mat(0xffd000));
  }
  k.box(1.95, 0.75, 4.5, P, [0, 1.85, 0]);
  k.box(1.5, 0.45, 0.08, D, [0, 1.85, 2.27]);
  for (let i = 0; i < 4; i++) k.box(1.4, 0.04, 0.04, CH, [0, 1.7 + i * 0.1, 2.32]);
  k.box(2.2, 0.25, 0.3, CH, [0, 1.5, 2.35]);
  k.box(2.0, 0.25, 0.3, CH, [0, 1.5, -2.35]);
  // cab
  k.box(1.85, 0.8, 1.5, P, [0, 2.62, 0.05]);
  k.box(1.6, 0.55, 0.06, GL, [0, 2.68, 0.81]);
  k.box(1.88, 0.45, 1.1, GL, [0, 2.7, 0.05]);
  k.box(0.6, 0.18, 0.8, D, [0, 2.32, 1.4]);
  // bed
  k.box(1.75, 0.05, 1.7, D, [0, 2.24, -1.35]);
  k.box(1.95, 0.3, 0.1, P, [0, 2.37, -2.2]);
  // roll bar + light bar
  k.cyl(0.07, 0.07, 1.7, CH, [0, 3.25, -0.85], [0, 0, PI / 2], 8);
  k.box(1.3, 0.18, 0.18, D, [0, 3.4, -0.82]);
  for (let i = 0; i < 4; i++) k.box(0.22, 0.12, 0.05, M.head(), [-0.48 + i * 0.32, 3.4, -0.72]);
  for (const s of [-1, 1]) {
    k.box(0.1, 0.3, 2.0, P, [s * 0.92, 2.37, -1.25]);
    k.rod([s * 0.8, 2.22, -0.85], [s * 0.8, 3.25, -0.85], 0.07, CH);
    k.cyl(0.17, 0.17, 0.08, M.head(), [s * 0.68, 1.98, 2.27], [PI / 2, 0, 0], 10);
    k.box(0.4, 0.16, 0.05, M.tail(), [s * 0.68, 1.95, -2.27]);
    k.box(0.02, 0.12, 1.8, mat(0xffd000), [s * 0.985, 1.98, 0.6]);
    k.box(0.02, 0.08, 1.4, mat(0xff6a00), [s * 0.985, 1.82, 0.4]);
    k.cyl(0.09, 0.09, 1.0, CH, [s * 0.75, 2.9, -0.65], [0, 0, 0], 8);
  }
  return [[-0.6, 1.6, -2.45], [0.6, 1.6, -2.45]];
}

function rocketBody(k, c) {
  const P = c.P, D = M.dark(), W = M.white(), X = [PI / 2, 0, 0];
  k.cyl(0.55, 0.55, 2.8, P, [0, 0.85, 0], X, 14);
  k.cyl(0, 0.55, 1.1, W, [0, 0.85, 1.95], X, 14);
  k.cyl(0, 0.16, 0.32, mat(0xe0242a), [0, 0.85, 2.38], X, 10);
  k.cyl(0.55, 0.35, 0.3, D, [0, 0.85, -1.55], X, 14);
  for (const z of [0.9, -0.8]) k.cyl(0.565, 0.565, 0.16, W, [0, 0.85, z], X, 14);
  for (const s of [-1, 1]) {
    const ex = s * 0.62;
    k.cyl(0.34, 0.34, 1.9, mat(0xd8dce3), [ex, 1.0, -1.1], X, 12);
    k.cyl(0, 0.34, 0.4, P, [ex, 1.0, 0.05], X, 12);
    k.cyl(0.35, 0.35, 0.2, P, [ex, 1.0, -0.6], X, 12);
    k.cyl(0.3, 0.42, 0.45, D, [ex, 1.0, -2.25], X, 12);
    k.cyl(0.3, 0.3, 0.05, M.fire(), [ex, 1.0, -2.45], X, 10);
    k.box(0.6, 0.06, 0.6, P, [s * 1.05, 1.05, -1.8], [0, 0, s * -0.25]);
    k.box(0.06, 0.3, 0.5, P, [s * 0.78, 0.5, 1.7]);
  }
  k.add(profileGeo('rocketFin', [[-1.95, 1.3], [-0.9, 1.3], [-1.9, 2.15]], 0.08), P);
  k.box(1.5, 0.06, 0.45, D, [0, 0.5, 1.7]);
  // cockpit: helmet + transparent bubble
  k.sph(0.26, c.light, [0, 1.42, 0.25], 1, 10, 8);
  k.box(0.3, 0.1, 0.08, M.visor(), [0, 1.43, 0.48]);
  k.add(GEO.hemi(), mat(0x9fe8ff, { opacity: 0.45 }), [0, 1.3, 0.35], [0, 0, 0], [0.45, 0.5, 0.85]);
  return [[-0.62, 1.0, -2.55], [0.62, 1.0, -2.55]];
}

function spiketankBody(k, c) {
  const P = c.P, DG = mat(COL.gunmetal), D = M.dark(), SP = M.steel();
  k.box(1.6, 0.6, 3.9, DG, [0, 0.62, 0]);
  k.add(profileGeo('tankTop', [[-1.95, 0.9], [1.95, 0.9], [1.95, 1.05], [1.0, 1.45], [-1.6, 1.55], [-1.95, 1.35]], 1.7), P);
  k.box(1.7, 0.55, 0.3, DG, [0, 0.62, 2.02], [0.35, 0, 0]);
  k.cyl(0.55, 0.62, 0.35, DG, [0, 1.72, -0.35], [0, 0, 0], 10);
  k.cyl(0.42, 0.55, 0.12, P, [0, 1.95, -0.35], [0, 0, 0], 10);
  k.cyl(0.1, 0.1, 1.1, D, [0, 1.75, 0.55], [PI / 2, 0, 0], 8);
  k.cyl(0.14, 0.14, 0.15, D, [0, 1.75, 1.1], [PI / 2, 0, 0], 8);
  for (const s of [-1, 1]) {
    k.box(0.55, 0.14, 3.9, DG, [s * 1.05, 1.0, 0]);
    k.box(0.04, 0.1, 3.9, P, [s * 1.33, 1.0, 0]);
    k.box(0.05, 0.3, 1.0, P, [s * 0.81, 0.62, 0]);
    k.box(0.3, 0.12, 0.06, M.head(), [s * 0.55, 1.0, 1.97]);
    k.cyl(0.1, 0.1, 0.3, D, [s * 0.5, 0.75, -2.0], [PI / 2, 0, 0], 8);
    for (const z of [-1.6, -1.0, -0.4, 0.2, 0.8, 1.4]) k.spike([s * 1.3, 1.0, z], [s, 0.15, 0], 0.13, 0.5, SP);
    for (const z of [-1.3, 0, 1.3]) k.spike([s * 1.05, 1.06, z], [s * 0.3, 1, 0], 0.1, 0.35, SP);
    k.spike([s * 0.5, 0.72, -1.95], [0, 0, -1], 0.12, 0.4, SP);
    k.spike([s * 0.5, 1.45, -0.9], [0, 1, -0.3], 0.12, 0.4, SP);
    k.spike([s * 0.55, 1.75, -0.35], [s, 0, 0], 0.09, 0.3, SP);
  }
  for (const x of [-0.6, -0.2, 0.2, 0.6]) k.spike([x, 0.55, 2.15], [0, -0.15, 1], 0.13, 0.5, SP);
  for (const x of [-0.4, 0, 0.4]) k.spike([x, 0.9, 2.05], [0, 0.2, 1], 0.12, 0.45, SP);
  k.spike([0, 1.5, 0.5], [0, 1, 0.3], 0.13, 0.45, SP);
  return [[-0.5, 0.75, -2.2], [0.5, 0.75, -2.2]];
}

function hoverBody(k, c) {
  const P = c.P, D = M.dark(), K = M.black(), GLOW = mat(c.tint, { emissive: true });
  k.add(profileGeo('hover', [[-1.9, 0.65], [1.5, 0.65], [2.15, 0.85], [1.2, 1.12], [-0.6, 1.18], [-1.95, 1.25]], 1.1), P);
  for (const s of [-1, 1]) {
    k.sph(1, c.light, [s * 0.88, 0.78, 0], [0.32, 0.26, 1.75], 12, 8);
    k.box(0.04, 0.06, 2.6, GLOW, [s * 1.16, 0.78, 0]);
    k.box(0.06, 0.5, 0.6, P, [s * 0.5, 1.4, -1.7], [0, 0, s * -0.3]);
    k.cyl(0.26, 0.3, 0.6, mat(COL.gunmetal), [s * 0.42, 0.95, -1.95], [PI / 2, 0, 0], 10);
    k.cyl(0.2, 0.2, 0.05, GLOW, [s * 0.42, 0.95, -2.27], [PI / 2, 0, 0], 10);
    k.sph(0.07, K, [s * 0.5, 1.42, 0.55], 1, 6, 4);
  }
  k.box(0.9, 0.05, 2.8, GLOW, [0, 0.62, 0]);
  k.box(0.55, 0.18, 1.0, K, [0, 1.27, -0.55]);
  k.box(0.55, 0.35, 0.12, K, [0, 1.45, -1.06]);
  k.box(0.7, 0.4, 0.05, M.glass(), [0, 1.36, 0.92], [-0.6, 0, 0]);
  k.rod([-0.5, 1.42, 0.55], [0.5, 1.42, 0.55], 0.04, D);
  k.rod([0, 1.12, 0.7], [0, 1.42, 0.55], 0.05, D);
  k.box(0.3, 0.1, 0.08, M.head(), [0, 0.9, 2.02]);
  addDriver(k, 0, 1.33, -0.45, c, [0.45, 1.42, 0.55]);
  return [[-0.42, 0.95, -2.4], [0.42, 0.95, -2.4]];
}

function dragonCarBody(k, c) {
  const S = c.P, BL = mat(new THREE.Color(c.color).lerp(new THREE.Color(0xffd36b), 0.7));
  const HN = mat(0x2a1d1d), EY = mat(0xffe23a, { emissive: true }), K = M.black(), TH = M.white();
  const WM = mat(darken(c.color, 0.45), { side: true });
  k.push([0, 0, 0], [0, 0, 0], [1, 1, 0.86]); // compress overall length to ~4.8
  k.sph(1, S, [0, 1.0, -0.1], [0.92, 0.58, 1.75], 12, 8);
  k.sph(1, BL, [0, 0.82, 0], [0.8, 0.42, 1.6], 10, 6);
  k.sph(1, S, [0, 1.15, 1.35], [0.62, 0.55, 0.7], 10, 6);
  for (const s of [-1, 1]) for (const z of [1.3, -1.3]) k.sph(1, S, [s * 0.8, 0.98, z / 0.86], [0.34, 0.3, 0.55], 8, 5);
  // head
  k.push([0, 1.3, 1.75]);
  k.sph(0.5, S, [0, 0.1, 0], [1, 0.85, 1.1], 10, 7);
  k.box(0.72, 0.36, 0.75, S, [0, -0.02, 0.55]);
  k.box(0.6, 0.1, 0.6, mat(0xc0103a), [0, -0.24, 0.45], [0.12, 0, 0]);
  k.box(0.66, 0.16, 0.7, BL, [0, -0.36, 0.48], [0.25, 0, 0]);
  for (const s of [-1, 1]) {
    k.sph(0.06, K, [s * 0.17, 0.12, 0.92], 1, 6, 4);
    k.sph(0.13, EY, [s * 0.3, 0.24, 0.3], 1, 7, 5);
    k.box(0.04, 0.17, 0.05, K, [s * 0.36, 0.24, 0.41], [0, s * 0.5, 0]);
    k.box(0.32, 0.08, 0.12, HN, [s * 0.28, 0.4, 0.32], [0, 0, s * 0.35]);
    k.spike([s * 0.22, 0.42, -0.2], [s * 0.25, 0.6, -0.75], 0.1, 0.6, HN);
    k.spike([s * 0.4, 0.25, -0.25], [s * 0.7, 0.3, -0.6], 0.07, 0.38, HN);
    for (const z of [0.3, 0.55, 0.8]) {
      k.cone(0.045, 0.14, TH, [s * 0.28, -0.25, z], [PI, 0, 0], 5);
      k.cone(0.04, 0.12, TH, [s * 0.26, -0.33, z - 0.12], [0, 0, 0], 5);
    }
  }
  k.pop();
  // back spikes
  for (let z = 1.0; z >= -1.6; z -= 0.43) {
    const t = (z + 0.1) / 1.75;
    const y = 1.0 + 0.58 * Math.sqrt(Math.max(0, 1 - t * t));
    k.spike([0, y - 0.05, z], [0, 1, -0.4], 0.13, 0.25 + 0.2 * (1 - Math.abs(t)), BL);
  }
  // folded wings
  const wingPts = [[0.8, 1.3], [-1.4, 2.0], [-1.6, 1.35], [-1.0, 1.25], [-1.1, 0.95], [-0.3, 1.05]];
  for (const s of [-1, 1]) {
    k.add(flatShapeGeo('dragonCarWing', wingPts), WM, [s * 0.72, 0, 0], [0, 0, -s * 0.2]);
    k.push([s * 0.72, 0, 0], [0, 0, -s * 0.2]);
    k.rod([0, 1.3, 0.8], [0, 2.0, -1.4], 0.06, S, 0.035, 6);
    k.pop();
  }
  // tail
  k.rod([0, 1.0, -1.6], [0, 1.2, -2.55], 0.36, S, 0.1, 10);
  k.spike([0, 1.18, -2.1], [0, 1, -0.4], 0.08, 0.2, BL);
  k.add(GEO.cyl(0, 1, 4), BL, [0, 1.22, -2.72], [-PI / 2, 0, 0], [0.32, 0.4, 0.06]);
  k.pop();
  return [[-0.35, 0.85, -1.75], [0.35, 0.85, -1.75]];
}

const VEH = {
  zoomer: { R: 0.45, W: 0.42, x: 1.02, zf: 1.3, zb: -1.3, build: zoomerBody },
  drifter: { R: 0.45, W: 0.44, x: 1.06, zf: 1.35, zb: -1.35, build: drifterBody },
  monster: { R: 1.0, W: 0.8, x: 1.32, zf: 1.55, zb: -1.55, build: monsterBody },
  rocket: { R: 0.45, W: 0.42, x: 1.05, zf: 1.5, zb: -1.5, build: rocketBody },
  spiketank: { R: 0.45, W: 0.46, x: 1.05, zf: 1.3, zb: -1.3, build: spiketankBody },
  hover: { R: 0.45, W: 0.42, x: 1.02, zf: 1.35, zb: -1.35, build: hoverBody, hover: true },
  dragon: { R: 0.45, W: 0.44, x: 1.05, zf: 1.3, zb: -1.3, build: dragonCarBody },
};

export function buildCar(vehicleId, wheelId, colorHex) {
  const spec = VEH[vehicleId] || VEH.zoomer;
  const style = HOVER_TINT[wheelId] !== undefined ? wheelId : 'basic';
  const color = new THREE.Color(colorHex || '#ff3b3b');
  const c = {
    color, P: mat(color), light: mat(lighten(color, 0.35)), tint: HOVER_TINT[style],
  };

  let R = spec.R, W = spec.W;
  if (style === 'monster') { R *= vehicleId === 'monster' ? 1.15 : 1.35; W *= 1.5; }
  if (style === 'slicks') W *= 1.25;
  const lift = spec.hover ? 0 : R - spec.R;
  const wx = spec.x + (W - spec.W) / 2;

  const group = new THREE.Group();
  const body = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.y = lift;
  body.add(inner);
  group.add(body);

  const k = new Kit();
  const ex = spec.build(k, c);
  k.build(inner);

  const wheels = [];
  for (const z of [spec.zf, spec.zb]) {
    for (const s of [-1, 1]) {
      const pivot = new THREE.Object3D();
      const spinner = new THREE.Object3D();
      pivot.add(spinner);
      if (spec.hover) {
        // Flat glowing hover discs live on the pivot (unaffected by spin); spinner holds a symmetric orb.
        const ds = style === 'monster' ? 1.35 : 1;
        pivot.position.set(s * wx, 0.32, z);
        const ring = new THREE.Mesh(GEO.torus(0.18, 4, 14), mat(c.tint, { emissive: true }));
        ring.scale.setScalar(0.42 * ds); ring.rotation.x = PI / 2;
        const disc = new THREE.Mesh(GEO.cyl(1, 1, 14), mat(c.tint, { emissive: true, opacity: 0.55 }));
        disc.scale.set(0.38 * ds, 0.04, 0.38 * ds);
        const orb = new THREE.Mesh(GEO.sph(8, 6), mat(0xffffff, { emissive: c.tint }));
        orb.scale.setScalar(0.13 * ds);
        pivot.add(ring, disc);
        spinner.add(orb);
      } else {
        pivot.position.set(s * wx, R, z);
        spinner.add(makeWheelMeshes(style, R, W));
      }
      group.add(pivot);
      wheels.push({ pivot, spinner, front: z > 0 });
    }
  }

  const exhausts = ex.map(([x, y, z]) => new THREE.Vector3(x, y + lift, z));
  group.userData.vehicleId = vehicleId;
  return { group, body, wheels, exhausts, hover: !!spec.hover };
}

// ---------------------------------------------------------------------------
// Membrane wings (shared by the big dragon and the Dragon Wings power-up)
// ---------------------------------------------------------------------------
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const WP = {
  S: V3(0, 0, 0.5), E: V3(3.4, 0.6, 1.1), T: V3(7.6, 0.3, 0.0),
  F1: V3(7.0, -0.1, -2.2), F2: V3(5.0, -0.2, -3.4), F3: V3(2.9, -0.2, -3.3), B: V3(0.2, -0.1, -2.4),
};
function wingMembraneGeo() {
  const { S, E, T, F1, F2, F3, B } = WP;
  const scal = (a, b, toward, f) => a.clone().add(b).multiplyScalar(0.5).lerp(toward, f);
  const M12 = scal(F1, F2, E, 0.22), M23 = scal(F2, F3, E, 0.22), M3B = scal(F3, B, S, 0.2);
  return triGeo('wing', [[E, T, F1], [E, F1, M12], [E, M12, F2], [E, F2, M23], [E, M23, F3], [S, E, F3], [S, F3, M3B], [S, M3B, B]]);
}
function addWing(k, sc, memMat, boneMat, clawMat) {
  const p = (v) => v.clone().multiplyScalar(sc).toArray();
  const { S, E, T, F1, F2, F3 } = WP;
  k.add(wingMembraneGeo(), memMat, [0, 0, 0], [0, 0, 0], sc);
  k.rod(p(S), p(E), 0.24 * sc, boneMat, 0.17 * sc);
  k.rod(p(E), p(T), 0.17 * sc, boneMat, 0.07 * sc);
  for (const F of [F1, F2, F3]) k.rod(p(E), p(F), 0.09 * sc, boneMat, 0.03 * sc, 5);
  k.sph(0.2 * sc, boneMat, p(E), 1, 8, 6);
  k.spike(p(E), [0.1, 0.5, 1], 0.09 * sc, 0.55 * sc, clawMat);
  k.spike(p(T), [0.6, 0.2, 0.4], 0.06 * sc, 0.4 * sc, clawMat);
}
function makeWingPair(parent, sc, gap, memMat, boneMat, clawMat, y = 0, z = 0) {
  const pivots = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * gap, y, z);
    pivot.scale.x = s; // mirror for the left wing
    const k = new Kit();
    addWing(k, sc, memMat, boneMat, clawMat);
    k.build(pivot);
    parent.add(pivot);
    pivots.push({ pivot, s });
  }
  return pivots;
}

// ---------------------------------------------------------------------------
// Big flying dragon
// ---------------------------------------------------------------------------
export function buildDragon() {
  const group = new THREE.Group();
  const root = new THREE.Group();
  group.add(root);
  const S = mat(0xc8102e), S2 = mat(0x9a0c22), BL = mat(0xffc24a), HN = mat(0x2b1a17);
  const EY = mat(0xffe600, { emissive: true }), K = M.black(), TH = M.white(), CL = mat(0xf2e6c8);
  const WM = mat(0x8c1020, { side: true }), WB = mat(0x6a0a18);

  const k = new Kit();
  k.sph(1, S, [0, 0, 0], [1.3, 1.1, 2.6], 16, 12);
  k.sph(1, BL, [0, -0.35, 0.1], [1.05, 0.8, 2.3], 14, 10);
  k.rod([0, 0.2, 1.9], [0, 1.55, 3.6], 0.82, S, 0.55, 12);
  k.rod([0, -0.05, 2.1], [0, 1.25, 3.75], 0.62, BL, 0.4, 10);
  for (const s of [-1, 1]) {
    for (const z of [1.3, -1.2]) {
      k.sph(1, S, [s * 0.95, -0.55, z], [0.45, 0.55, 0.6], 10, 8);
      k.rod([s * 0.95, -0.75, z], [s * 0.9, -1.25, z - 0.55], 0.22, S, 0.16);
      for (const dx of [-0.12, 0, 0.12]) k.spike([s * 0.9 + dx, -1.3, z - 0.6], [dx, -0.6, -1], 0.06, 0.25, CL, 5);
    }
  }
  // back spikes from neck to tail
  const spinePts = [[3.3, 1.75], [2.8, 1.45], [2.35, 1.2]];
  for (let z = 1.9; z >= -2.3; z -= 0.42) spinePts.push([z, 1.1 * Math.sqrt(Math.max(0, 1 - (z / 2.6) ** 2))]);
  for (const [z, y] of spinePts) {
    const h = 0.4 + 0.4 * (1 - Math.min(1, Math.abs(z) / 3.3));
    k.spike([0, y - 0.08, z], [0, 1, -0.35], 0.16, h, HN);
  }
  k.build(root);

  // head
  const head = new THREE.Group();
  head.position.set(0, 1.75, 3.85);
  root.add(head);
  const hk = new Kit();
  hk.sph(0.8, S, [0, 0.1, 0], [1, 0.85, 1.05], 14, 10);
  hk.box(1.0, 0.5, 1.15, S, [0, -0.08, 0.85]);
  hk.box(0.6, 0.22, 0.9, S2, [0, 0.22, 0.75]);
  hk.box(0.88, 0.1, 1.0, mat(0xc0103a), [0, -0.36, 0.8]);
  for (const s of [-1, 1]) {
    hk.sph(0.08, K, [s * 0.24, 0.12, 1.42], 1, 6, 4);
    hk.sph(0.2, EY, [s * 0.46, 0.32, 0.42], 1, 10, 8);
    hk.box(0.06, 0.26, 0.06, K, [s * 0.56, 0.32, 0.56], [0, s * 0.5, 0]);
    hk.box(0.48, 0.12, 0.2, HN, [s * 0.42, 0.56, 0.45], [0, 0, s * 0.35]);
    hk.spike([s * 0.4, 0.55, -0.3], [s * 0.3, 0.55, -0.8], 0.16, 1.15, HN);
    hk.spike([s * 0.62, 0.3, -0.35], [s * 0.7, 0.25, -0.65], 0.1, 0.6, HN);
    hk.spike([s * 0.7, -0.1, -0.1], [s, -0.1, -0.5], 0.09, 0.5, HN);
    for (let i = 0; i < 5; i++) {
      const z = 0.45 + i * 0.22;
      hk.cone(0.06, i === 4 ? 0.32 : 0.2, TH, [s * 0.42, i === 4 ? -0.48 : -0.42, z], [PI, 0, 0], 5);
    }
  }
  hk.build(head);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.32, 0.2);
  jaw.rotation.x = 0.25;
  head.add(jaw);
  const jk = new Kit();
  jk.box(0.92, 0.25, 1.25, BL, [0, -0.12, 0.62]);
  jk.box(0.8, 0.06, 1.1, mat(0xc0103a), [0, 0.02, 0.6]);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) jk.cone(0.06, i === 3 ? 0.28 : 0.18, TH, [s * 0.38, 0.1, 0.35 + i * 0.25], [0, 0, 0], 5);
  jk.spike([0, -0.2, 1.1], [0, -1, 0.2], 0.1, 0.3, HN);
  jk.build(jaw);
  const mouth = new THREE.Object3D();
  mouth.position.set(0, -0.25, 1.55);
  head.add(mouth);

  // tail (chained segments so it can sway)
  const tailSegs = [];
  const radii = [0.75, 0.62, 0.5, 0.4, 0.3, 0.2, 0.12];
  let parent = root, pos = [0, 0.1, -2.3];
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Group();
    seg.position.set(...pos);
    parent.add(seg);
    const tk = new Kit();
    const L = 1.1;
    tk.rod([0, 0, 0], [0, -0.05, -L], radii[i], S, radii[i + 1], 10);
    tk.spike([0, radii[i] * 0.8, -L * 0.5], [0, 1, -0.4], 0.12 * (1 - i * 0.12), 0.45 * (1 - i * 0.12), HN);
    if (i === 5) tk.add(GEO.cyl(0, 1, 4), S2, [0, -0.05, -L - 0.35], [-PI / 2, 0, 0], [0.55, 0.7, 0.08]);
    tk.build(seg);
    tailSegs.push(seg);
    parent = seg;
    pos = [0, -0.05, -L];
  }

  // wings
  const wings = makeWingPair(root, 1, 1.0, WM, WB, CL, 0.75, 0.6);

  function update(time, flapSpeed = 1) {
    const ph = time * flapSpeed * 6;
    const a = Math.sin(ph) * 0.65 + 0.15;
    for (const w of wings) w.pivot.rotation.z = w.s * a;
    root.position.y = -Math.sin(ph) * 0.22;
    head.rotation.x = Math.sin(time * 1.7) * 0.08;
    head.rotation.y = Math.sin(time * 0.9) * 0.12;
    jaw.rotation.x = 0.2 + Math.max(0, Math.sin(time * 1.3)) * 0.3;
    tailSegs.forEach((s, i) => {
      s.rotation.y = Math.sin(time * 2.2 - i * 0.7) * 0.2;
      s.rotation.x = Math.sin(time * 1.6 - i * 0.5) * 0.06;
    });
  }
  update(0);
  return { group, update, mouth };
}

export function buildWings() {
  const group = new THREE.Group();
  const WM = mat(0x8c1020, { side: true }), WB = mat(0x6a0a18), CL = mat(0xf2e6c8);
  const wings = makeWingPair(group, 0.42, 0.35, WM, WB, CL, 0, 0);
  function update(time) {
    const a = Math.sin(time * 7) * 0.5 + 0.2;
    for (const w of wings) w.pivot.rotation.z = w.s * a;
  }
  update(0);
  return { group, update };
}

// ---------------------------------------------------------------------------
// Crab monster
// ---------------------------------------------------------------------------
export function buildCrab() {
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(0.86);
  group.add(body);
  const SH = mat(0xff5a1f), UB = mat(0xffb070), DK = mat(0xb8360c), K = M.black(), W = M.white();
  const k = new Kit();
  k.sph(1, SH, [0, 0.85, 0], [1.3, 0.5, 1.0], 14, 10);
  k.sph(1, UB, [0, 0.72, 0.05], [1.15, 0.32, 0.9], 12, 6);
  k.cyl(1.32, 1.32, 0.08, DK, [0, 0.85, 0], [0, 0, 0], 16);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3, r = i % 2 ? 0.75 : 0.45;
    const x = Math.cos(a) * r * 1.2, z = Math.sin(a) * r * 0.9 - 0.1;
    const t = Math.sqrt(Math.max(0, 1 - (x / 1.3) ** 2 - (z / 1.0) ** 2));
    k.spike([x, 0.85 + 0.5 * t - 0.03, z], [x * 0.4, 1, z * 0.4], 0.1, 0.28, DK, 5);
  }
  // mouth + teeth
  k.box(0.6, 0.12, 0.1, mat(0x4a0a0a), [0, 0.74, 0.93]);
  for (const x of [-0.2, 0, 0.2]) k.cone(0.05, 0.1, W, [x, 0.76, 0.98], [PI, 0, 0], 4);
  // eyes on stalks
  for (const s of [-1, 1]) {
    k.rod([s * 0.32, 1.2, 0.55], [s * 0.38, 1.58, 0.6], 0.07, SH);
    k.sph(0.22, W, [s * 0.38, 1.65, 0.6], 1, 12, 8);
    k.sph(0.1, K, [s * 0.38, 1.66, 0.79], 1, 8, 6);
    k.box(0.34, 0.08, 0.1, mat(0x3a1005), [s * 0.36, 1.92, 0.66], [0, 0, s * 0.4]);
    // arm to claw
    k.rod([s * 0.95, 0.82, 0.6], [s * 1.42, 0.9, 1.25], 0.16, SH, 0.13);
  }
  k.build(body);

  // legs
  const legs = [];
  [-0.45, 0, 0.45].forEach((z, i) => {
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 1.0, 0.75, z);
      const lk = new Kit();
      lk.rod([0, 0, 0], [s * 0.6, 0.42, 0], 0.11, SH, 0.09, 6);
      lk.sph(0.11, SH, [s * 0.6, 0.42, 0], 1, 6, 4);
      lk.rod([s * 0.6, 0.42, 0], [s * 0.95, -0.75, 0], 0.09, SH, 0.03, 6);
      lk.build(pivot);
      pivot.rotation.y = s * (i - 1) * 0.35;
      body.add(pivot);
      legs.push({ pivot, s, ph: (i + (s > 0 ? 1 : 0)) % 2 ? PI : 0, baseY: pivot.rotation.y });
    }
  });

  // claws
  const claws = [];
  for (const s of [-1, 1]) {
    const cg = new THREE.Group();
    cg.position.set(s * 1.45, 0.92, 1.3);
    cg.rotation.y = -s * 0.35;
    const ck = new Kit();
    ck.sph(1, SH, [0, 0, 0.15], [0.42, 0.36, 0.5], 10, 8);
    ck.add(GEO.cyl(0, 1, 8), SH, [0, -0.12, 0.75], [PI / 2, 0, 0], [0.22, 0.75, 0.16]);
    ck.build(cg);
    const upper = new THREE.Group();
    upper.position.set(0, 0.1, 0.38);
    const uk = new Kit();
    uk.add(GEO.cyl(0, 1, 8), DK, [0, 0.08, 0.45], [PI / 2, 0, 0], [0.24, 0.85, 0.18]);
    uk.build(upper);
    cg.add(upper);
    body.add(cg);
    claws.push({ upper, s });
  }

  let snap = 0, manual = null, manualHold = 0, lastT = null;
  function applySnap(v) {
    for (const c of claws) c.upper.rotation.x = -(1 - v) * 0.8;
  }
  function setSnap(v) {
    manual = Math.max(0, Math.min(1, v));
    manualHold = 0.6;
    applySnap(manual);
  }
  function update(time, walking = false) {
    const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, time - lastT));
    lastT = time;
    const sp = walking ? 14 : 3;
    for (const L of legs) {
      const w = Math.sin(time * sp + L.ph);
      const amp = walking ? 1 : 0.15;
      L.pivot.rotation.z = L.s * Math.max(0, w) * 0.35 * amp;
      L.pivot.rotation.y = L.baseY + Math.cos(time * sp + L.ph) * 0.25 * amp;
    }
    body.position.y = walking ? Math.abs(Math.sin(time * sp)) * 0.07 : Math.sin(time * 2) * 0.02;
    body.rotation.z = walking ? Math.sin(time * sp * 0.5) * 0.05 : 0;
    if (manualHold > 0) { manualHold -= dt; snap = manual; }
    else {
      const s = Math.sin(time * 4.5);
      snap = s > 0.35 ? 1 : 0.15 + 0.15 * Math.sin(time * 2);
    }
    applySnap(snap);
  }
  update(0, false);
  return { group, update, setSnap };
}

// ---------------------------------------------------------------------------
// Plants
// ---------------------------------------------------------------------------
const GREENS = [0x3fae3a, 0x4cc24a, 0x2f9a35, 0x5bd65a];
const PETALS = [0xff4fb5, 0xff3b3b, 0xffd400, 0xc45cff, 0x2fd4ff, 0xff8a00, 0xffffff];

function bushKit(k, scale = 1, count = 5) {
  const n = count + ((Math.random() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd(0, 0.6);
    const rr = i === 0 ? 0 : 0.6 * scale;
    const size = rnd(0.62, 0.95) * scale * (i === 0 ? 1.15 : 1);
    k.add(GEO.dode(), mat(pick(GREENS)), [Math.cos(a) * rr, size * 0.85 + (i === 0 ? 0.4 * scale : 0), Math.sin(a) * rr], [rnd(0, 3), rnd(0, 3), rnd(0, 3)], size);
  }
}

function cactusKit(k, withFlower = true) {
  const g = mat(0x3c9b3c), g2 = mat(0x2f7f30);
  k.cyl(0.36, 0.4, 2.0, g, [0, 1.0, 0], [0, 0, 0], 8);
  k.add(GEO.hemi(8, 3), g, [0, 2.0, 0], [0, 0, 0], 0.36);
  for (let i = 0; i < 2; i++) k.box(0.06, 1.9, 0.82, g2, [0, 1.0, 0], [0, i * PI / 2 + PI / 4, 0]);
  const arms = [[1, rnd(0.8, 1.1), rnd(0.5, 0.8)], [-1, rnd(1.1, 1.4), rnd(0.4, 0.7)]];
  for (const [s, y, up] of arms) {
    if (Math.random() < 0.15) continue;
    const ax = s * 0.72;
    k.rod([0, y, 0], [ax, y, 0], 0.22, g, 0.22, 7);
    k.sph(0.22, g, [ax, y, 0], 1, 7, 4);
    k.rod([ax, y, 0], [ax, y + up, 0], 0.22, g, 0.21, 7);
    k.add(GEO.hemi(7, 3), g, [ax, y + up, 0], [0, 0, 0], 0.21);
  }
  if (withFlower) k.add(GEO.dode(), mat(pick([0xff4fb5, 0xff7ac8, 0xffd400])), [0, 2.38, 0], [0, 0, 0], 0.2);
}

export function buildPlant(type) {
  const group = new THREE.Group();
  const k = new Kit();
  if (type === 'flower') {
    const h = rnd(2.3, 2.7), stem = mat(0x3a9a35), leaf = mat(0x4cc24a);
    k.cyl(0.08, 0.12, h, stem, [0, h / 2, 0], [0, 0, 0], 6);
    k.sph(1, leaf, [0.32, 0.75, 0], [0.42, 0.07, 0.18], 6, 3);
    k.sph(1, leaf, [-0.3, 1.2, 0.02], [0.38, 0.07, 0.17], 6, 3);
    const petal = mat(pick(PETALS));
    const petal2 = Math.random() < 0.5 ? petal : mat(pick(PETALS));
    const center = petal === mat(0xffd400) ? mat(0xff8a00) : mat(0xffd400);
    k.push([0, h, 0.05], [-0.25, 0, 0], rnd(0.9, 1.15));
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      // petal = flattened 7-sided disc facing +Z, long axis radial
      k.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5, -0.02], [0, 0, a]);
      k.add(GEO.cyl(1, 1, 7), i % 2 ? petal2 : petal, [0, 0, 0], [PI / 2, 0, 0], [0.38, 0.06, 0.22]);
      k.pop();
    }
    k.cyl(0.32, 0.32, 0.16, center, [0, 0, 0.05], [PI / 2, 0, 0], 10);
    k.sph(0.05, M.black(), [-0.1, 0.07, 0.14], 1, 4, 3);
    k.sph(0.05, M.black(), [0.1, 0.07, 0.14], 1, 4, 3);
    k.pop();
  } else if (type === 'mushroom') {
    const s = rnd(0.9, 1.3);
    const capCol = Math.random() < 0.75 ? 0xe8262b : pick([0xff8a00, 0x9b3cff]);
    k.cyl(0.32 * s, 0.42 * s, 1.1 * s, mat(0xf6efe0), [0, 0.55 * s, 0], [0, 0, 0], 8);
    k.add(GEO.hemi(12, 5), mat(capCol), [0, 1.0 * s, 0], [0, 0, 0], [1.05 * s, 0.8 * s, 1.05 * s]);
    k.cyl(1.0 * s, 1.0 * s, 0.05, mat(0xf2e3c4), [0, 1.0 * s - 0.02, 0], [0, 0, 0], 12);
    const W = M.white();
    for (let i = 0; i < 6; i++) {
      const t = rnd(0.25, 1.15), p = (i / 6) * TAU + rnd(0, 0.6);
      const n = [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
      const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(n[0], n[1] * 1.3, n[2]).normalize());
      k.add(GEO.cyl(1, 1, 6), W, [n[0] * 1.05 * s, 1.0 * s + n[1] * 0.8 * s, n[2] * 1.05 * s], q, [0.17 * s, 0.06 * s, 0.17 * s]);
    }
  } else if (type === 'cactus') {
    cactusKit(k, true);
  } else {
    bushKit(k, rnd(0.85, 1.15), 4);
    if (Math.random() < 0.6) {
      const berry = mat(pick([0xff2d55, 0xc45cff, 0xff8a00]));
      for (let i = 0; i < 5; i++) {
        const a = rnd(0, TAU);
        k.sph(0.1, berry, [Math.cos(a) * rnd(0.6, 1.1), rnd(0.5, 1.5), Math.sin(a) * rnd(0.6, 1.1)], 1, 6, 4);
      }
    }
  }
  k.build(group);
  group.rotation.y = type === 'flower' ? 0 : rnd(0, TAU);
  return group;
}

// ---------------------------------------------------------------------------
// Chomper (venus flytrap monster)
// ---------------------------------------------------------------------------
export function buildChomper() {
  const group = new THREE.Group();
  const GR = mat(0x3aa83a), GR2 = mat(0x2a8a2e), IN = mat(0xff4f7a), RD = mat(0xc8102e), W = M.white(), K = M.black();
  const k = new Kit();
  k.rod([0, 0, 0], [0.12, 1.1, 0], 0.16, GR2, 0.14, 8);
  k.rod([0.12, 1.1, 0], [0, 1.95, -0.25], 0.14, GR2, 0.12, 8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    k.add(GEO.sph(8, 5), GR, [Math.cos(a) * 0.6, 0.15, Math.sin(a) * 0.6], [0, -a, 0.35], [0.75, 0.07, 0.28]);
  }
  k.build(group);

  const head = new THREE.Group();
  head.position.set(0, 2.15, -0.25);
  group.add(head);
  const hinge = 0.75;
  const mkJaw = (dir) => {
    const jaw = new THREE.Group();
    jaw.position.set(0, 0, -hinge * 0.5);
    const jk = new Kit();
    jk.push([0, 0, hinge * 0.5 + 0.35]);
    jk.add(GEO.hemi(12, 5), GR, [0, 0, 0], [dir > 0 ? 0 : PI, 0, 0], [0.85, 0.55, 0.85]);
    jk.cyl(0.82, 0.82, 0.05, dir > 0 ? IN : RD, [0, dir * 0.02, 0], [0, 0, 0], 14);
    for (let i = 0; i < 9; i++) {
      const a = -PI * 0.05 + (i / 8) * PI * 1.1;
      jk.cone(0.06, 0.24, W, [Math.cos(a) * 0.72, -dir * 0.1, Math.sin(a) * 0.72], [dir > 0 ? PI : 0, 0, 0], 4);
    }
    if (dir > 0) {
      for (const s of [-1, 1]) {
        jk.sph(0.16, W, [s * 0.28, 0.48, 0.12], 1, 8, 6);
        jk.sph(0.075, K, [s * 0.28, 0.52, 0.26], 1, 6, 4);
        jk.box(0.26, 0.06, 0.08, mat(0x1b4a1b), [s * 0.28, 0.67, 0.14], [0, 0, s * 0.4]);
      }
      for (let i = 0; i < 4; i++) { const a = rnd(0, TAU); jk.blob([Math.cos(a) * 0.5, 0.35, Math.sin(a) * 0.45], [Math.cos(a), 1.5, Math.sin(a)], [0.12, 0.03, 0.12], RD); }
    }
    jk.pop();
    jk.build(jaw);
    head.add(jaw);
    return jaw;
  };
  const top = mkJaw(1), bottom = mkJaw(-1);
  function setBite(v) {
    const open = 1 - Math.max(0, Math.min(1, v));
    top.rotation.x = -open * 0.75;
    bottom.rotation.x = open * 0.4;
  }
  setBite(0);
  return { group, setBite };
}

// ---------------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------------
export function buildScenery(type) {
  const group = new THREE.Group();
  const k = new Kit();
  let shadow = true;
  switch (type) {
    case 'jungleTree': {
      const h = rnd(8, 14), lean = rnd(-0.6, 0.6), trunk = mat(0x7a5232);
      k.rod([0, 0, 0], [lean * 0.5, h * 0.55, 0], 0.75, trunk, 0.55, 8);
      k.rod([lean * 0.5, h * 0.55, 0], [lean, h * 0.85, 0], 0.55, trunk, 0.38, 8);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; k.rod([0, 0.6, 0], [Math.cos(a) * 1.3, 0, Math.sin(a) * 1.3], 0.3, trunk, 0.15, 5); }
      const n = 5 + ((Math.random() * 2) | 0);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rnd(0, 0.5), rr = i === 0 ? 0 : rnd(1.6, 2.6), s = rnd(1.9, 2.8);
        k.add(pick([GEO.dode(), GEO.ico()]), mat(pick([0x2e8b3a, 0x3fae3a, 0x237a30, 0x4cc24a])), [lean + Math.cos(a) * rr, h * 0.85 + (i === 0 ? 1.2 : rnd(-0.5, 0.6)), Math.sin(a) * rr], [rnd(0, 3), rnd(0, 3), 0], [s, s * 0.8, s]);
      }
      for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), x = lean + Math.cos(a) * 2.2, z = Math.sin(a) * 2.2, y = h * 0.8; k.rod([x, y, z], [x, y - rnd(2, 3.5), z], 0.06, mat(0x3a8a2a), 0.05, 4); }
      break;
    }
    case 'bushBig':
      bushKit(k, rnd(1.5, 2.0), 5);
      break;
    case 'rock': {
      const n = 1 + ((Math.random() * 3) | 0), cols = [0x8a8f99, 0x9aa0aa, 0x7a7f88];
      for (let i = 0; i < n; i++) {
        const s = i === 0 ? rnd(1.2, 2.4) : rnd(0.5, 1.0), a = rnd(0, TAU), rr = i === 0 ? 0 : rnd(1.2, 2.2);
        k.add(pick([GEO.dode(), GEO.ico()]), mat(pick(cols)), [Math.cos(a) * rr, s * 0.6, Math.sin(a) * rr], [rnd(0, 3), rnd(0, 3), rnd(0, 3)], [s * rnd(1, 1.4), s * rnd(0.8, 1.1), s]);
      }
      break;
    }
    case 'palm': {
      const h = rnd(9, 12), bend = rnd(1.2, 2.6) * (Math.random() < 0.5 ? -1 : 1);
      const segs = 7, pts = [];
      for (let i = 0; i <= segs; i++) { const t = i / segs; pts.push([bend * t * t, h * t, 0]); }
      for (let i = 0; i < segs; i++) k.rod(pts[i], pts[i + 1], 0.45 - i * 0.025, mat(i % 2 ? 0x9c6b3a : 0x86592f), 0.43 - (i + 1) * 0.025, 8);
      const top = new THREE.Vector3(...pts[segs]);
      const leaves = [mat(0x2e9a3a), mat(0x45b843)];
      for (let layer = 0; layer < 2; layer++) {
        const n = 7, droop = layer ? 0.75 : 0.3;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + layer * 0.45;
          const d = new THREE.Vector3(Math.sin(a) * Math.cos(droop), -Math.sin(droop), Math.cos(a) * Math.cos(droop));
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(PI / 2 + droop, a, 0, 'YXZ'));
          // flat 4-sided cone frond: base at the crown, tip pointing out & down
          k.add(GEO.cyl(0, 1, 4), leaves[layer], top.clone().addScaledVector(d, 2.3).toArray(), q, [0.65, 4.6, 0.08]);
        }
      }
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; k.sph(0.28, mat(0x5a3a1e), [top.x + Math.cos(a) * 0.35, top.y - 0.4, top.z + Math.sin(a) * 0.35], 1, 6, 4); }
      break;
    }
    case 'umbrella': {
      const [c1, c2] = pick([[0xff3b3b, 0xffffff], [0x2d6bff, 0xffffff], [0xff8a00, 0xffd400], [0xff4fb5, 0xffffff]]);
      k.cyl(0.06, 0.06, 3.7, M.white(), [0, 1.85, 0], [0, 0, 0], 6);
      const n = 8;
      for (let i = 0; i < n; i++) {
        const g = G('umbSlice' + i, () => new THREE.CylinderGeometry(0, 1, 1, 1, 1, true, (i / n) * TAU, TAU / n));
        k.add(g, mat(i % 2 ? c1 : c2, { side: true }), [0, 3.35, 0], [0, 0, 0], [2.2, 0.8, 2.2]);
      }
      k.sph(0.1, mat(c1), [0, 3.8, 0], 1, 6, 4);
      k.box(1.1, 0.03, 2.0, mat(pick([0x2fd4ff, 0xff4fb5, 0xffd400])), [1.4, 0.02, 0.4], [0, 0.3, 0]);
      break;
    }
    case 'mesa': {
      const Wd = rnd(15, 25), H = rnd(10, 18), layers = 5;
      const cols = [0xc8643a, 0xd9824a, 0xb5532f, 0xe39a5c, 0xc0603a];
      let y = 0;
      for (let i = 0; i < layers; i++) {
        const lh = H / layers, r0 = (Wd / 2) * (1 - i * 0.05), r1 = r0 * 0.96;
        k.cyl(r1, r0, lh, mat(cols[i]), [0, y + lh / 2, 0], [0, i * 0.4, 0], 9);
        y += lh;
      }
      k.cyl((Wd / 2) * 0.72, (Wd / 2) * 0.74, 0.4, mat(0xe8ad6e), [0, y + 0.2, 0], [0, 0, 0], 9);
      for (let i = 0; i < 4; i++) { const a = rnd(0, TAU), s = rnd(1, 2.2); k.add(GEO.dode(), mat(cols[i]), [Math.cos(a) * Wd * 0.55, s * 0.5, Math.sin(a) * Wd * 0.55], [rnd(0, 3), rnd(0, 3), 0], s); }
      group.scale.z = rnd(0.65, 1);
      break;
    }
    case 'cactusBig': {
      cactusKit(k, Math.random() < 0.5);
      group.scale.setScalar(rnd(2.1, 3.2));
      break;
    }
    case 'volcanoRock': {
      const dark = [0x2e2629, 0x3a3034, 0x262022], lava = mat(0xff6a00, { emissive: true });
      const s = rnd(1.5, 3.2);
      k.add(GEO.dode(), mat(pick(dark)), [0, s * 0.7, 0], [rnd(0, 3), rnd(0, 3), rnd(0, 3)], [s, s * 1.3, s * 0.9]);
      const n = 2 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const a = rnd(0, TAU), rr = s * rnd(0.7, 1.1);
        k.spike([Math.cos(a) * rr, 0, Math.sin(a) * rr], [Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3], s * rnd(0.35, 0.55), s * rnd(1.2, 2.0), mat(pick(dark)), 5);
      }
      for (let i = 0; i < 5; i++) {
        const a = rnd(0, TAU), yy = rnd(0.3, 1.5) * s;
        k.box(0.14, rnd(0.6, 1.4) * s * 0.6, 0.14, lava, [Math.cos(a) * s * 0.78, yy, Math.sin(a) * s * 0.72], [rnd(-0.5, 0.5), a, rnd(-0.6, 0.6)]);
      }
      k.sph(0.25 * s, lava, [0, 0.05, 0], [2.6, 0.2, 2.6], 10, 4);
      break;
    }
    case 'deadTree': {
      const h = rnd(6, 9), C = mat(0x4a3b33), lean = rnd(-0.5, 0.5);
      const top = [lean, h * 0.6, 0];
      k.rod([0, 0, 0], top, 0.45, C, 0.28, 7);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + rnd(0, 1); k.rod([0, 0.4, 0], [Math.cos(a) * 1.1, 0, Math.sin(a) * 1.1], 0.22, C, 0.08, 5); }
      const nb = 3 + ((Math.random() * 2) | 0);
      for (let i = 0; i < nb; i++) {
        const a = (i / nb) * TAU + rnd(0, 0.8);
        const start = [top[0], top[1] - rnd(0, 1.2), 0];
        const end = [start[0] + Math.cos(a) * rnd(1.4, 2.4), start[1] + rnd(1.2, h * 0.4), Math.sin(a) * rnd(1.4, 2.4)];
        k.rod(start, end, 0.22, C, 0.1, 5);
        for (let j = 0; j < 2; j++) {
          const b2 = a + (j ? 0.7 : -0.7);
          k.rod(end, [end[0] + Math.cos(b2) * rnd(0.7, 1.3), end[1] + rnd(0.4, 1.1), end[2] + Math.sin(b2) * rnd(0.7, 1.3)], 0.09, C, 0.03, 4);
        }
      }
      break;
    }
    case 'lavaPool': {
      shadow = false;
      const Wd = rnd(6, 10), sz = rnd(0.65, 1);
      k.add(GEO.cyl(1, 1, 16), mat(0xff4a00, { emissive: true }), [0, 0.05, 0], [0, 0, 0], [Wd / 2, 0.1, (Wd / 2) * sz]);
      k.add(GEO.cyl(1, 1, 12), mat(0xffc400, { emissive: true }), [0.1, 0.07, -0.05], [0, 0, 0], [Wd * 0.28, 0.1, Wd * 0.28 * sz]);
      for (let i = 0; i < 4; i++) {
        const a = rnd(0, TAU), rr = rnd(0, Wd * 0.3);
        k.add(GEO.hemi(8, 3), mat(0xffd84a, { emissive: true }), [Math.cos(a) * rr, 0.08, Math.sin(a) * rr * sz], [0, 0, 0], rnd(0.15, 0.35));
      }
      const nr = 7;
      for (let i = 0; i < nr; i++) {
        const a = (i / nr) * TAU + rnd(0, 0.3), s = rnd(0.4, 0.9);
        k.add(GEO.dode(), mat(pick([0x2e2629, 0x3a3034])), [Math.cos(a) * Wd * 0.52, s * 0.3, Math.sin(a) * Wd * 0.52 * sz], [rnd(0, 3), rnd(0, 3), 0], [s * 1.3, s * 0.7, s]);
      }
      break;
    }
    default:
      bushKit(k, 1.5, 4);
  }
  k.build(group, shadow);
  group.rotation.y = rnd(0, TAU);
  return group;
}

// ---------------------------------------------------------------------------
// Track props & items
// ---------------------------------------------------------------------------
export function buildItemBox() {
  const group = new THREE.Group();
  const q = TEX.question();
  const cols = [0xff3b3b, 0xff8a00, 0xffd400, 0x3ddc4a, 0x2fd4ff, 0xc45cff];
  const mats = cols.map((c) => mat(c, { map: q || undefined, opacity: 0.82, emissive: c, ei: 0.45 }));
  const outer = new THREE.Mesh(G('itemBox', () => new THREE.BoxGeometry(1.6, 1.6, 1.6)), mats);
  outer.renderOrder = 2;
  const inner = new THREE.Mesh(GEO.box(), mat(0xffffff, { basic: true, additive: true, opacity: 0.55 }));
  inner.scale.setScalar(0.9);
  inner.renderOrder = 1;
  group.add(inner, outer);
  return group;
}

export function buildCoin() {
  const group = new THREE.Group();
  const star = TEX.star();
  const face = texMat(star, 0xffc61a, { emissive: 0xffaa00, ei: 0.45 });
  const side = mat(0xe8a000, { emissive: 0xc07000, ei: 0.5 });
  const coin = new THREE.Mesh(G('coin', () => new THREE.CylinderGeometry(0.55, 0.55, 0.12, 20)), [side, face, face]);
  coin.rotation.x = PI / 2;
  coin.castShadow = true;
  group.add(coin);
  return group;
}

export function buildBarrel() {
  const group = new THREE.Group();
  const label = texMat(TEX.tnt(), 0xd81e1e);
  const red = mat(0xd81e1e), Y = mat(0xffd400), D = M.dark();
  const body = new THREE.Mesh(G('barrel', () => new THREE.CylinderGeometry(0.55, 0.55, 1.4, 16)), [label, red, red]);
  body.position.y = 0.7;
  body.castShadow = true;
  group.add(body);
  const k = new Kit();
  for (const y of [0.18, 1.22]) k.cyl(0.575, 0.575, 0.14, Y, [0, y, 0], [0, 0, 0], 16);
  for (const y of [0.03, 1.37]) k.cyl(0.57, 0.57, 0.06, D, [0, y, 0], [0, 0, 0], 16);
  k.cyl(0.1, 0.1, 0.08, D, [0.25, 1.42, 0.1], [0, 0, 0], 8);
  k.build(group, false);
  return group;
}

export function buildSpikeStrip(width = 8) {
  const group = new THREE.Group();
  const k = new Kit();
  k.box(width, 0.12, 1.6, mat(0x3a3e47), [0, 0.06, 0]);
  const hz = cloneTex(TEX.hazard(), width / 1.6, 1);
  const hzMat = hz ? new THREE.MeshLambertMaterial({ map: hz }) : mat(0xffd400);
  k.box(width, 0.15, 0.22, hzMat, [0, 0.075, 0.82]);
  k.box(width, 0.15, 0.22, hzMat, [0, 0.075, -0.82]);
  k.build(group, false);
  const cone = G('spikeCone', () => { const g = new THREE.ConeGeometry(0.13, 0.7, 6); g.translate(0, 0.35, 0); return g; });
  const rows = [-0.45, 0, 0.45], step = 0.42;
  const perRow = Math.max(1, Math.floor((width - 0.3) / step));
  const inst = new THREE.InstancedMesh(cone, M.steel(), perRow * rows.length);
  const m4 = new THREE.Matrix4();
  let idx = 0;
  rows.forEach((z, r) => {
    for (let i = 0; i < perRow; i++) {
      const x = -((perRow - 1) * step) / 2 + i * step + (r % 2 ? step * 0.25 : -step * 0.25);
      m4.makeRotationY(rnd(0, 1)).setPosition(x, 0.12, z);
      inst.setMatrixAt(idx++, m4);
    }
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = true;
  inst.computeBoundingSphere?.();
  group.add(inst);
  return group;
}

export function buildSaw() {
  const group = new THREE.Group();
  const blade = new THREE.Object3D();
  blade.position.y = 1.2;
  group.add(blade);
  const BM = mat(0xd4d9e0, { metal: 0.7, rough: 0.3, emissive: 0x202020 });
  const k = new Kit();
  const Z = [0, 0, PI / 2];
  k.cyl(1.55, 1.55, 0.08, BM, [0, 0, 0], Z, 28);
  k.cyl(0.9, 0.9, 0.1, mat(0xe0242a), [0, 0, 0], Z, 20);
  k.cyl(0.72, 0.72, 0.11, BM, [0, 0, 0], Z, 20);
  k.cyl(0.32, 0.32, 0.22, M.dark(), [0, 0, 0], Z, 10);
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const r = new THREE.Vector3(0, Math.cos(a), Math.sin(a)), t = new THREE.Vector3(0, -Math.sin(a), Math.cos(a));
    const dir = r.clone().multiplyScalar(0.6).add(t.clone().multiplyScalar(0.8));
    k.spike(r.clone().multiplyScalar(1.45).toArray(), dir.toArray(), 0.16, 0.45, BM, 4);
  }
  k.build(blade);
  const hk = new Kit();
  hk.box(0.55, 0.3, 4.0, M.dark(), [0, 0.15, 0]);
  hk.box(0.57, 0.08, 4.02, mat(0xffd400), [0, 0.22, 0]);
  hk.build(group);
  return { group, blade };
}

export function buildSawRail(length = 20) {
  const group = new THREE.Group();
  const k = new Kit();
  k.box(length, 0.06, 0.8, mat(0x2b2e38), [0, 0.03, 0]);
  k.box(length, 0.07, 0.24, M.black(), [0, 0.035, 0]);
  const hz = cloneTex(TEX.hazard(), length / 1.2, 1);
  const hzMat = hz ? new THREE.MeshLambertMaterial({ map: hz }) : mat(0xffd400);
  k.box(length, 0.065, 0.16, hzMat, [0, 0.033, 0.48]);
  k.box(length, 0.065, 0.16, hzMat, [0, 0.033, -0.48]);
  k.build(group, false);
  return group;
}

export function buildRamp() {
  const group = new THREE.Group();
  const k = new Kit();
  k.add(profileGeo('ramp', [[-3.5, 0], [3.5, 0], [3.5, 1.8]], 8), mat(0x3a3f4a));
  const ang = Math.atan2(1.8, 7), len = Math.hypot(7, 1.8);
  const topMat = texMat(TEX.chevronRamp(), 0xffd400);
  k.add(G('rampTop', () => new THREE.PlaneGeometry(1, 1)), topMat, [0, 0.92, 0], [-PI / 2 - ang, 0, 0], [7.6, len, 1]);
  for (const s of [-1, 1]) k.box(0.25, 0.3, len, mat(0xff8a00), [s * 3.9, 0.9 + 0.1, 0], [-ang, 0, 0]);
  for (const x of [-3.6, -1.2, 1.2, 3.6]) k.box(0.3, 1.8, 0.3, M.dark(), [x, 0.9, 3.62]);
  k.box(8, 0.2, 0.3, M.dark(), [0, 1.0, 3.62]);
  k.build(group);
  group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  return group;
}

export function buildBoostPad() {
  const group = new THREE.Group();
  const tex = cloneTex(TEX.chevronBoost(), 1, 2);
  const m = new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : 0x22c8ff, map: tex, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const plane = new THREE.Mesh(G('padPlane', () => new THREE.PlaneGeometry(6, 6)), m);
  plane.rotation.x = -PI / 2;
  plane.position.y = 0.04;
  group.add(plane);
  const k = new Kit();
  const F = mat(0x7ff6ff, { emissive: 0x00d8ff });
  k.box(6.3, 0.06, 0.15, F, [0, 0.04, 3.07]);
  k.box(6.3, 0.06, 0.15, F, [0, 0.04, -3.07]);
  k.box(0.15, 0.06, 6.3, F, [3.07, 0.04, 0]);
  k.box(0.15, 0.06, 6.3, F, [-3.07, 0.04, 0]);
  k.build(group, false);
  group.userData.texture = tex;
  return group;
}

export function buildMine() {
  const group = new THREE.Group();
  const k = new Kit();
  const c = 0.6;
  k.sph(0.5, mat(0x1b1c22), [0, c, 0], 1, 14, 10);
  const dirs = G('icoDirs', () => new THREE.IcosahedronGeometry(1, 0));
  const pos = dirs.attributes.position, seen = new Set();
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    const key = v.toArray().map((x) => x.toFixed(2)).join();
    if (seen.has(key) || v.y > 0.95) continue;
    seen.add(key);
    k.spike([v.x * 0.45, c + v.y * 0.45, v.z * 0.45], v.toArray(), 0.08, 0.32, M.steel(), 5);
  }
  k.cyl(0.14, 0.16, 0.12, M.steel(), [0, c + 0.5, 0], [0, 0, 0], 8);
  k.build(group);
  const lightMat = new THREE.MeshLambertMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1 });
  const light = new THREE.Mesh(GEO.sph(8, 6), lightMat);
  light.scale.setScalar(0.11);
  light.position.set(0, c + 0.6, 0);
  group.add(light);
  group.userData.light = light;
  return group;
}

export function buildRocket() {
  const group = new THREE.Group();
  const k = new Kit();
  const X = [PI / 2, 0, 0], R = mat(0xe0242a), W = M.white();
  k.cyl(0.2, 0.2, 1.2, W, [0, 0, 0], X, 10);
  k.cyl(0, 0.2, 0.45, R, [0, 0, 0.82], X, 10);
  k.cyl(0.205, 0.205, 0.14, R, [0, 0, 0.3], X, 10);
  k.cyl(0.14, 0.18, 0.2, M.dark(), [0, 0, -0.7], X, 10);
  k.cyl(0.13, 0.13, 0.04, M.fire(), [0, 0, -0.81], X, 8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4;
    k.box(0.04, 0.32, 0.35, R, [Math.cos(a) * 0.3, Math.sin(a) * 0.3, -0.45], [0, 0, a - PI / 2]);
  }
  k.build(group);
  return group;
}

export function buildFireball() {
  const group = new THREE.Group();
  const core = new THREE.Mesh(GEO.sph(12, 8), mat(0xff6a00, { basic: true }));
  core.scale.setScalar(0.55);
  const shell = new THREE.Mesh(GEO.sph(12, 8), mat(0xffd23a, { basic: true, additive: true, opacity: 0.5 }));
  shell.scale.setScalar(0.8);
  group.add(core, shell);
  const k = new Kit();
  const lick = mat(0xff9a20, { basic: true, additive: true, opacity: 0.55 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    k.spike([Math.cos(a) * 0.4, Math.sin(a) * 0.4, -0.2], [Math.cos(a) * 0.5, Math.sin(a) * 0.5, -1], 0.22, 0.7, lick, 6);
  }
  k.build(group, false);
  return group;
}

export function buildStartArch(width = 20) {
  const group = new THREE.Group();
  const k = new Kit();
  const px = width / 2 + 0.8, H = 9;
  for (const s of [-1, 1]) {
    const segs = 6, sh = 7.2 / segs;
    for (let i = 0; i < segs; i++) k.box(1.2, sh, 1.2, mat(i % 2 ? 0xffffff : 0xe0242a), [s * px, sh / 2 + i * sh, 0]);
    k.box(1.7, 0.4, 1.7, M.dark(), [s * px, 0.2, 0]);
    k.cyl(0.06, 0.06, 1.8, M.dark(), [s * px, H + 0.9, 0], [0, 0, 0], 6);
    k.add(GEO.cyl(0, 1, 3), mat(s > 0 ? 0xffd400 : 0x2fd4ff, { side: true }), [s * px + 0.45, H + 1.45, 0], [0, 0, -PI / 2], [0.35, 0.9, 0.04]);
  }
  const span = width + 3.2;
  for (let i = 0; i < 7; i++) k.sph(0.18, mat(pick([0xff3b3b, 0xffd400, 0x2fd4ff, 0x7ad13a]), { emissive: true }), [-span / 2 + 1 + (i * (span - 2)) / 6, H + 0.2, 0.4], 1, 6, 4);
  k.build(group);
  const banner = TEX.banner();
  const bannerMat = texMat(banner, 0x1a1030);
  const dark = mat(0x1a1030);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 2.0, 0.8), [dark, dark, dark, dark, bannerMat, bannerMat]);
  beam.position.y = 8.1;
  beam.castShadow = true;
  group.add(beam);
  const chk = cloneTex(TEX.checker(), span / 2, 1);
  const chkMat = chk ? new THREE.MeshLambertMaterial({ map: chk }) : mat(0xffffff);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(span, 0.5, 0.7), chkMat);
  strip.position.y = 6.85;
  group.add(strip);
  return group;
}

export function buildShield() {
  const m = new THREE.MeshLambertMaterial({ color: 0x5ff0ff, emissive: 0x1aa8c8, transparent: true, opacity: 0.35, depthWrite: false });
  const mesh = new THREE.Mesh(G('shield', () => new THREE.SphereGeometry(2.6, 24, 16)), m);
  return mesh;
}

export function buildTornado() {
  const group = new THREE.Group();
  const k = new Kit();
  const m1 = mat(0xbfc6cf, { opacity: 0.4, side: true }), m2 = mat(0xf2f5f8, { opacity: 0.32, side: true });
  for (let i = 0; i < 7; i++) {
    const rb = 0.8 + i * 0.6, rt = rb + 0.6, y = i * 2 + 1;
    const ox = Math.sin(i * 1.1) * 0.5, oz = Math.cos(i * 1.3) * 0.4;
    k.cyl(rt, rb, 2.1, i % 2 ? m1 : m2, [ox, y, oz], [0, i, 0], 14, true);
    k.torus(rt, 0.12, m2, [ox, y + 1.0, oz], [PI / 2, 0, 0], 4, 16);
  }
  k.build(group, false);
  const dk = new Kit();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, y = rnd(1, 12), r = 1.2 + y * 0.32;
    dk.box(rnd(0.2, 0.45), rnd(0.2, 0.45), rnd(0.2, 0.45), mat(pick([0x7a5232, 0x3fae3a, 0x8a8f99])), [Math.cos(a) * r, y, Math.sin(a) * r], [rnd(0, 3), rnd(0, 3), 0]);
  }
  dk.build(group, false);
  return group;
}

export function makeTextSprite(text, color = '#fff', size = 64) {
  const c = makeCanvas(8, 8);
  let sprite;
  if (c) {
    const ctx = c.getContext('2d');
    const font = `bold ${size}px Arial Black, Arial, sans-serif`;
    ctx.font = font;
    const w = Math.ceil(ctx.measureText(text).width + size * 0.6), h = Math.ceil(size * 1.4);
    c.width = w; c.height = h;
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.2; ctx.strokeStyle = 'rgba(10,10,25,0.9)';
    ctx.strokeText(text, w / 2, h / 2);
    ctx.fillStyle = color; ctx.fillText(text, w / 2, h / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sprite.scale.set(1.2 * (w / h), 1.2, 1);
  } else {
    sprite = new THREE.Sprite(new THREE.SpriteMaterial({ color }));
    sprite.scale.set(Math.max(1, text.length * 0.6), 1.2, 1);
  }
  return sprite;
}

// ---------------------------------------------------------------------------
// Disposal (skips cached/shared geometries, materials and textures)
// ---------------------------------------------------------------------------
export function disposeObject(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    if (o.isInstancedMesh && o.dispose) { /* instance buffers */ }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (m.userData?.shared) continue;
      if (m.map && !m.map.userData?.shared) m.map.dispose();
      m.dispose();
    }
  });
}
